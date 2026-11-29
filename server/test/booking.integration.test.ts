import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import jwt from "jsonwebtoken";

const enabled = process.env.RUN_DB_INTEGRATION === "true";

if (enabled) describe("booking capacity under concurrency (PostgreSQL)", () => {
  let app: typeof import("../src/app.js").default;
  let pool: typeof import("../src/db/pool.js").pool;
  let server: ReturnType<NonNullable<typeof app>["listen"]>;
  let origin: string;

  before(async () => {
    process.env.DATABASE_URL ??= "postgres://postgres:postgres@localhost:5432/xyz_events";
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
        { name: `Participant ${id}`, email: `${id}@example.com`, role: "PARTICIPANT", tokenType: "access" },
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

    const firstSuccess = results.findIndex((response) => response.status === 201);
    const participantId = String(participants[firstSuccess].rows[0].id);
    const token = jwt.sign(
      { name: "Participant", email: `${participantId}@example.com`, role: "PARTICIPANT", tokenType: "access" },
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
      { name: role, email: `${id}@example.com`, role, tokenType: "access" },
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
});
