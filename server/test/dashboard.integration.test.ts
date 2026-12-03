import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

const enabled = process.env.RUN_DB_INTEGRATION === "true";

if (enabled) describe("dashboard, event completion, and user administration (PostgreSQL)", () => {
  let app: typeof import("../src/app.js").default;
  let pool: typeof import("../src/db/pool.js").pool;
  let server: ReturnType<NonNullable<typeof app>["listen"]>;
  let origin: string;
  let secret: string;
  let admin: { id: string; email: string };
  let organiser: { id: string; email: string };
  let secondOrganiser: { id: string; email: string };
  let participant: { id: string; email: string };
  let otherParticipant: { id: string; email: string };
  let pastEventId: number;
  let futureEventId: number;
  let completedEventId: number;

  async function createUser(role: "SUPER_ADMIN" | "ORGANISER" | "PARTICIPANT") {
    const email = `${role.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
    const passwordHash = await bcrypt.hash("integration-password", 4);
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [`Test ${role}`, email, passwordHash, role]
    );
    return { id: String(result.rows[0].id), email };
  }

  function tokenFor(user: { id: string; email: string }, role: string) {
    return jwt.sign(
      { name: role, email: user.email, role, tokenType: "access", tokenVersion: 0 },
      secret,
      { subject: user.id, expiresIn: "5m" }
    );
  }

  async function createEvent(ownerId: string, title: string, status: string, startsAt: Date, endsAt: Date, capacity: number, seats: number) {
    const result = await pool.query(
      `INSERT INTO events
        (organiser_id, title, venue, starts_at, ends_at, capacity, seats_available, status)
       VALUES ($1, $2, 'Integration Hall', $3, $4, $5, $6, $7) RETURNING id`,
      [ownerId, title, startsAt, endsAt, capacity, seats, status]
    );
    return Number(result.rows[0].id);
  }

  async function request(path: string, user?: { id: string; email: string }, role?: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (user && role && !headers.has("authorization")) headers.set("authorization", `Bearer ${tokenFor(user, role)}`);
    return fetch(`${origin}${path}`, { ...init, headers });
  }

  before(async () => {
    const raw = process.env.DATABASE_URL;
    if (!raw) throw new Error("DATABASE_URL is required");
    const databaseName = decodeURIComponent(new URL(raw).pathname.replace(/^\//, ""));
    if (!/^[a-zA-Z0-9_-]+$/.test(databaseName) || !databaseName.toLowerCase().endsWith("_test")) {
      throw new Error("Refusing integration tests: DATABASE_URL must target a database ending in '_test'");
    }
    process.env.JWT_SECRET ??= "test-secret-that-is-at-least-thirty-two-characters";
    secret = process.env.JWT_SECRET;
    ({ default: app } = await import("../src/app.js"));
    ({ pool } = await import("../src/db/pool.js"));
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    origin = `http://127.0.0.1:${address.port}`;

    admin = await createUser("SUPER_ADMIN");
    organiser = await createUser("ORGANISER");
    secondOrganiser = await createUser("ORGANISER");
    participant = await createUser("PARTICIPANT");
    otherParticipant = await createUser("PARTICIPANT");
    pastEventId = await createEvent(
      organiser.id, "Past Published Event", "PUBLISHED",
      new Date(Date.now() - 3 * 60 * 60 * 1000), new Date(Date.now() - 2 * 60 * 60 * 1000), 4, 2
    );
    completedEventId = await createEvent(
      organiser.id, "Completed Event", "COMPLETED",
      new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      new Date(Date.now() - 2 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000), 4, 4
    );
    await createEvent(
      organiser.id, "Draft Event", "DRAFT",
      new Date(Date.now() + 2 * 24 * 60 * 60 * 1000), new Date(Date.now() + 2 * 24 * 60 * 60 * 1000 + 60 * 60 * 1000), 5, 5
    );
    futureEventId = await createEvent(
      secondOrganiser.id, "Other Organiser Event", "PUBLISHED",
      new Date(Date.now() + 24 * 60 * 60 * 1000), new Date(Date.now() + 25 * 60 * 60 * 1000), 3, 3
    );
    await pool.query(
      `INSERT INTO registrations (event_id, user_id, status)
       VALUES ($1, $2, 'BOOKED'), ($1, $3, 'BOOKED'), ($1, $2, 'CANCELLED')`,
      [pastEventId, participant.id, otherParticipant.id]
    );
  }, 30000);

  after(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (pool) await pool.end();
  });

  it("calculates role-scoped dashboard totals and denies cross-role access", async () => {
    assert.equal((await request("/api/dashboard/admin")).status, 401);
    assert.equal((await request("/api/dashboard/admin", participant, "PARTICIPANT")).status, 403);
    assert.equal((await request("/api/dashboard/organiser", admin, "SUPER_ADMIN")).status, 403);
    assert.equal((await request("/api/dashboard/participant", organiser, "ORGANISER")).status, 403);

    const adminResponse = await request("/api/dashboard/admin", admin, "SUPER_ADMIN");
    assert.equal(adminResponse.status, 200);
    const adminDashboard = await adminResponse.json() as {
      summary: Record<string, number>;
      eventStats: Array<{ event_id: number; active_registrations: number; cancellations: number }>;
      recentRegistrations: Array<{ event_id: number }>;
      bookingStatusDistribution: { confirmed: number; cancelled: number };
    };
    assert.ok(adminDashboard.summary.total_users >= 5);
    assert.equal(adminDashboard.summary.total_events >= 3, true);
    const adminCompletedCount = await pool.query("SELECT COUNT(*)::int AS count FROM events WHERE status = 'COMPLETED'");
    assert.equal(adminDashboard.summary.completed_events, adminCompletedCount.rows[0].count);
    assert.equal(adminDashboard.summary.confirmed_bookings >= 2, true);
    assert.equal(adminDashboard.summary.cancelled_bookings >= 1, true);
    assert.equal(adminDashboard.summary.available_seats >= 3, true);
    assert.equal(adminDashboard.summary.occupied_seats >= 2, true);
    assert.equal(adminDashboard.bookingStatusDistribution.confirmed, adminDashboard.summary.confirmed_bookings);
    assert.equal(adminDashboard.bookingStatusDistribution.cancelled, adminDashboard.summary.cancelled_bookings);

    const organiserResponse = await request("/api/dashboard/organiser", organiser, "ORGANISER");
    assert.equal(organiserResponse.status, 200);
    const organiserDashboard = await organiserResponse.json() as {
      summary: Record<string, number>;
      eventStats: Array<{ event_id: number; active_registrations: number; cancellations: number; utilisation_percent: number }>;
      recentParticipants: Array<{ email: string }>;
    };
    assert.equal(organiserDashboard.summary.my_total_events, 3);
    assert.equal(organiserDashboard.summary.my_completed_events, 1);
    assert.equal(organiserDashboard.summary.total_registrations, 3);
    assert.equal(organiserDashboard.summary.confirmed_bookings, 2);
    assert.equal(organiserDashboard.summary.cancelled_bookings, 1);
    assert.equal(organiserDashboard.summary.occupied_seats, 2);
    assert.equal(organiserDashboard.eventStats.length, 3);
    assert.equal(organiserDashboard.eventStats.some((event) => Number(event.event_id) === pastEventId), true);
    assert.equal(organiserDashboard.eventStats.some((event) => Number(event.event_id) === completedEventId), true);
    assert.equal(organiserDashboard.eventStats.some((event) => Number(event.event_id) === futureEventId), false);
    assert.equal(organiserDashboard.eventStats.find((event) => Number(event.event_id) === pastEventId)?.utilisation_percent, 50);
    assert.ok(organiserDashboard.recentParticipants.every((person) =>
      [participant.email, otherParticipant.email].includes(person.email)
    ));

    const participantResponse = await request("/api/dashboard/participant", participant, "PARTICIPANT");
    assert.equal(participantResponse.status, 200);
    const participantDashboard = await participantResponse.json() as {
      summary: Record<string, number>;
      recentBookings: Array<{ event_id: number }>;
      upcomingEvents: Array<{ event_id: number }>;
    };
    assert.equal(participantDashboard.summary.total_bookings, 2);
    assert.equal(participantDashboard.summary.confirmed_bookings, 1);
    assert.equal(participantDashboard.summary.cancelled_bookings, 1);
    assert.equal(participantDashboard.summary.past_events, 1);
    const availableEvents = await pool.query(
      `SELECT COUNT(*)::int AS count
       FROM events e
       WHERE e.status = 'PUBLISHED' AND e.starts_at >= now() AND e.seats_available > 0
         AND NOT EXISTS (
           SELECT 1 FROM registrations r
           WHERE r.event_id = e.id AND r.user_id = $1 AND r.status = 'BOOKED'
         )`,
      [participant.id]
    );
    assert.equal(participantDashboard.summary.available_events, availableEvents.rows[0].count);
    assert.ok(participantDashboard.summary.available_events >= 1);
    assert.ok(participantDashboard.recentBookings.every((booking) => Number(booking.event_id) === pastEventId));
    assert.equal(participantDashboard.upcomingEvents.length, 0);

    const otherOrganizerDashboard = await request("/api/dashboard/organiser", secondOrganiser, "ORGANISER");
    const otherOrganizerData = await otherOrganizerDashboard.json() as {
      summary: Record<string, number>;
      recentParticipants: Array<{ email: string }>;
    };
    assert.equal(otherOrganizerData.summary.total_registrations, 0);
    assert.equal(otherOrganizerData.summary.my_completed_events, 0);
    assert.equal(otherOrganizerData.recentParticipants.length, 0);
  });

  it("completes only ended published events owned by the caller and prevents reopening", async () => {
    const crossOwner = await request(`/api/events/${futureEventId}/complete`, organiser, "ORGANISER", { method: "POST" });
    assert.equal(crossOwner.status, 403);

    const futureOwnedId = await createEvent(
      organiser.id, "Not Ended Yet", "PUBLISHED",
      new Date(Date.now() + 60 * 60 * 1000), new Date(Date.now() + 2 * 60 * 60 * 1000), 2, 2
    );
    const tooEarly = await request(`/api/events/${futureOwnedId}/complete`, organiser, "ORGANISER", { method: "POST" });
    assert.equal(tooEarly.status, 409);
    const endedBooking = await request(`/api/events/${pastEventId}/registrations`, participant, "PARTICIPANT", { method: "POST" });
    assert.equal(endedBooking.status, 409);

    const completed = await request(`/api/events/${pastEventId}/complete`, organiser, "ORGANISER", { method: "POST" });
    assert.equal(completed.status, 200);
    assert.equal((await completed.json() as { event: { status: string } }).event.status, "COMPLETED");
    assert.equal((await request(`/api/events/${pastEventId}/publish`, organiser, "ORGANISER", { method: "POST" })).status, 409);
    assert.equal((await request(`/api/events/${pastEventId}/unpublish`, organiser, "ORGANISER", { method: "POST" })).status, 409);
    assert.equal((await request(`/api/events/${pastEventId}/cancel`, organiser, "ORGANISER", { method: "POST" })).status, 409);
    assert.equal((await request(`/api/events/${pastEventId}/registrations`, participant, "PARTICIPANT", { method: "POST" })).status, 404);
    assert.equal((await request(`/api/events/${futureOwnedId}/complete`, admin, "SUPER_ADMIN", { method: "POST" })).status, 409);

    const updatedAdminDashboard = await request("/api/dashboard/admin", admin, "SUPER_ADMIN");
    const updatedAdminSummary = await updatedAdminDashboard.json() as { summary: Record<string, number> };
    const completedCount = await pool.query("SELECT COUNT(*)::int AS count FROM events WHERE status = 'COMPLETED'");
    assert.equal(updatedAdminSummary.summary.completed_events, completedCount.rows[0].count);

    const updatedOrganiserDashboard = await request("/api/dashboard/organiser", organiser, "ORGANISER");
    const updatedOrganiserSummary = await updatedOrganiserDashboard.json() as { summary: Record<string, number> };
    const ownedCompletedCount = await pool.query(
      "SELECT COUNT(*)::int AS count FROM events WHERE organiser_id = $1 AND status = 'COMPLETED'",
      [organiser.id]
    );
    assert.equal(updatedOrganiserSummary.summary.my_completed_events, ownedCompletedCount.rows[0].count);

    const filteredReports = await request("/api/admin/reports?status=COMPLETED", admin, "SUPER_ADMIN");
    assert.equal(filteredReports.status, 200);
    const filteredBody = await filteredReports.json() as { reports: Array<{ status: string }> };
    assert.ok(filteredBody.reports.length >= 1);
    assert.ok(filteredBody.reports.every((report) => report.status === "COMPLETED"));
    assert.equal((await request("/api/admin/reports?status=NOT_A_STATUS", admin, "SUPER_ADMIN")).status, 400);
    const filteredCsv = await request("/api/admin/reports.csv?status=COMPLETED", admin, "SUPER_ADMIN");
    assert.equal(filteredCsv.status, 200);
    const reportCsv = await filteredCsv.text();
    assert.ok(reportCsv.startsWith('"event_id","title","status","capacity","seats_available","active_registrations","cancellations","utilisation_percent"'));
    assert.match(reportCsv, /"Past Published Event","COMPLETED"/);

    const attendees = await request(`/api/events/${pastEventId}/registrations`, organiser, "ORGANISER");
    assert.equal(attendees.status, 200);
    const attendeeBody = await attendees.json() as { registrations: Array<{ email: string }> };
    assert.equal(attendeeBody.registrations.length, 3);
    assert.ok(attendeeBody.registrations.every((row) => [participant.email, otherParticipant.email].includes(row.email)));

    const attendeeCsvResponse = await request(`/api/events/${pastEventId}/registrations.csv`, organiser, "ORGANISER");
    assert.equal(attendeeCsvResponse.status, 200);
    const attendeeCsv = await attendeeCsvResponse.text();
    assert.ok(attendeeCsv.startsWith('"id","user_id","name","email","status","booked_at","cancelled_at"'));
    assert.ok(attendeeCsv.includes(`"${participant.email}"`));

    assert.equal((await request(`/api/events/${pastEventId}/registrations`, secondOrganiser, "ORGANISER")).status, 403);
    assert.equal((await request(`/api/events/${pastEventId}/registrations.csv`, secondOrganiser, "ORGANISER")).status, 403);
  });

  it("filters safe user records and invalidates sessions on password reset and access changes", async () => {
    const listResponse = await request("/api/admin/users?role=PARTICIPANT&search=Test", admin, "SUPER_ADMIN");
    assert.equal(listResponse.status, 200);
    const list = await listResponse.json() as { users: Array<Record<string, unknown> & { email: string; role: string }> };
    assert.ok(list.users.length >= 2);
    assert.ok(list.users.every((user) => user.role === "PARTICIPANT"));
    assert.ok(list.users.every((user) => !("password_hash" in user) && !("token_version" in user)));
    assert.equal((await request("/api/admin/users", participant, "PARTICIPANT")).status, 403);

    const reset = await request(`/api/admin/users/${participant.id}/reset-password`, admin, "SUPER_ADMIN", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "temporary-integration-password" })
    });
    assert.equal(reset.status, 204);
    assert.equal((await request("/api/auth/me", participant, "PARTICIPANT")).status, 401);

    const login = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: participant.email, password: "temporary-integration-password" })
    });
    assert.equal(login.status, 200);
    const loginBody = await login.json() as { accessToken: string; user: { mustChangePassword: boolean } };
    assert.equal(loginBody.user.mustChangePassword, true);

    const deactivate = await request(`/api/admin/users/${participant.id}/status`, admin, "SUPER_ADMIN", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(deactivate.status, 204);
    assert.equal((await request("/api/auth/me", { id: participant.id, email: participant.email }, "PARTICIPANT", {
      headers: { authorization: `Bearer ${loginBody.accessToken}` }
    })).status, 401);
    const selfDeactivate = await request(`/api/admin/users/${admin.id}/status`, admin, "SUPER_ADMIN", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(selfDeactivate.status, 409);

    const reactivate = await request(`/api/admin/users/${participant.id}/status`, admin, "SUPER_ADMIN", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: true })
    });
    assert.equal(reactivate.status, 204);
    assert.equal((await request("/api/auth/me", { id: participant.id, email: participant.email }, "PARTICIPANT", {
      headers: { authorization: `Bearer ${loginBody.accessToken}` }
    })).status, 401);
  });
});
