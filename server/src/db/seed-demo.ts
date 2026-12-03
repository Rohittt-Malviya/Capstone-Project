import bcrypt from "bcryptjs";
import { z } from "zod";
import { config } from "../config.js";
import { pool } from "./pool.js";

const demoSchema = z.object({
  DEMO_ORGANISER_EMAIL: z.string().trim().email().transform((email) => email.toLowerCase()),
  DEMO_ORGANISER_PASSWORD: z.string().min(12).refine((password) => !password.startsWith("replace-with-")),
  DEMO_PARTICIPANT_EMAIL: z.string().trim().email().transform((email) => email.toLowerCase()),
  DEMO_PARTICIPANT_PASSWORD: z.string().min(12).refine((password) => !password.startsWith("replace-with-"))
});

const demo = demoSchema.parse(process.env);
const databaseUrl = new URL(config.DATABASE_URL);
const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\//, ""));
const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();

if (
  config.NODE_ENV !== "development"
  || !["localhost", "127.0.0.1"].includes(databaseUrl.hostname)
  || databaseName !== "xyz_events"
) {
  throw new Error("Demo data can only be seeded into the local xyz_events database in development mode");
}
if (
  demo.DEMO_ORGANISER_EMAIL === demo.DEMO_PARTICIPANT_EMAIL
  || demo.DEMO_ORGANISER_EMAIL === adminEmail
  || demo.DEMO_PARTICIPANT_EMAIL === adminEmail
) {
  throw new Error("Demo accounts must use distinct email addresses");
}

const client = await pool.connect();

async function ensureUser(name: string, email: string, password: string, role: "ORGANISER" | "PARTICIPANT") {
  const passwordHash = await bcrypt.hash(password, 12);
  const existing = await client.query(
    "SELECT id, role FROM users WHERE lower(btrim(email)) = $1 FOR UPDATE",
    [email]
  );
  if (existing.rows[0] && existing.rows[0].role !== role) {
    throw new Error(`Demo account ${email} already exists with a different role`);
  }
  if (existing.rows[0]) {
    const updated = await client.query(
      `UPDATE users
       SET name = $1, email = $2, password_hash = $3, is_active = TRUE,
           must_change_password = FALSE, token_version = token_version + 1
       WHERE id = $4 RETURNING id`,
      [name, email, passwordHash, existing.rows[0].id]
    );
    return String(updated.rows[0].id);
  }
  const inserted = await client.query(
    `INSERT INTO users (name, email, password_hash, role, is_active, must_change_password)
     VALUES ($1, $2, $3, $4, TRUE, FALSE) RETURNING id`,
    [name, email, passwordHash, role]
  );
  return String(inserted.rows[0].id);
}

async function ensureEvent(
  organiserId: string,
  title: string,
  description: string,
  venue: string,
  startsAt: Date,
  endsAt: Date,
  capacity: number,
  status: "DRAFT" | "PUBLISHED" | "CANCELLED" | "COMPLETED"
) {
  const existing = await client.query(
    "SELECT id FROM events WHERE organiser_id = $1 AND title = $2",
    [organiserId, title]
  );
  if (existing.rows[0]) return Number(existing.rows[0].id);
  const inserted = await client.query(
    `INSERT INTO events
      (organiser_id, title, description, venue, starts_at, ends_at, capacity, seats_available, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8) RETURNING id`,
    [organiserId, title, description, venue, startsAt, endsAt, capacity, status]
  );
  return Number(inserted.rows[0].id);
}

async function ensureBooking(eventId: number, participantId: string) {
  const eventResult = await client.query(
    "SELECT status, starts_at, seats_available FROM events WHERE id = $1 FOR UPDATE",
    [eventId]
  );
  const event = eventResult.rows[0];
  const existing = await client.query(
    "SELECT 1 FROM registrations WHERE event_id = $1 AND user_id = $2 AND status = 'BOOKED'",
    [eventId, participantId]
  );
  if (existing.rowCount) return;
  if (!event || event.status !== "PUBLISHED" || new Date(event.starts_at).getTime() <= Date.now()) {
    throw new Error("The demo booking event must be published and not yet started");
  }
  if (event.seats_available < 1) throw new Error("The demo booking event has no seats available");
  await client.query("UPDATE events SET seats_available = seats_available - 1 WHERE id = $1", [eventId]);
  await client.query(
    "INSERT INTO registrations (event_id, user_id) VALUES ($1, $2)",
    [eventId, participantId]
  );
}

async function ensureCancelledBooking(eventId: number, participantId: string) {
  const existing = await client.query(
    "SELECT 1 FROM registrations WHERE event_id = $1 AND user_id = $2 AND status = 'CANCELLED'",
    [eventId, participantId]
  );
  if (existing.rowCount) return;
  await client.query(
    "INSERT INTO registrations (event_id, user_id, status, cancelled_at) VALUES ($1, $2, 'CANCELLED', now())",
    [eventId, participantId]
  );
}

try {
  await client.query("BEGIN");
  const organiserId = await ensureUser(
    "Demo Organiser",
    demo.DEMO_ORGANISER_EMAIL,
    demo.DEMO_ORGANISER_PASSWORD,
    "ORGANISER"
  );
  const participantId = await ensureUser(
    "Demo Participant",
    demo.DEMO_PARTICIPANT_EMAIL,
    demo.DEMO_PARTICIPANT_PASSWORD,
    "PARTICIPANT"
  );

  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;
  const publishedEventId = await ensureEvent(
    organiserId,
    "Campus Innovation Showcase",
    "Student teams present practical technology and design projects.",
    "Campus Innovation Hall",
    new Date(now + 14 * day),
    new Date(now + 14 * day + 3 * hour),
    80,
    "PUBLISHED"
  );
  await ensureEvent(
    organiserId,
    "Design Futures Workshop",
    "A hands-on workshop exploring accessible product design.",
    "Studio B",
    new Date(now + 21 * day),
    new Date(now + 21 * day + 2 * hour),
    32,
    "DRAFT"
  );
  const cancelledEventId = await ensureEvent(
    organiserId,
    "Community Arts Night",
    "An evening of student performances and local art.",
    "Campus Courtyard",
    new Date(now + 28 * day),
    new Date(now + 28 * day + 4 * hour),
    120,
    "CANCELLED"
  );
  await ensureEvent(
    organiserId,
    "Intro to Web Development",
    "A completed beginner workshop covering the foundations of the web.",
    "Computer Lab 2",
    new Date(now - 8 * day),
    new Date(now - 8 * day + 2 * hour),
    24,
    "COMPLETED"
  );
  await ensureBooking(publishedEventId, participantId);
  await ensureCancelledBooking(cancelledEventId, participantId);
  await client.query("COMMIT");
  console.log("Demo organiser, participant, four sample events, and booking history are ready.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
