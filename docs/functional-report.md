# XYZ Events Functional QA Report

**Run date:** 2026-11-30

**Scope:** Read-only functional verification against an isolated `xyz_events_test` database. No source, schema, configuration, or repository settings were changed. This report is the only worktree deliverable.

## 1. Summary

**Checks:** 24 total (the 23 requested F-checks plus one R7 user-management capability check) — **21 PASS, 3 FAIL, 0 NOT RUN**.

**Overall status:** Main booking, event, authorization, reporting, and concurrency flows passed. Failures remain in super-admin user management, malformed-JSON handling, and UI feedback after a network failure.

The browser UI journeys completed. Browser console output included 14 `401 (Unauthorized)` resource messages from refresh-cookie requests on fresh, logged-out pages; these were followed by successful logins. No request failed during the completed journeys. The network-failure check intentionally aborted refresh requests and is reported as F23.

## 2. Requirements coverage

| Requirement | Status | Evidence |
|---|---|---|
| R1 Authentication | PASS | F1–F3: seeded super admin logged in and received a JWT; known/unknown invalid-login responses matched; missing/invalid token checks returned 401; stored admin password verified as bcrypt hash. |
| R2 Organiser events | PASS | F4–F5: organiser created, edited, published, and unpublished an event; second organiser received 403 on edit and publish. |
| R3 Participant bookings | PASS | F7–F13: published-event browsing, booking, cancellation, rebooking, and history all behaved as expected; DRAFT and CANCELLED events were rejected. |
| R4 Capacity | PASS | F14: all 10 rounds of 50 simultaneous requests resulted in exactly 10 bookings, 40 full-event errors, and zero available seats. |
| R5 Duplicate prevention | PASS | F9–F12: active duplicate returned 409; a cancellation restored the seat; rebooking succeeded and history showed both statuses. |
| R6 Event state | PASS | F4, F6, F13: only PUBLISHED events accepted bookings; editing a PUBLISHED event returned 409; invalid event data was rejected. |
| R7 Super Admin | FAIL | F15 passed for viewing another organiser’s event and reports were tested. Additional R7 capability check found only organiser creation; no all-user listing or user update/delete API or UI was found. |
| R8 Reports | PASS | F16–F17: report output matched a direct SQL query and CSV header/data row count matched SQL. |
| R9 Security and validation | FAIL | F2/F19 passed token/role and error-disclosure checks. F18 malformed JSON returned 500 rather than 400. F20 found only local/example/test credential literals; no production credential was identified in the scan. |

### Phase 1 inventory

**API routes** (`Public` means no access token; `Authenticated` means any valid access token; cookie-auth routes are identified):

| Method | Path | Required role / authentication |
|---|---|---|
| GET | `/api/health` | Public |
| POST | `/api/auth/register` | Public; creates PARTICIPANT |
| POST | `/api/auth/login` | Public; role assigned from stored account |
| POST | `/api/auth/refresh` | Refresh cookie |
| POST | `/api/auth/logout` | Public; clears refresh cookie |
| GET | `/api/auth/me` | Authenticated |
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

The client is a single React SPA (`client/src/App.tsx`), not a route-based page application. Its views/tabs are the sign-in/register form, event browse/manage, create event, organiser creation, participant booking history, and super-admin reports; event editing and attendee lists use dialogs.

**OpenAPI parity:** `docs/openapi.yaml` exists. All 22 method/path combinations above are represented in the specification, and no additional endpoint was found in the specification or route code.

**Database:** Migration `server/src/db/migrations/001_initial.sql` creates `users`, `events`, and `registrations` (migration execution also creates `schema_migrations`). The live test database confirmed:

- Partial unique index `registrations_one_active_booking_idx` on `(event_id, user_id) WHERE status = 'BOOKED'`.
- `events.capacity > 0`, `0 <= seats_available <= capacity`, and `ends_at > starts_at` checks.
- User role, event status, booking status, required fields, and foreign-key constraints.

### F-check results and evidence

| ID | Requirement / steps | Expected | Actual / evidence | Status |
|---|---|---|---|---|
| F1 | Log in as seeded super admin; try a wrong password and compare invalid known/unknown emails. | Token on valid login; generic invalid-login rejection. | `POST /api/auth/login` returned 200 with an access token and `SUPER_ADMIN`. Wrong password and unknown email both returned `401 {"error":{"code":"REQUEST_ERROR","message":"Email or password is incorrect"}}`. | PASS |
| F2 | Call protected endpoints without a token, with an invalid token, and as participant on organiser endpoint. | 401, 401, 403. | GET `/api/admin/reports`: 401 without token and 401 with `invalid.jwt.token`; participant POST `/api/events`: 403. | PASS |
| F3 | Compare seeded user `password_hash` with plaintext and verify it. | Hashed, not plaintext. | SQL returned a `$2a$12$…` value; bcrypt comparison against the configured test password succeeded and the stored value was not plaintext. | PASS |
| F4 | As organiser create a DRAFT event, edit, publish, attempt to edit while published, then unpublish. | Draft/edit succeed; publish yields PUBLISHED; published edit rejected; unpublish returns DRAFT. | Create 201, edit 200, publish returned `PUBLISHED`; PUT while PUBLISHED returned `409 {"error":{"code":"REQUEST_ERROR","message":"Only draft events can be edited"}}`; unpublish returned `DRAFT`. | PASS |
| F5 | As second organiser edit and publish the first organiser’s event. | 403 or 404. | Both requests returned 403 with `"You can only manage events you created"`. | PASS |
| F6 | Create event with missing required fields and with end time before start. | 400 validation errors. | Both returned 400 with `error.code="VALIDATION_ERROR"`; reversed-time detail was `"endsAt must be later than startsAt"`. | PASS |
| F7 | List public events after creating DRAFT and CANCELLED fixtures. | Neither non-published event appears. | GET `/api/events` returned 200; DRAFT event 1 and CANCELLED event 2 were absent. | PASS |
| F8 | Book a published event and query its seats. | 201 and one fewer available seat. | POST `/api/events/3/registrations` returned 201; SQL showed `seats_available` changed 5→4. | PASS |
| F9 | Book the same event again as the same participant. | Rejection. | 409 with `"You already have an active booking for this event"`. | PASS |
| F10 | Cancel the booking; inspect seat count and booking status. | Seat restored; status CANCELLED. | Cancel returned 204; SQL showed `seats_available=5` and registration status `CANCELLED`. | PASS |
| F11 | Rebook after cancellation. | Success. | POST returned 201 and status `BOOKED`. | PASS |
| F12 | View participant booking history. | Correct statuses. | GET `/api/registrations/mine` returned the event’s `BOOKED` and `CANCELLED` registrations. | PASS |
| F13 | Book DRAFT and CANCELLED event fixtures. | Both rejected. | Both requests returned 404 with `"Published event not found"`. | PASS |
| F14 | For each of 10 capacity-10 events, send 50 concurrent requests from 50 distinct participants. | Exactly 10 successes, 40 full errors, 0 seats; repeat 10 times. | All ten rounds passed: rounds 1–10 each recorded `10 × 201`, `40 × 409 "No seats are available"`, `seats_available=0`, and 10 active registrations. No oversell observed. | PASS |
| F15 | As super admin list events including another organiser’s event. | Event visible. | GET `/api/events/mine` returned 200 and included organiser A’s event. | PASS |
| F16 | Compare API reports with direct SQL. | Exact match. | API returned 3 rows; independent SQL query returned 3 rows; every report row/metric matched. | PASS |
| F17 | Download report CSV and compare header and row count with SQL. | Correct header and row count. | GET `/api/admin/reports.csv` returned 200; header was `"event_id","title","status","capacity","seats_available","active_registrations","cancellations","utilisation_percent"`; 3 data rows matched 3 SQL rows. | PASS |
| F18 | POST malformed JSON (`{`), a body missing required fields, and a title longer than 200 characters. | Each returns standard-shape 400, without response stack. | Missing fields and long title returned 400. Malformed JSON returned `500 {"error":{"code":"INTERNAL_ERROR","message":"An unexpected error occurred"}}`; it did not return the required 400. Server log included `SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)`. | FAIL |
| F19 | Request unknown route and inspect the malformed-JSON 500 body. | No stack trace or SQL text in either response. | Unknown route returned 404 with `Cannot GET /api/no-such-functional-route`; 500 response was the generic JSON above. Neither response contained stack or SQL text. | PASS |
| F20 | Search repository outside `node_modules` for passwords, JWT secrets, and connection strings. | No secrets; redact any matches. | The scan found local/example/test values only; no production credential was identified. Redacted locations and values are listed below. | PASS |
| F21 | Log in as all three roles, inspect menus, and navigate participant to `/admin/reports`. | Role-appropriate menus; no cross-role content. | SUPER_ADMIN showed Reports/Organisers/Create; ORGANISER showed Create but no Reports/Organisers/Bookings; PARTICIPANT showed Bookings but no Create/Reports/Organisers. Direct navigation to `/admin/reports` rendered the SPA shell for the still-authenticated participant, with no Reports menu or report heading. | PASS |
| F22 | Complete organiser create/publish, participant browse/book/cancel, and admin report journeys; record console/network errors. | Journeys succeed; errors recorded. | All journeys succeeded. Fourteen console messages said `Failed to load resource: the server responded with a status of 401 (Unauthorized)` on fresh pages before login (refresh-cookie checks); no request failed during completed journeys. | PASS |
| F23 | Open logged-out app, then simulate refresh endpoint network failure. | Login shown; network failure gets clear message, not blank page. | Logged-out page showed login. When `/api/auth/refresh` was aborted, login remained visible, but `noticeCount=0` and no network error message appeared; browser request failure was `net::ERR_FAILED`. | FAIL |
| R7-U | Inspect super-admin user-management capabilities beyond F15 event visibility. | Super admin can manage all users. | Only `POST /api/admin/organisers` exists for user administration, and the Organisers tab only creates an account. No endpoint or page to list or otherwise manage all users was found. | FAIL |

**F20 redacted scan matches:** These literals are examples, development defaults, or test fixtures; strings are shown only as first/last characters.

| Location | Value category and redacted sample |
|---|---|
| `.env.example:1`; `docker-compose.yml:7,23`; `.github/workflows/ci.yml:21,30-31` | Local/test PostgreSQL password: `post…gres` |
| `.env.example:2` | JWT placeholder: `repl…ters` |
| `.env.example:8` | Admin password placeholder: `chan…word` |
| `.github/workflows/ci.yml:33`; `playwright.config.ts:30`; `e2e/globalSetup.ts:5`; `e2e/helpers.ts:49`; `server/test/booking.integration.test.ts:19` | Test JWT signing value: `test…ters` |
| `README.md:49,51`; `docs/repair-log.md:37`; `server/test/booking.integration.test.ts:14` | Documented/test database password: `test…pass` |
| `e2e/globalSetup.ts:44`; `e2e/helpers.ts:7` | Test admin password: `e2e…word` |
| `server/test/booking.integration.test.ts:130,196,223`; `server/test/validation.test.ts:29`; `e2e/authorization.spec.ts:6` | Test password: `a-se…word` |
| `server/test/validation.test.ts:22` | Invalid-password test fixture: `sh…rt` |
| `e2e/auth.spec.ts:16`; `e2e/authorization.spec.ts:10` | Invalid-password test fixture: `wron…word` |
| `e2e/authorization.spec.ts:31` | Test password: `priv…word` |
| `e2e/cancellation.spec.ts:11-12,16` | Test password: `canc…word` |
| `e2e/events.spec.ts:30` | Test password: `part…word` |
| `e2e/registration.spec.ts:12,17` | Test password: `regi…word` |
| `e2e/registration.spec.ts:35-36,45` | Test password: `conc…word` |

**OpenAPI/database evidence:** route parity and constraints were checked against `docs/openapi.yaml` and the live `xyz_events_test` catalog. The test database contained `users`, `events`, `registrations`, and `schema_migrations`; the active-booking partial index and seat/date checks were present.

## 3. Error register

### HIGH — R7-U: Super Admin user-management scope is incomplete

- **Steps:** Log in as SUPER_ADMIN; inspect the Organisers tab and available admin routes.
- **Expected:** Super Admin manages all users.
- **Actual:** The UI only offers organiser creation. The only user-administration route found is `POST /api/admin/organisers`; no endpoint/page for listing or otherwise managing all users was found.
- **Evidence:** `server/src/app.ts` defines the SUPER_ADMIN-only `POST /api/admin/organisers` route; `client/src/App.tsx` renders an organiser-creation form. No other user-management route exists in the route inventory.
- **Likely location:** `server/src/app.ts` (admin routes) and `client/src/App.tsx` (Organisers tab), **verified by source inspection**.
- **Scope note:** The brief does not enumerate user-management operations. **UNVERIFIED:** whether organiser provisioning alone was intended to satisfy “manages all events and users.”

### MEDIUM — F18 / R9: Malformed JSON produces 500 instead of 400

- **Steps:** Send `POST /api/events` with `Content-Type: application/json`, a valid organiser token, and body `{`.
- **Expected:** HTTP 400 with the standard validation error shape.
- **Actual:** HTTP 500.
- **Evidence:** Exact response: `{"error":{"code":"INTERNAL_ERROR","message":"An unexpected error occurred"}}`. Server log: `SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)`. Missing fields and overlong title did return 400.
- **Likely location:** `server/src/middleware/errors.ts`, `errorHandler`, which handles Zod and `HttpError` but not the JSON parser error, **verified by source inspection**.

### MEDIUM — F23: Network failure during refresh is silent

- **Steps:** Open the client with no refresh cookie and abort the `/api/auth/refresh` request.
- **Expected:** A clear network-failure message.
- **Actual:** Login form remained visible, the page was not blank, but no notice appeared (`noticeCount=0`). Browser request error: `net::ERR_FAILED`.
- **Likely location:** `client/src/App.tsx`, `loadUser` catch block clears the access token without setting a message, **verified by source inspection**.

## 4. NOT RUN

- **Supported Node 20 runtime compatibility:** NOT RUN. The environment provided Node `v26.13.0`; repository package engines require `>=20 <21`. This is outside the 23 specified functional checks, and behavior on the declared runtime is **UNVERIFIED**.
- All 23 specified F-checks and the additional R7 user-management capability check were run.

## 5. Environment used

- **Node:** `v26.13.0` (outside declared `>=20 <21` engine range).
- **PostgreSQL:** `16.16` (Docker test container).
- **Test database:** `xyz_events_test`, reachable on `127.0.0.1:5433`; test records were created only in this database.
- **Commit:** `6cb91e1c9d54bf6d832459bd63f172efd22574d2`.
- **API startup:** `npm --prefix server run dev`; output: `XYZ Events API listening on port 4000`; `/api/health` returned HTTP 200.
- **Client development URL:** `http://127.0.0.1:5173/`; HTTP 200.
- **Client preview URL:** `http://127.0.0.1:4173/`; HTTP 200.
- **Validation:** `npm test` passed (3 tests); `npm run build` passed; server and client package-level lint commands passed; configured Playwright suite passed (9 tests).
- **Tooling note:** Root `npm run lint` did not pass; ESLint reported `You are linting "server/src", but all of the files matching the glob pattern "server/src" are ignored.` Running `npm run lint` from both `server` and `client` passed.

## 6. Overall verdict

**FUNCTIONAL: FAILURES FOUND (1 HIGH, 2 MEDIUM; 0 CRITICAL)**
