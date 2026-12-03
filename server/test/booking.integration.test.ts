import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const enabled = process.env.RUN_DB_INTEGRATION === "true";

if (enabled) describe("booking capacity under concurrency (PostgreSQL)", () => {
  let app: typeof import("../src/app.js").default;
  let pool: typeof import("../src/db/pool.js").pool;
  let server: ReturnType<NonNullable<typeof app>["listen"]>;
  let origin: string;

  before(async () => {
    process.env.DATABASE_URL ??= "postgres://postgres:testpass@localhost:5433/xyz_events_test";
    const databaseName = decodeURIComponent(new URL(process.env.DATABASE_URL).pathname.replace(/^\//, ""));
    if (!/^[a-zA-Z0-9_-]+$/.test(databaseName) || !databaseName.toLowerCase().endsWith("_test")) {
      throw new Error("Refusing integration tests: DATABASE_URL must target a database ending in '_test'");
    }
    process.env.JWT_SECRET ??= "test-secret-that-is-at-least-thirty-two-characters";
    ({ default: app } = await import("../src/app.js"));
    ({ pool } = await import("../src/db/pool.js"));
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    origin = `http://127.0.0.1:${address.port}`;
  }, 30000);

  after(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (pool) await pool.end();
  });

  it("never allocates more seats than capacity and allows rebooking after cancellation", async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const organiser = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Test Organiser', $1, 'unused', 'ORGANISER') RETURNING id`,
      [`organiser-${unique}@example.com`]
    );
    const event = await pool.query(
      `INSERT INTO events
        (organiser_id, title, venue, starts_at, ends_at, capacity, seats_available, status)
       VALUES ($1, 'Concurrency Test', 'Test Hall', now() + interval '1 day',
         now() + interval '1 day 2 hours', 10, 10, 'PUBLISHED') RETURNING id`,
      [organiser.rows[0].id]
    );
    const participants = await Promise.all(Array.from({ length: 50 }, (_, index) =>
      pool.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, 'unused', 'PARTICIPANT') RETURNING id`,
        [`Participant ${index}`, `participant-${index}-${unique}@example.com`]
      )
    ));

    const results = await Promise.all(participants.map(async (participant) => {
      const id = String(participant.rows[0].id);
      const token = jwt.sign(
        { name: `Participant ${id}`, email: `${id}@example.com`, role: "PARTICIPANT", tokenType: "access", tokenVersion: 0 },
        process.env.JWT_SECRET!,
        { subject: id, expiresIn: "5m" }
      );
      return fetch(`${origin}/api/events/${event.rows[0].id}/registrations`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` }
      });
    }));

    assert.equal(results.filter((response) => response.status === 201).length, 10);
    assert.equal(results.filter((response) => response.status === 409).length, 40);
    const counts = await pool.query(
      `SELECT e.seats_available,
        COUNT(r.id) FILTER (WHERE r.status = 'BOOKED')::int AS active
       FROM events e LEFT JOIN registrations r ON r.event_id = e.id
       WHERE e.id = $1 GROUP BY e.id`,
      [event.rows[0].id]
    );
    assert.deepEqual(counts.rows[0], { seats_available: 0, active: 10 });
    console.log(`CONCURRENCY_SEATS_AVAILABLE=${counts.rows[0].seats_available}`);

    const firstSuccess = results.findIndex((response) => response.status === 201);
    const participantId = String(participants[firstSuccess].rows[0].id);
    const token = jwt.sign(
      { name: "Participant", email: `${participantId}@example.com`, role: "PARTICIPANT", tokenType: "access", tokenVersion: 0 },
      process.env.JWT_SECRET!,
      { subject: participantId, expiresIn: "5m" }
    );
    const registration = await pool.query(
      "SELECT id FROM registrations WHERE event_id = $1 AND user_id = $2 AND status = 'BOOKED'",
      [event.rows[0].id, participantId]
    );
    const duplicate = await fetch(`${origin}/api/events/${event.rows[0].id}/registrations`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(duplicate.status, 409);

    const cancelled = await fetch(`${origin}/api/registrations/${registration.rows[0].id}/cancel`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(cancelled.status, 204);
    const rebooked = await fetch(`${origin}/api/events/${event.rows[0].id}/registrations`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(rebooked.status, 201);
  }, 60000);

  it("closes registration when an event has started", async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const organiser = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Test Organiser', $1, 'unused', 'ORGANISER') RETURNING id`,
      [`started-organiser-${unique}@example.com`]
    );
    const participant = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Test Participant', $1, 'unused', 'PARTICIPANT') RETURNING id`,
      [`started-participant-${unique}@example.com`]
    );
    const event = await pool.query(
      `INSERT INTO events
        (organiser_id, title, venue, starts_at, ends_at, capacity, seats_available, status)
       VALUES ($1, 'Started Event', 'Test Hall', now() - interval '1 minute',
         now() + interval '1 hour', 1, 1, 'PUBLISHED') RETURNING id`,
      [organiser.rows[0].id]
    );
    const participantId = String(participant.rows[0].id);
    const token = jwt.sign(
      { name: "Participant", email: `started-${unique}@example.com`, role: "PARTICIPANT", tokenType: "access", tokenVersion: 0 },
      process.env.JWT_SECRET!,
      { subject: participantId, expiresIn: "5m" }
    );
    const response = await fetch(`${origin}/api/events/${event.rows[0].id}/registrations`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` }
    });
    assert.equal(response.status, 409);

    const persisted = await pool.query(
      `SELECT e.seats_available, COUNT(r.id)::int AS registrations
       FROM events e LEFT JOIN registrations r ON r.event_id = e.id
       WHERE e.id = $1 GROUP BY e.id`,
      [event.rows[0].id]
    );
    assert.deepEqual(persisted.rows[0], { seats_available: 1, registrations: 0 });
  });

  it("invalidates access and refresh tokens on logout", async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const email = `logout-${unique}@example.com`;
    const password = "logout-test-password";
    const passwordHash = await bcrypt.hash(password, 4);
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Logout Test', $1, $2, 'PARTICIPANT')`,
      [email, passwordHash]
    );

    const login = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    assert.equal(login.status, 200);
    const loginBody = await login.json() as { accessToken: string };
    const refreshCookie = login.headers.get("set-cookie")?.split(";")[0];
    assert.ok(refreshCookie);

    const logout = await fetch(`${origin}/api/auth/logout`, {
      method: "POST",
      headers: { cookie: refreshCookie }
    });
    assert.equal(logout.status, 204);
    assert.equal(logout.headers.get("set-cookie")?.includes("Max-Age=0"), true);

    const oldAccess = await fetch(`${origin}/api/auth/me`, {
      headers: { authorization: `Bearer ${loginBody.accessToken}` }
    });
    assert.equal(oldAccess.status, 401);

    const oldRefresh = await fetch(`${origin}/api/auth/refresh`, {
      method: "POST",
      headers: { cookie: refreshCookie }
    });
    assert.equal(oldRefresh.status, 401);
  });

  it("restricts organiser provisioning to super admins and hashes the initial password", async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const participant = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Participant', $1, 'unused', 'PARTICIPANT') RETURNING id`,
      [`participant-${unique}@example.com`]
    );
    const admin = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ('Admin', $1, 'unused', 'SUPER_ADMIN') RETURNING id`,
      [`admin-${unique}@example.com`]
    );
    const tokenFor = (id: string, role: string) => jwt.sign(
      { name: role, email: `${id}@example.com`, role, tokenType: "access", tokenVersion: 0 },
      process.env.JWT_SECRET!,
      { subject: id, expiresIn: "5m" }
    );
    const body = {
      name: "New Organiser",
      email: `organiser-${unique}@example.com`,
      password: "a-secure-initial-password"
    };

    const denied = await fetch(`${origin}/api/admin/organisers`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokenFor(String(participant.rows[0].id), "PARTICIPANT")}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });
    assert.equal(denied.status, 403);

    const created = await fetch(`${origin}/api/admin/organisers`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokenFor(String(admin.rows[0].id), "SUPER_ADMIN")}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });
    assert.equal(created.status, 201);
    const createdUser = await created.json() as { user: { id: string; role: string } };
    assert.equal(createdUser.user.role, "ORGANISER");
    const stored = await pool.query("SELECT password_hash FROM users WHERE id = $1", [createdUser.user.id]);
    assert.notEqual(stored.rows[0].password_hash, body.password);
  });

  it("enforces authentication and role requirements across protected routes", async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const users = await Promise.all(["PARTICIPANT", "ORGANISER", "SUPER_ADMIN"].map(async (role, index) => {
      const result = await pool.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, 'unused', $3) RETURNING id`,
        [`Auth ${role}`, `auth-${index}-${unique}@example.com`, role]
      );
      return { id: String(result.rows[0].id), role };
    }));
    const participant = users.find((user) => user.role === "PARTICIPANT")!;
    const organiser = users.find((user) => user.role === "ORGANISER")!;
    const admin = users.find((user) => user.role === "SUPER_ADMIN")!;
    const tokenFor = (user: { id: string; role: string }) => jwt.sign(
      { name: user.role, email: `${user.id}@example.com`, role: user.role, tokenType: "access", tokenVersion: 0 },
      process.env.JWT_SECRET!,
      { subject: user.id, expiresIn: "5m" }
    );
    const event = await pool.query(
      `INSERT INTO events
        (organiser_id, title, description, venue, starts_at, ends_at, capacity, seats_available, status)
       VALUES ($1, 'Auth Coverage Event', 'Test', 'Test Hall',
         now() + interval '1 day', now() + interval '1 day 2 hours', 5, 5, 'DRAFT')
       RETURNING id`,
      [organiser.id]
    );
    const eventId = String(event.rows[0].id);
    const request = (method: string, path: string, token?: string, body?: object) =>
      fetch(`${origin}${path}`, {
        method,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(body ? { "content-type": "application/json" } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      });

    const protectedRoutes = [
      { method: "POST", path: "/api/admin/organisers", wrong: participant, body: { name: "Wrong Role", email: `wrong-${unique}@example.com`, password: "a-secure-initial-password" } },
      { method: "POST", path: "/api/events", wrong: participant, body: { title: "Auth Wrong", description: "", venue: "Hall", startsAt: "2027-02-01T10:00:00.000Z", endsAt: "2027-02-01T12:00:00.000Z", capacity: 5 } },
      { method: "GET", path: "/api/events/mine", wrong: participant },
      { method: "PUT", path: `/api/events/${eventId}`, wrong: participant, body: { title: "Auth Updated", description: "", venue: "Hall", startsAt: "2027-02-01T10:00:00.000Z", endsAt: "2027-02-01T12:00:00.000Z", capacity: 5 } },
      { method: "POST", path: `/api/events/${eventId}/publish`, wrong: participant },
      { method: "POST", path: `/api/events/${eventId}/unpublish`, wrong: participant },
      { method: "POST", path: `/api/events/${eventId}/cancel`, wrong: participant },
      { method: "POST", path: `/api/events/${eventId}/registrations`, wrong: organiser },
      { method: "GET", path: "/api/registrations/mine", wrong: organiser },
      { method: "POST", path: "/api/registrations/1/cancel", wrong: organiser },
      { method: "GET", path: "/api/admin/reports", wrong: participant },
      { method: "GET", path: "/api/admin/reports.csv", wrong: participant },
      { method: "GET", path: `/api/events/${eventId}/registrations.csv`, wrong: participant },
      { method: "GET", path: `/api/events/${eventId}/registrations`, wrong: participant }
    ];

    for (const route of protectedRoutes) {
      const noToken = await request(route.method, route.path, undefined, route.body);
      assert.equal(noToken.status, 401, `${route.method} ${route.path} should reject missing token`);
      const wrongRole = await request(route.method, route.path, tokenFor(route.wrong), route.body);
      assert.equal(wrongRole.status, 403, `${route.method} ${route.path} should reject wrong role`);
    }

    assert.equal((await request("GET", "/api/auth/me", tokenFor(participant))).status, 200);
    assert.equal((await request("GET", "/api/auth/me")).status, 401);

    assert.equal((await request("POST", "/api/admin/organisers", tokenFor(admin), {
      name: "Valid Organiser", email: `valid-organiser-${unique}@example.com`, password: "a-secure-initial-password"
    })).status, 201);

    const createdEvent = await request("POST", "/api/events", tokenFor(organiser), {
      title: "Valid Created Event",
      description: "",
      venue: "Hall",
      startsAt: "2027-03-01T10:00:00.000Z",
      endsAt: "2027-03-01T12:00:00.000Z",
      capacity: 5
    });
    assert.equal(createdEvent.status, 201);

    assert.equal((await request("GET", "/api/events/mine", tokenFor(organiser))).status, 200);
    assert.equal((await request("PUT", `/api/events/${eventId}`, tokenFor(organiser), {
      title: "Auth Updated",
      description: "",
      venue: "Hall",
      startsAt: "2027-02-01T10:00:00.000Z",
      endsAt: "2027-02-01T12:00:00.000Z",
      capacity: 5
    })).status, 200);
    assert.equal((await request("POST", `/api/events/${eventId}/publish`, tokenFor(organiser))).status, 200);
    assert.equal((await request("POST", `/api/events/${eventId}/unpublish`, tokenFor(organiser))).status, 200);
    assert.equal((await request("POST", `/api/events/${eventId}/publish`, tokenFor(organiser))).status, 200);

    const booked = await request("POST", `/api/events/${eventId}/registrations`, tokenFor(participant));
    assert.equal(booked.status, 201);
    const booking = await booked.json() as { registration: { id: string } };
    assert.equal((await request("GET", "/api/registrations/mine", tokenFor(participant))).status, 200);
    assert.equal((await request("POST", `/api/registrations/${booking.registration.id}/cancel`, tokenFor(participant))).status, 204);

    assert.equal((await request("POST", `/api/events/${eventId}/cancel`, tokenFor(organiser))).status, 200);
    assert.equal((await request("GET", "/api/admin/reports", tokenFor(admin))).status, 200);
    assert.equal((await request("GET", "/api/admin/reports.csv", tokenFor(admin))).status, 200);
    assert.equal((await request("GET", `/api/events/${eventId}/registrations.csv`, tokenFor(organiser))).status, 200);
    assert.equal((await request("GET", `/api/events/${eventId}/registrations`, tokenFor(organiser))).status, 200);
  }, 60000);

  it("covers admin login, disabled accounts, password reset, and session invalidation", async () => {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const password = "admin-login-password";
    const passwordHash = await bcrypt.hash(password, 12);
    const admin = await pool.query(
      `INSERT INTO users (name, email, password_hash, role, is_active, must_change_password, token_version)
       VALUES ('Test Admin', $1, $2, 'SUPER_ADMIN', TRUE, FALSE, 0) RETURNING id`,
      [`admin-${unique}@example.com`, passwordHash]
    );
    const adminId = String(admin.rows[0].id);
    const adminEmail = `admin-${unique}@example.com`;

    const login = async (email: string, submittedPassword: string) => fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: submittedPassword })
    });

    const successful = await login(`  ${adminEmail.toUpperCase()}  `, password);
    assert.equal(successful.status, 200);
    const successfulBody = await successful.json() as { accessToken: string };

    assert.equal((await login(adminEmail, "wrong-password")).status, 401);
    assert.equal((await login(`unknown-${unique}@example.com`, password)).status, 401);

    await pool.query("UPDATE users SET is_active = FALSE WHERE id = $1", [adminId]);
    assert.equal((await login(adminEmail, password)).status, 401);
    await pool.query("UPDATE users SET is_active = TRUE WHERE id = $1", [adminId]);

    const expired = jwt.sign(
      { name: "Test Admin", email: adminEmail, role: "SUPER_ADMIN", tokenType: "access", tokenVersion: 0 },
      process.env.JWT_SECRET!,
      { subject: adminId, expiresIn: -1 }
    );
    const expiredResponse = await fetch(`${origin}/api/auth/me`, {
      headers: { authorization: `Bearer ${expired}` }
    });
    assert.equal(expiredResponse.status, 401);

    const reset = await fetch(`${origin}/api/admin/users/${adminId}/reset-password`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${successfulBody.accessToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ password: "temporary-password" })
    });
    assert.equal(reset.status, 204);

    const oldSession = await fetch(`${origin}/api/auth/me`, {
      headers: { authorization: `Bearer ${successfulBody.accessToken}` }
    });
    assert.equal(oldSession.status, 401);

    const temporary = await login(adminEmail, "temporary-password");
    assert.equal(temporary.status, 200);
    const temporaryBody = await temporary.json() as { accessToken: string; user: { mustChangePassword: boolean } };
    assert.equal(temporaryBody.user.mustChangePassword, true);

    const blocked = await fetch(`${origin}/api/admin/reports`, {
      headers: { authorization: `Bearer ${temporaryBody.accessToken}` }
    });
    assert.equal(blocked.status, 403);

    const changed = await fetch(`${origin}/api/auth/change-password`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${temporaryBody.accessToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ currentPassword: "temporary-password", newPassword: "replacement-password" })
    });
    assert.equal(changed.status, 204);
    assert.equal((await login(adminEmail, "temporary-password")).status, 401);
    assert.equal((await login(adminEmail, "replacement-password")).status, 200);
  }, 60000);
});
