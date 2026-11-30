# XYZ Events Functional QA Report

**Run date:** 2026-11-30
**Commit tested:** `3a103bec10c220c456f4c27633b54cf24361d96d`
**Scope:** Read-only functional verification. The only repository file changed is this report; no source, schema, configuration, or repository setting was changed. All created test records were stored in the isolated `xyz_events_test` database.

## 1. Summary

**Checks:** 24 total (all 23 requested F-checks plus one supplementary check for the R7 user-management requirement) — **21 PASS, 3 FAIL, 0 NOT RUN**.

**Overall status:** The core event, booking, authorization, report, and concurrency flows passed. Failures were found in super-admin user-management coverage, malformed-JSON status handling, and client messaging after a network failure.

## 2. Requirements coverage

| Requirement | Status | Evidence |
|---|---|---|
| R1 Authentication | PASS | F1–F3: seeded super admin received an access token; wrong-password and unknown-email responses were identical; missing/invalid tokens returned 401; role mismatch returned 403; stored password hash verified with bcrypt. |
| R2 Organiser events | PASS | F4–F5: create, edit, publish, and unpublish worked; a second organiser received 403 on edit and publish. |
| R3 Participant bookings | PASS | F7–F13 and F22: published-event browsing, booking, cancellation, rebooking, and history worked; DRAFT and CANCELLED events rejected bookings. |
| R4 Capacity | PASS | F14: all 10 rounds of 50 simultaneous requests resulted in exactly 10 bookings and 40 full-event responses, with zero seats left. |
| R5 Duplicate prevention | PASS | F9–F12: active duplicate returned 409; cancellation restored a seat; rebooking succeeded and history retained both statuses. |
| R6 Event state | PASS | F4, F6, F13: only PUBLISHED events accepted bookings; published-event edits were rejected; invalid event data was rejected. |
| R7 Super Admin | FAIL | F15 verified visibility of another organiser’s event and report access. R7-U found organiser creation but no all-user listing or other user-management operation. |
| R8 Reports | PASS | F16–F17: SQL-derived API report metrics matched direct SQL; CSV header and row count matched the SQL result. |
| R9 Security and validation | FAIL | F2 verified 401/403 behavior; F18 found malformed JSON returns 500 instead of 400. F19 found no stack or SQL text in 404/500 response bodies. F20 found test/example credential literals only; no production credential was identified. |

### Phase 1 inventory

**Server routes** (`Public` means no access token; role requirements apply to authenticated endpoints):

| Method | Path | Required role / authentication |
|---|---|---|
| GET | `/api/health` | Public |
| POST | `/api/auth/register` | Public; creates PARTICIPANT |
| POST | `/api/auth/login` | Public; role comes from stored user |
| POST | `/api/auth/refresh` | Refresh cookie |
| POST | `/api/auth/logout` | Public; clears refresh cookie |
| GET | `/api/auth/me` | Any authenticated role |
| POST | `/api/admin/organisers` | SUPER_ADMIN |
| GET | `/api/events` | Public; published events only |
| POST | `/api/events` | ORGANISER, SUPER_ADMIN |
| GET | `/api/events/mine` | ORGANISER, SUPER_ADMIN |
| GET | `/api/events/{eventId}` | Public; published events only |
| PUT | `/api/events/{eventId}` | ORGANISER, SUPER_ADMIN; owner check |
| POST | `/api/events/{eventId}/publish` | ORGANISER, SUPER_ADMIN; owner check |
| POST | `/api/events/{eventId}/unpublish` | ORGANISER, SUPER_ADMIN; owner check |
| POST | `/api/events/{eventId}/cancel` | ORGANISER, SUPER_ADMIN; owner check |
| POST | `/api/events/{eventId}/registrations` | PARTICIPANT |
| GET | `/api/registrations/mine` | PARTICIPANT |
| POST | `/api/registrations/{registrationId}/cancel` | PARTICIPANT |
| GET | `/api/admin/reports` | SUPER_ADMIN |
| GET | `/api/admin/reports.csv` | SUPER_ADMIN |
| GET | `/api/events/{eventId}/registrations.csv` | ORGANISER, SUPER_ADMIN; owner check |
| GET | `/api/events/{eventId}/registrations` | ORGANISER, SUPER_ADMIN; owner check |

**Client pages/views:** `client/src/App.tsx` is a single-page app without a route-based router. It provides sign-in/account creation, Explore/Manage Events, Create Event, My Bookings, Reports, Organisers, and event-edit/attendee dialogs. Role-specific tabs are conditionally rendered.

**OpenAPI parity:** `docs/openapi.yaml` exists. All 22 method/path combinations found in `server/src/app.ts` are represented in the spec; no spec-only endpoint or code-only route was found.

**Database:** Migration `server/src/db/migrations/001_initial.sql` creates `users`, `events`, and `registrations`; the live test database also has `schema_migrations`. The live catalog confirmed:

- Partial unique index `registrations_one_active_booking_idx` on `(event_id, user_id) WHERE status = 'BOOKED'`.
- `capacity > 0`, `0 <= seats_available <= capacity`, and `ends_at > starts_at` checks.
- User role, event status, booking status, and foreign-key constraints.

### F-check results and evidence

| ID | Requirement and steps | Expected | Actual result and evidence | Status |
|---|---|---|---|---|
| F1 | Log in as seeded SUPER_ADMIN; try wrong password and unknown email. | Valid login issues token; invalid credentials are rejected without revealing account existence. | Valid login returned 200, token present, role `SUPER_ADMIN`. Wrong password and unknown email both returned `401 {"error":{"code":"REQUEST_ERROR","message":"Email or password is incorrect"}}`. | PASS |
| F2 | Call protected endpoint without token, with invalid token, and with participant token on organiser endpoint. | 401, 401, and 403 respectively. | GET `/api/admin/reports`: 401 without token and 401 with `invalid.jwt.token`; participant POST `/api/events`: 403. | PASS |
| F3 | Inspect seeded user row and compare password hash to configured test password. | Stored password is hashed, not plaintext. | SQL showed `$2a$` prefix, hash length 60; plaintext comparison false and bcrypt comparison true. | PASS |
| F4 | As organiser create a DRAFT event, edit, publish, try editing it while published, and unpublish. | Create/edit succeed; publish yields PUBLISHED; published edit rejected; unpublish returns DRAFT. | Create 201; edit 200; publish returned `PUBLISHED`; published edit returned `409 {"error":{"code":"REQUEST_ERROR","message":"Only draft events can be edited"}}`; unpublish returned `DRAFT`. | PASS |
| F5 | As second organiser edit and publish first organiser’s event. | 403 or 404. | Both edit and publish returned 403, `"You can only manage events you created"`. | PASS |
| F6 | Attempt event creation with required fields missing and end time before start time. | 400 validation errors. | Both returned 400 with `error.code="VALIDATION_ERROR"`; reversed-time detail: `"endsAt must be later than startsAt"`. | PASS |
| F7 | List events after creating DRAFT and CANCELLED events. | DRAFT and CANCELLED events are absent. | GET `/api/events` returned 200; the DRAFT and CANCELLED fixture IDs were not present. | PASS |
| F8 | Book a PUBLISHED event with three available seats; query SQL seat count. | Booking succeeds and available seats decrease by one. | POST `/api/events/{id}/registrations` returned 201; SQL showed seats changed 3→2. | PASS |
| F9 | Book the same event again as the same participant. | Duplicate active booking rejected. | Returned 409 with `"You already have an active booking for this event"`. | PASS |
| F10 | Cancel the booking; query seats and registration status. | Seat restored and status CANCELLED. | Cancellation returned 204; SQL showed seats=3 and status=`CANCELLED`. | PASS |
| F11 | Rebook after cancellation. | Rebooking succeeds. | POST returned 201. | PASS |
| F12 | View participant booking history. | Correct statuses are listed. | GET `/api/registrations/mine` returned the event’s `BOOKED` and `CANCELLED` registrations. | PASS |
| F13 | Attempt to book DRAFT and CANCELLED event fixtures. | Both rejected. | Both returned 404 with `"Published event not found"`. | PASS |
| F14 | Create a capacity-10 event; submit 50 concurrent requests from distinct participants; repeat 10 times. | Per run: 10 successes, 40 clear full-event failures, zero seats, no oversell. | Every run had 10×201, 40×409 `"No seats are available"`, `seats_available=0`, and 10 active registrations. Run 1: 10/40/0; Run 2: 10/40/0; Run 3: 10/40/0; Run 4: 10/40/0; Run 5: 10/40/0; Run 6: 10/40/0; Run 7: 10/40/0; Run 8: 10/40/0; Run 9: 10/40/0; Run 10: 10/40/0 (successes/full failures/seats). No oversell observed. | PASS |
| F15 | As SUPER_ADMIN list events including another organiser’s event. | Other organiser’s event is visible. | GET `/api/events/mine` returned 200 and included the event created by Organiser One. | PASS |
| F16 | Compare API reports with an independent direct SQL query. | Every registration, cancellation, and utilisation metric matches SQL. | API returned 14 rows; direct SQL returned 14 rows; all compared metrics matched. | PASS |
| F17 | Download CSV and compare header and row count with SQL. | Expected header and data-row count. | GET `/api/admin/reports.csv` returned 200. Header: `"event_id","title","status","capacity","seats_available","active_registrations","cancellations","utilisation_percent"`; 14 data rows matched 14 SQL event rows. | PASS |
| F18 | POST malformed JSON `{`, missing required fields, and a title over 200 characters to event-write endpoint. | Each returns standard-shape 400 without stack trace. | Missing fields and long title returned 400. Malformed JSON returned 500: `{"error":{"code":"INTERNAL_ERROR","message":"An unexpected error occurred"}}`. Server log: `SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)`. | FAIL |
| F19 | Inspect unknown-route 404 and the malformed-JSON 500 response bodies. | Neither body contains stack trace or SQL text. | Unknown route returned 404 with `Cannot GET /api/no-such-functional-route`; malformed JSON returned generic 500 body shown in F18. Neither response body contained stack or SQL text. | PASS |
| F20 | Scan repository excluding `node_modules` for hard-coded passwords, JWT secrets, and connection strings. | No production secrets; report each match without printing full values. | Matches were example, local, CI, or test literals; no production credential was identified. Redacted locations are listed below. Whether any test-only value is reused outside its intended isolated test environment is **UNVERIFIED**. | PASS |
| F21 | Log in as each role; inspect menus and visit `/admin/reports` as a participant. | Menus are role-appropriate; participant cannot see admin page. | SUPER_ADMIN: Create Event/Reports/Organisers; ORGANISER: Create Event only; PARTICIPANT: My Bookings only. Participant visit to `/admin/reports` showed no Reports tab or report heading. Logged-out visit to the same URL showed the login screen. | PASS |
| F22 | Complete organiser create/publish, participant browse/book/cancel, and admin report journeys; record console/network errors. | All journeys succeed; errors recorded. | All three journeys succeeded in Playwright. Across four fresh role sessions, 8 initial refresh-cookie requests returned 401 and generated 8 console messages. No other request failures occurred during completed journeys. | PASS |
| F23 | Sign out, then abort auth refresh to simulate a network failure. | Logged-out user sees login; network failure displays a clear message rather than a blank page. | Sign-out/direct logged-out URL showed login. When `/api/auth/refresh` was aborted, login remained visible but there was no notice (`notice_count=0`); the browser recorded two failed refresh requests with `net::ERR_FAILED`. | FAIL |
| R7-U | Supplementary check: inspect Super Admin user-management endpoints and UI. | Super Admin can manage all users. | Only `POST /api/admin/organisers` exists for user administration, and the Organisers view only creates an account. No endpoint or page to list or otherwise manage all users was found. | FAIL |

**F20 redacted scan matches:** These are placeholders, local/dev defaults, test fixtures, and test-database examples—not identified production credentials. Values are shown only as first/last characters.

| File and line | Match |
|---|---|
| `playwright.config.ts:30`; `e2e/globalSetup.ts:5`; `e2e/helpers.ts:49`; `.github/workflows/ci.yml:33` | Test JWT signing key: `tes…ers` |
| `docker-compose.yml:7,23`; `.env.example:1`; `.github/workflows/ci.yml:21,30-31` | Local/test PostgreSQL password: `pos…res` |
| `.env.example:2` | JWT placeholder: `rep…ers` |
| `.env.example:8` | Admin password placeholder: `cha…ord` |
| `README.md:49,51`; `server/test/booking.integration.test.ts:14`; `docs/repair-log.md:37` | Documented/test database password: `tes…ass` |
| `e2e/authorization.spec.ts:6,10,30-31`; `e2e/registration.spec.ts:12,17,35-36,44-45`; `e2e/cancellation.spec.ts:11-12,16`; `e2e/auth.spec.ts:16`; `e2e/events.spec.ts:30`; `e2e/helpers.ts:7`; `e2e/globalSetup.ts:44` | Test account/password values, redacted samples: `a-s…ord`, `wro…ord`, `pri…ord`, `reg…ord`, `con…ord`, `can…ord`, `par…ord`, `e2e…ord` |
| `server/test/validation.test.ts:22,29`; `server/test/booking.integration.test.ts:130,196,223` | Validation/integration-test password values, redacted samples: `s…t`, `a-s…ord` |

The Azure deployment workflow uses Container Apps `secretref` values for database/JWT/admin credentials; the scan did not identify embedded production values there.

## 3. Error register

### HIGH — R7-U: Super Admin user-management capability is incomplete

- **Steps to reproduce:** Log in as SUPER_ADMIN; inspect the Organisers view and available admin routes.
- **Expected:** Super Admin manages all users.
- **Actual:** The UI only creates organiser accounts. The route inventory contains only `POST /api/admin/organisers` for user administration; no endpoint/page to list or otherwise manage all users was found.
- **Evidence:** `server/src/app.ts` admin route and `client/src/App.tsx` Organisers view; both were read and verified.
- **Likely location:** `server/src/app.ts` (admin routes) and `client/src/App.tsx` (Organisers view), **verified**.
- **Scope note:** The brief does not enumerate which user-management operations are required. **UNVERIFIED:** whether organiser provisioning alone was intended to satisfy “manages all users.”

### MEDIUM — F18 / R9: Malformed JSON returns 500 instead of 400

- **Steps to reproduce:** Send `POST /api/events` with a valid organiser token, `Content-Type: application/json`, and body `{`.
- **Expected:** HTTP 400 with the standard validation error shape.
- **Actual:** HTTP 500.
- **Evidence:** Exact response: `{"error":{"code":"INTERNAL_ERROR","message":"An unexpected error occurred"}}`. Server log: `SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)`. Missing fields and overlong title did return 400.
- **Likely location:** `server/src/middleware/errors.ts`, `errorHandler`; it handles Zod and `HttpError` but does not map the JSON parser error, **verified**.

### MEDIUM — F23: Network failure during refresh is silent

- **Steps to reproduce:** Open the client without a refresh cookie and abort the `/api/auth/refresh` request.
- **Expected:** A clear network-failure message, with no blank page.
- **Actual:** Login form remained visible, but no notice appeared (`notice_count=0`). The browser recorded two failed refresh requests with `net::ERR_FAILED`.
- **Likely location:** `client/src/App.tsx`, `loadUser` catch block clears the access token without setting a message, **verified**.

## 4. NOT RUN

- **Node 20 runtime compatibility:** NOT RUN. The environment provided Node `v26.13.0`, while the repository pins Node `20.19.0` and package engines require `>=20 <21`. Behavior under the declared runtime is **UNVERIFIED**.
- All 23 specified F-checks were run. The additional R7-U requirement-level check was also run.

## 5. Environment used

- **Node:** `v26.13.0` (outside declared `>=20 <21` range).
- **PostgreSQL:** `16.16`.
- **Test database:** `xyz_events_test`, reachable at `127.0.0.1:5433`.
- **Commit:** `3a103bec10c220c456f4c27633b54cf24361d96d`.
- **API startup:** `npm --prefix server run dev`; output: `XYZ Events API listening on port 4000`; `/api/health` returned HTTP 200.
- **Client preview:** `http://127.0.0.1:4173/`; HTTP 200.
- **Browser test client:** `http://127.0.0.1:5173/`; HTTP 200.
- **Validation:** `npm test` passed (3 tests); `npm run build` passed; `npm --prefix server run lint` passed; `npm --prefix client run lint` passed; Playwright E2E passed (9 tests).
- **Lint note:** Root `npm run lint` failed with ESLint message `You are linting "server/src", but all of the files matching the glob pattern "server/src" are ignored.` Package-level server/client lint commands passed.

## 6. Overall verdict

**FUNCTIONAL: FAILURES FOUND (1 HIGH, 2 MEDIUM; 0 CRITICAL)**
