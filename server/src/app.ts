import bcrypt from "bcryptjs";
import cookie from "cookie";
import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "./config.js";
import { pool } from "./db/pool.js";
import { HttpError } from "./errors.js";
import { authenticate, allowRoles } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errors.js";
import {
  changePasswordSchema,
  eventSchema,
  idSchema,
  loginSchema,
  registrationSchema,
  reportQuerySchema,
  resetPasswordSchema,
  userListQuerySchema,
  userStatusSchema
} from "./validation.js";
import type { AuthUser } from "./types.js";

const app = express();
const asyncRoute = (handler: express.RequestHandler): express.RequestHandler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};
const authenticationRateLimit = () => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.NODE_ENV === "test" ? 100 : 10
});
const authCookie = "xyz_refresh";
const dummyPasswordHash = await bcrypt.hash("dummy-password-for-timing-parity", 12);

app.use(helmet());
app.use(cors({ origin: config.CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: "100kb" }));

function issueTokens(user: AuthUser) {
  const accessToken = jwt.sign(
    { name: user.name, email: user.email, role: user.role, tokenType: "access", tokenVersion: user.tokenVersion },
    config.JWT_SECRET,
    { subject: user.id, expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"] }
  );
  const refreshToken = jwt.sign(
    { name: user.name, email: user.email, role: user.role, tokenType: "refresh", tokenVersion: user.tokenVersion },
    config.JWT_SECRET,
    { subject: user.id, expiresIn: "7d" }
  );
  return { accessToken, refreshToken };
}

function setRefreshCookie(res: express.Response, token: string) {
  res.setHeader("Set-Cookie", cookie.serialize(authCookie, token, {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/auth",
    maxAge: 7 * 24 * 60 * 60
  }));
}

function clearRefreshCookie(res: express.Response) {
  res.setHeader("Set-Cookie", cookie.serialize(authCookie, "", {
    httpOnly: true,
    secure: config.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/auth",
    maxAge: 0
  }));
}

function parseRefreshToken(req: express.Request) {
  const rawCookie = req.headers.cookie;
  const token = rawCookie ? cookie.parse(rawCookie)[authCookie] : undefined;
  if (!token) throw new HttpError(401, "Refresh session required");
  return token;
}

function eventValues(event: z.infer<typeof eventSchema>) {
  return [event.title, event.description, event.venue, event.startsAt, event.endsAt, event.capacity];
}

function csvCell(value: unknown) {
  const raw = value == null ? "" : String(value);
  const text = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

function sendCsv(res: express.Response, filename: string, columns: string[], rows: Record<string, unknown>[]) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send([
    columns.map(csvCell).join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(","))
  ].join("\r\n"));
}

const adminReportQuery = `
  SELECT e.id AS event_id, e.title, e.status, e.capacity, e.seats_available,
         COUNT(r.id) FILTER (WHERE r.status = 'BOOKED')::int AS active_registrations,
         COUNT(r.id) FILTER (WHERE r.status = 'CANCELLED')::int AS cancellations,
         CASE WHEN e.capacity = 0 THEN 0
              ELSE ROUND(100.0 * (e.capacity - e.seats_available) / e.capacity, 2)::float
         END AS utilisation_percent
  FROM events e LEFT JOIN registrations r ON r.event_id = e.id
  /*FILTERS*/
  GROUP BY e.id ORDER BY e.starts_at DESC`;

function buildAdminReportQuery(query: z.infer<typeof reportQuerySchema>) {
  const filters: string[] = [];
  const values: unknown[] = [];
  if (query.status) {
    values.push(query.status);
    filters.push(`e.status = $${values.length}`);
  }
  if (query.from) {
    values.push(query.from);
    filters.push(`e.starts_at >= $${values.length}`);
  }
  if (query.to) {
    values.push(query.to);
    filters.push(`e.starts_at <= $${values.length}`);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  return { text: adminReportQuery.replace("/*FILTERS*/", where), values };
}

async function ownedEvent(eventId: number, user: AuthUser) {
  const result = await pool.query("SELECT * FROM events WHERE id = $1", [eventId]);
  const event = result.rows[0];
  if (!event) throw new HttpError(404, "Event not found");
  if (user.role !== "SUPER_ADMIN" && event.organiser_id !== user.id) {
    throw new HttpError(403, "You can only manage events you created");
  }
  return event;
}

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.get("/api/dashboard/admin", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (_req, res) => {
  const [summary, eventStats, recentEvents, recentRegistrations, recentUsers] = await Promise.all([
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM users) AS total_users,
        (SELECT COUNT(*)::int FROM users WHERE role = 'PARTICIPANT') AS total_participants,
        (SELECT COUNT(*)::int FROM users WHERE role = 'ORGANISER') AS total_organisers,
        (SELECT COUNT(*)::int FROM events) AS total_events,
        (SELECT COUNT(*)::int FROM events WHERE status = 'PUBLISHED') AS published_events,
        (SELECT COUNT(*)::int FROM events WHERE status = 'DRAFT') AS draft_events,
        (SELECT COUNT(*)::int FROM events WHERE status = 'CANCELLED') AS cancelled_events,
        (SELECT COUNT(*)::int FROM events WHERE status = 'COMPLETED') AS completed_events,
        (SELECT COUNT(*)::int FROM registrations) AS total_bookings,
        (SELECT COUNT(*)::int FROM registrations WHERE status = 'BOOKED') AS confirmed_bookings,
        (SELECT COUNT(*)::int FROM registrations WHERE status = 'CANCELLED') AS cancelled_bookings,
        (SELECT COALESCE(SUM(seats_available), 0)::int FROM events WHERE status = 'PUBLISHED') AS available_seats,
        (SELECT COALESCE(SUM(capacity - seats_available), 0)::int FROM events WHERE status IN ('PUBLISHED', 'COMPLETED')) AS occupied_seats
    `),
    pool.query(adminReportQuery.replace("/*FILTERS*/", "")),
    pool.query(`
      SELECT e.id, e.title, e.status, e.starts_at, e.ends_at, e.capacity, e.seats_available,
             u.name AS organiser_name
      FROM events e JOIN users u ON u.id = e.organiser_id
      ORDER BY e.created_at DESC LIMIT 6
    `),
    pool.query(`
      SELECT r.id, r.status, r.booked_at, r.cancelled_at, u.name AS participant_name,
             e.id AS event_id, e.title AS event_title
      FROM registrations r
      JOIN users u ON u.id = r.user_id
      JOIN events e ON e.id = r.event_id
      ORDER BY r.booked_at DESC LIMIT 8
    `),
    pool.query(`
      SELECT id, name, role, created_at
      FROM users
      ORDER BY created_at DESC LIMIT 6
    `)
  ]);
  res.json({
    summary: summary.rows[0],
    eventStats: eventStats.rows,
    recentEvents: recentEvents.rows,
    recentRegistrations: recentRegistrations.rows,
    recentUsers: recentUsers.rows,
    bookingStatusDistribution: {
      confirmed: summary.rows[0].confirmed_bookings,
      cancelled: summary.rows[0].cancelled_bookings
    }
  });
}));

app.get("/api/dashboard/organiser", authenticate, allowRoles("ORGANISER"), asyncRoute(async (req, res) => {
  const organiserId = req.user!.id;
  const [summary, eventStats, recentEvents, recentParticipants] = await Promise.all([
    pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM events WHERE organiser_id = $1) AS my_total_events,
        (SELECT COUNT(*)::int FROM events WHERE organiser_id = $1 AND status = 'PUBLISHED') AS my_published_events,
        (SELECT COUNT(*)::int FROM events WHERE organiser_id = $1 AND status = 'DRAFT') AS my_draft_events,
        (SELECT COUNT(*)::int FROM events WHERE organiser_id = $1 AND status = 'CANCELLED') AS my_cancelled_events,
        (SELECT COUNT(*)::int FROM events WHERE organiser_id = $1 AND status = 'COMPLETED') AS my_completed_events,
        (SELECT COUNT(*)::int FROM registrations r JOIN events e ON e.id = r.event_id WHERE e.organiser_id = $1) AS total_registrations,
        (SELECT COUNT(*)::int FROM registrations r JOIN events e ON e.id = r.event_id WHERE e.organiser_id = $1 AND r.status = 'BOOKED') AS confirmed_bookings,
        (SELECT COUNT(*)::int FROM registrations r JOIN events e ON e.id = r.event_id WHERE e.organiser_id = $1 AND r.status = 'CANCELLED') AS cancelled_bookings,
        (SELECT COALESCE(SUM(seats_available), 0)::int FROM events WHERE organiser_id = $1 AND status = 'PUBLISHED') AS available_seats,
        (SELECT COALESCE(SUM(capacity - seats_available), 0)::int FROM events WHERE organiser_id = $1 AND status IN ('PUBLISHED', 'COMPLETED')) AS occupied_seats
    `, [organiserId]),
    pool.query(`
      SELECT e.id AS event_id, e.title, e.status, e.starts_at, e.ends_at, e.capacity, e.seats_available,
             COUNT(r.id) FILTER (WHERE r.status = 'BOOKED')::int AS active_registrations,
             COUNT(r.id) FILTER (WHERE r.status = 'CANCELLED')::int AS cancellations,
             ROUND(100.0 * (e.capacity - e.seats_available) / e.capacity, 2)::float AS utilisation_percent
      FROM events e LEFT JOIN registrations r ON r.event_id = e.id
      WHERE e.organiser_id = $1
      GROUP BY e.id ORDER BY e.starts_at ASC
    `, [organiserId]),
    pool.query(`
      SELECT id, title, status, starts_at, ends_at, capacity, seats_available
      FROM events WHERE organiser_id = $1
      ORDER BY created_at DESC LIMIT 6
    `, [organiserId]),
    pool.query(`
      SELECT participant_name, email, status, booked_at, event_title
      FROM (
        SELECT u.name AS participant_name, u.email, r.status, r.booked_at, e.title AS event_title,
               ROW_NUMBER() OVER (PARTITION BY u.id ORDER BY r.booked_at DESC) AS recent_rank
        FROM registrations r
        JOIN users u ON u.id = r.user_id
        JOIN events e ON e.id = r.event_id
        WHERE e.organiser_id = $1
      ) participants
      WHERE recent_rank = 1
      ORDER BY booked_at DESC LIMIT 8
    `, [organiserId])
  ]);
  res.json({
    summary: summary.rows[0],
    eventStats: eventStats.rows,
    recentEvents: recentEvents.rows,
    upcomingEvents: eventStats.rows.filter((event) => event.status === "PUBLISHED" && new Date(event.starts_at).getTime() > Date.now()).slice(0, 6),
    recentParticipants: recentParticipants.rows
  });
}));

app.get("/api/dashboard/participant", authenticate, allowRoles("PARTICIPANT"), asyncRoute(async (req, res) => {
  const participantId = req.user!.id;
  const [summary, recentBookings, upcomingEvents, availableEvents] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(r.id)::int AS total_bookings,
        COUNT(r.id) FILTER (WHERE r.status = 'BOOKED')::int AS confirmed_bookings,
        COUNT(r.id) FILTER (WHERE r.status = 'CANCELLED')::int AS cancelled_bookings,
        COUNT(DISTINCT e.id) FILTER (WHERE r.status = 'BOOKED' AND e.starts_at >= now())::int AS upcoming_events,
        COUNT(DISTINCT e.id) FILTER (WHERE e.ends_at < now())::int AS past_events
      FROM registrations r JOIN events e ON e.id = r.event_id
      WHERE r.user_id = $1
    `, [participantId]),
    pool.query(`
      SELECT r.id AS registration_id, r.status, r.booked_at, r.cancelled_at,
             e.id AS event_id, e.title, e.venue, e.starts_at, e.ends_at, e.status AS event_status
      FROM registrations r JOIN events e ON e.id = r.event_id
      WHERE r.user_id = $1
      ORDER BY r.booked_at DESC LIMIT 8
    `, [participantId]),
    pool.query(`
      SELECT r.id AS registration_id, r.status AS booking_status, e.id AS event_id,
             e.title, e.venue, e.starts_at, e.ends_at, e.seats_available
      FROM registrations r JOIN events e ON e.id = r.event_id
      WHERE r.user_id = $1 AND r.status = 'BOOKED' AND e.starts_at >= now()
      ORDER BY e.starts_at ASC LIMIT 6
    `, [participantId]),
    pool.query(`
      SELECT COUNT(*)::int AS available_events
      FROM events e
      WHERE e.status = 'PUBLISHED' AND e.starts_at >= now() AND e.seats_available > 0
        AND NOT EXISTS (
          SELECT 1 FROM registrations r
          WHERE r.event_id = e.id AND r.user_id = $1 AND r.status = 'BOOKED'
        )
    `, [participantId])
  ]);
  res.json({
    summary: { ...summary.rows[0], available_events: availableEvents.rows[0].available_events },
    recentBookings: recentBookings.rows,
    upcomingEvents: upcomingEvents.rows
  });
}));

app.post("/api/auth/register", authenticationRateLimit(), asyncRoute(async (req, res) => {
  const input = registrationSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, lower($2), $3, 'PARTICIPANT')
       RETURNING id, name, email, role`,
      [input.name, input.email, passwordHash]
    );
    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new HttpError(409, "An account with this email already exists");
    throw error;
  }
}));

app.post("/api/auth/login", authenticationRateLimit(), asyncRoute(async (req, res) => {
  const input = loginSchema.parse(req.body);
  const result = await pool.query(
    "SELECT id, name, email, role, password_hash, is_active, must_change_password, token_version FROM users WHERE lower(btrim(email)) = lower($1)",
    [input.email]
  );
  const user = result.rows[0];
  const passwordMatches = await bcrypt.compare(input.password, user?.password_hash ?? dummyPasswordHash);
  if (!user || !user.is_active || !passwordMatches) {
    throw new HttpError(401, "Email or password is incorrect");
  }
  const publicUser: AuthUser = {
    id: String(user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    mustChangePassword: user.must_change_password,
    tokenVersion: user.token_version
  };
  const tokens = issueTokens(publicUser);
  setRefreshCookie(res, tokens.refreshToken);
  res.json({ accessToken: tokens.accessToken, user: publicUser });
}));

app.post("/api/auth/refresh", asyncRoute(async (req, res) => {
  let claims: jwt.JwtPayload;
  try {
    const verified = jwt.verify(parseRefreshToken(req), config.JWT_SECRET);
    if (
      typeof verified === "string"
      || verified.tokenType !== "refresh"
      || !verified.sub
      || !Number.isInteger(verified.tokenVersion)
    ) throw new Error("Invalid token");
    claims = verified;
  } catch {
    throw new HttpError(401, "Invalid or expired refresh session");
  }

  const result = await pool.query(
    "SELECT id, name, email, role, is_active, must_change_password, token_version FROM users WHERE id = $1",
    [claims.sub]
  );
  const user = result.rows[0];
  if (!user || !user.is_active || user.token_version !== claims.tokenVersion) {
    throw new HttpError(401, "Refresh session is no longer valid");
  }
  const publicUser: AuthUser = {
    id: String(user.id),
    name: user.name,
    email: user.email,
    role: user.role,
    mustChangePassword: user.must_change_password,
    tokenVersion: user.token_version
  };
  const tokens = issueTokens(publicUser);
  setRefreshCookie(res, tokens.refreshToken);
  res.json({ accessToken: tokens.accessToken, user: publicUser });
}));

app.post("/api/auth/logout", asyncRoute(async (req, res) => {
  clearRefreshCookie(res);
  const rawCookie = req.headers.cookie;
  const refreshToken = rawCookie ? cookie.parse(rawCookie)[authCookie] : undefined;
  const accessToken = req.header("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  for (const [token, expectedType] of [[refreshToken, "refresh"], [accessToken, "access"]] as const) {
    if (!token) continue;
    let claims: jwt.JwtPayload | undefined;
    try {
      const verified = jwt.verify(token, config.JWT_SECRET);
      if (
        typeof verified !== "string"
        && verified.tokenType === expectedType
        && verified.sub
        && Number.isInteger(verified.tokenVersion)
      ) {
        claims = verified;
      }
    } catch {
      continue;
    }
    if (claims) {
      const revoked = await pool.query(
        "UPDATE users SET token_version = token_version + 1 WHERE id = $1 AND token_version = $2",
        [claims.sub, claims.tokenVersion]
      );
      if (revoked.rowCount) break;
    }
  }
  res.status(204).end();
}));

app.get("/api/auth/me", authenticate, (req, res) => res.json({ user: req.user }));

app.post("/api/auth/change-password", authenticate, asyncRoute(async (req, res) => {
  const input = changePasswordSchema.parse(req.body);
  const result = await pool.query(
    "SELECT password_hash FROM users WHERE id = $1 AND is_active = TRUE",
    [req.user!.id]
  );
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(input.currentPassword, user.password_hash))) {
    throw new HttpError(401, "Current password is incorrect");
  }
  if (await bcrypt.compare(input.newPassword, user.password_hash)) {
    throw new HttpError(409, "New password must differ from the current password");
  }
  const passwordHash = await bcrypt.hash(input.newPassword, 12);
  await pool.query(
    `UPDATE users
     SET password_hash = $1, must_change_password = FALSE, token_version = token_version + 1
     WHERE id = $2`,
    [passwordHash, req.user!.id]
  );
  clearRefreshCookie(res);
  res.status(204).end();
}));

app.post("/api/admin/organisers", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const input = registrationSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, lower($2), $3, 'ORGANISER')
       RETURNING id, name, email, role`,
      [input.name, input.email, passwordHash]
    );
    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new HttpError(409, "An account with this email already exists");
    throw error;
  }
}));

app.get("/api/admin/users", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const query = userListQuerySchema.parse(req.query);
  const filters: string[] = [];
  const values: unknown[] = [];
  if (query.search) {
    values.push(`%${query.search}%`);
    filters.push(`(name ILIKE $${values.length} OR email ILIKE $${values.length})`);
  }
  if (query.role) {
    values.push(query.role);
    filters.push(`role = $${values.length}`);
  }
  const result = await pool.query(
    `SELECT id, name, email, role, is_active, must_change_password, created_at
     FROM users ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""}
     ORDER BY created_at DESC, id DESC`,
    values
  );
  res.json({ users: result.rows });
}));

app.post("/api/admin/users/:userId/reset-password", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const userId = idSchema.parse(req.params.userId);
  const input = resetPasswordSchema.parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  const result = await pool.query(
    `UPDATE users
     SET password_hash = $1, must_change_password = TRUE, token_version = token_version + 1
     WHERE id = $2
     RETURNING id`,
    [passwordHash, userId]
  );
  if (!result.rows[0]) throw new HttpError(404, "User not found");
  res.status(204).end();
}));

app.patch("/api/admin/users/:userId/status", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const userId = idSchema.parse(req.params.userId);
  const { isActive } = userStatusSchema.parse(req.body);
  if (!isActive && userId === Number(req.user!.id)) {
    throw new HttpError(409, "You cannot deactivate your own account");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1739421, 2)");
    const current = await client.query(
      "SELECT id, role, is_active FROM users WHERE id = $1 FOR UPDATE",
      [userId]
    );
    if (!current.rows[0]) throw new HttpError(404, "User not found");
    if (current.rows[0].is_active === isActive) {
      await client.query("COMMIT");
      res.status(204).end();
      return;
    }
    if (!isActive && current.rows[0].role === "SUPER_ADMIN") {
      const activeAdmins = await client.query(
        "SELECT COUNT(*)::int AS count FROM users WHERE role = 'SUPER_ADMIN' AND is_active = TRUE"
      );
      if (activeAdmins.rows[0].count <= 1) {
        throw new HttpError(409, "The last active super admin cannot be deactivated");
      }
    }
    await client.query(
      "UPDATE users SET is_active = $1, token_version = token_version + 1 WHERE id = $2",
      [isActive, userId]
    );
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/api/events", asyncRoute(async (req, res) => {
  const query = z.object({
    search: z.string().trim().max(100).optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional()
  }).parse(req.query);
  const values: unknown[] = [];
  const filters = ["status = 'PUBLISHED'"];
  if (query.search) {
    values.push(`%${query.search}%`);
    filters.push(`(title ILIKE $${values.length} OR description ILIKE $${values.length} OR venue ILIKE $${values.length})`);
  }
  if (query.from) {
    values.push(query.from);
    filters.push(`starts_at >= $${values.length}`);
  }
  if (query.to) {
    values.push(query.to);
    filters.push(`starts_at <= $${values.length}`);
  }
  const result = await pool.query(
    `SELECT id, organiser_id, title, description, venue, starts_at, ends_at, capacity,
            seats_available, status, created_at
     FROM events WHERE ${filters.join(" AND ")} ORDER BY starts_at ASC`,
    values
  );
  res.json({ events: result.rows });
}));

app.post("/api/events", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const event = eventSchema.parse(req.body);
  const result = await pool.query(
    `INSERT INTO events
      (organiser_id, title, description, venue, starts_at, ends_at, capacity, seats_available)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING *`,
    [req.user!.id, ...eventValues(event)]
  );
  res.status(201).json({ event: result.rows[0] });
}));

app.get("/api/events/mine", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const result = req.user!.role === "SUPER_ADMIN"
    ? await pool.query("SELECT * FROM events ORDER BY created_at DESC")
    : await pool.query("SELECT * FROM events WHERE organiser_id = $1 ORDER BY created_at DESC", [req.user!.id]);
  res.json({ events: result.rows });
}));

app.get("/api/events/:eventId", asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const result = await pool.query(
    "SELECT id, organiser_id, title, description, venue, starts_at, ends_at, capacity, seats_available, status FROM events WHERE id = $1",
    [eventId]
  );
  if (!result.rows[0] || result.rows[0].status !== "PUBLISHED") throw new HttpError(404, "Event not found");
  res.json({ event: result.rows[0] });
}));

app.put("/api/events/:eventId", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const current = await ownedEvent(eventId, req.user!);
  if (current.status !== "DRAFT") throw new HttpError(409, "Only draft events can be edited");
  const event = eventSchema.parse(req.body);
  if (event.capacity < current.capacity - current.seats_available) {
    throw new HttpError(409, "Capacity cannot be lower than the number of active registrations");
  }
  const result = await pool.query(
    `UPDATE events SET title = $1, description = $2, venue = $3, starts_at = $4, ends_at = $5,
       capacity = $6, seats_available = $6 - ($7::integer - $8::integer), updated_at = now()
     WHERE id = $9 AND status = 'DRAFT' RETURNING *`,
    [...eventValues(event), current.capacity, current.seats_available, eventId]
  );
  if (!result.rows[0]) throw new HttpError(409, "Event changed while it was being edited");
  res.json({ event: result.rows[0] });
}));

app.post("/api/events/:eventId/publish", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const current = await ownedEvent(eventId, req.user!);
  if (current.status !== "DRAFT") throw new HttpError(409, "Only draft events can be published");
  const result = await pool.query(
    "UPDATE events SET status = 'PUBLISHED', updated_at = now() WHERE id = $1 AND status = 'DRAFT' RETURNING *",
    [eventId]
  );
  if (!result.rows[0]) throw new HttpError(409, "Event changed while it was being published");
  res.json({ event: result.rows[0] });
}));

app.post("/api/events/:eventId/unpublish", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT * FROM events WHERE id = $1 FOR UPDATE", [eventId]);
    const event = locked.rows[0];
    if (!event) throw new HttpError(404, "Event not found");
    if (req.user!.role !== "SUPER_ADMIN" && event.organiser_id !== req.user!.id) {
      throw new HttpError(403, "You can only manage events you created");
    }
    if (event.status !== "PUBLISHED") throw new HttpError(409, "Only published events can be unpublished");
    const active = await client.query("SELECT 1 FROM registrations WHERE event_id = $1 AND status = 'BOOKED' LIMIT 1", [eventId]);
    if (active.rowCount) throw new HttpError(409, "Events with active registrations cannot be unpublished");
    const result = await client.query("UPDATE events SET status = 'DRAFT', updated_at = now() WHERE id = $1 RETURNING *", [eventId]);
    await client.query("COMMIT");
    res.json({ event: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/api/events/:eventId/cancel", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT * FROM events WHERE id = $1 FOR UPDATE", [eventId]);
    const event = locked.rows[0];
    if (!event) throw new HttpError(404, "Event not found");
    if (req.user!.role !== "SUPER_ADMIN" && event.organiser_id !== req.user!.id) {
      throw new HttpError(403, "You can only manage events you created");
    }
    if (!["DRAFT", "PUBLISHED"].includes(event.status)) throw new HttpError(409, "Event is already cancelled or completed");
    const result = await client.query(
      "UPDATE events SET status = 'CANCELLED', seats_available = capacity, updated_at = now() WHERE id = $1 RETURNING *",
      [eventId]
    );
    await client.query(
      "UPDATE registrations SET status = 'CANCELLED', cancelled_at = now() WHERE event_id = $1 AND status = 'BOOKED'",
      [eventId]
    );
    await client.query("COMMIT");
    res.json({ event: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/api/events/:eventId/complete", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT * FROM events WHERE id = $1 FOR UPDATE", [eventId]);
    const event = locked.rows[0];
    if (!event) throw new HttpError(404, "Event not found");
    if (req.user!.role !== "SUPER_ADMIN" && event.organiser_id !== req.user!.id) {
      throw new HttpError(403, "You can only manage events you created");
    }
    if (event.status !== "PUBLISHED") {
      throw new HttpError(409, "Only published events can be completed");
    }
    if (new Date(event.ends_at).getTime() > Date.now()) {
      throw new HttpError(409, "An event cannot be completed before it has ended");
    }
    const result = await client.query(
      "UPDATE events SET status = 'COMPLETED', updated_at = now() WHERE id = $1 RETURNING *",
      [eventId]
    );
    await client.query("COMMIT");
    res.json({ event: result.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.post("/api/events/:eventId/registrations", authenticate, allowRoles("PARTICIPANT"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT id, status, seats_available, starts_at FROM events WHERE id = $1 FOR UPDATE", [eventId]);
    const event = locked.rows[0];
    if (!event || event.status !== "PUBLISHED") throw new HttpError(404, "Published event not found");
    if (new Date(event.starts_at).getTime() <= Date.now()) throw new HttpError(409, "Registration has closed for this event");
    if (event.seats_available < 1) throw new HttpError(409, "No seats are available");
    await client.query("UPDATE events SET seats_available = seats_available - 1 WHERE id = $1", [eventId]);
    const registration = await client.query(
      "INSERT INTO registrations (event_id, user_id) VALUES ($1, $2) RETURNING *",
      [eventId, req.user!.id]
    );
    await client.query("COMMIT");
    res.status(201).json({ registration: registration.rows[0] });
  } catch (error) {
    await client.query("ROLLBACK");
    if ((error as { code?: string }).code === "23505") throw new HttpError(409, "You already have an active booking for this event");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/api/registrations/mine", authenticate, allowRoles("PARTICIPANT"), asyncRoute(async (req, res) => {
  const result = await pool.query(
    `SELECT r.id, r.event_id, r.status, r.booked_at, r.cancelled_at,
            e.title, e.venue, e.starts_at, e.ends_at
     FROM registrations r JOIN events e ON e.id = r.event_id
     WHERE r.user_id = $1 ORDER BY r.booked_at DESC`,
    [req.user!.id]
  );
  res.json({ registrations: result.rows });
}));

app.post("/api/registrations/:registrationId/cancel", authenticate, allowRoles("PARTICIPANT"), asyncRoute(async (req, res) => {
  const registrationId = idSchema.parse(req.params.registrationId);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const reference = await client.query("SELECT event_id FROM registrations WHERE id = $1", [registrationId]);
    if (!reference.rows[0]) throw new HttpError(404, "Registration not found");
    await client.query("SELECT id FROM events WHERE id = $1 FOR UPDATE", [reference.rows[0].event_id]);
    const registration = await client.query(
      "SELECT * FROM registrations WHERE id = $1 FOR UPDATE",
      [registrationId]
    );
    const row = registration.rows[0];
    if (!row || row.user_id !== req.user!.id) throw new HttpError(404, "Registration not found");
    if (row.status !== "BOOKED") throw new HttpError(409, "Registration is already cancelled");
    await client.query(
      "UPDATE registrations SET status = 'CANCELLED', cancelled_at = now() WHERE id = $1",
      [registrationId]
    );
    await client.query(
      "UPDATE events SET seats_available = LEAST(capacity, seats_available + 1), updated_at = now() WHERE id = $1",
      [row.event_id]
    );
    await client.query("COMMIT");
    res.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}));

app.get("/api/admin/reports", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const query = reportQuerySchema.parse(req.query);
  const { text, values } = buildAdminReportQuery(query);
  const result = await pool.query(text, values);
  res.json({ reports: result.rows });
}));

app.get("/api/admin/reports.csv", authenticate, allowRoles("SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const query = reportQuerySchema.parse(req.query);
  const { text, values } = buildAdminReportQuery(query);
  const result = await pool.query(text, values);
  sendCsv(res, "event-reports.csv", [
    "event_id", "title", "status", "capacity", "seats_available", "active_registrations",
    "cancellations", "utilisation_percent"
  ], result.rows);
}));

app.get("/api/events/:eventId/registrations.csv", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  await ownedEvent(eventId, req.user!);
  const result = await pool.query(
    `SELECT r.id, r.user_id, u.name, u.email, r.status, r.booked_at, r.cancelled_at
     FROM registrations r JOIN users u ON u.id = r.user_id
     WHERE r.event_id = $1 ORDER BY r.booked_at DESC`,
    [eventId]
  );
  sendCsv(res, `event-${eventId}-registrations.csv`, [
    "id", "user_id", "name", "email", "status", "booked_at", "cancelled_at"
  ], result.rows);
}));

app.get("/api/events/:eventId/registrations", authenticate, allowRoles("ORGANISER", "SUPER_ADMIN"), asyncRoute(async (req, res) => {
  const eventId = idSchema.parse(req.params.eventId);
  await ownedEvent(eventId, req.user!);
  const result = await pool.query(
    `SELECT r.id, r.user_id, u.name, u.email, r.status, r.booked_at, r.cancelled_at
     FROM registrations r JOIN users u ON u.id = r.user_id
     WHERE r.event_id = $1 ORDER BY r.booked_at DESC`,
    [eventId]
  );
  res.json({ registrations: result.rows });
}));

app.use(errorHandler);

export default app;
