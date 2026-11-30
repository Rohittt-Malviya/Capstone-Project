# Administrator Login Diagnosis

**Scope:** Read-only investigation of the real administrator login. No configured/real administrator database was queried and no real login request was sent. A separate disposable E2E test database used in an earlier test run was removed afterward.

**Evidence labels:** **VERIFIED** means observed directly in source or command output. **UNVERIFIED** means it needs the unavailable live configuration, account, or request to establish.

## 1. Login paths mapped

- **VERIFIED — Browser form:** `client/src/App.tsx`, `submitAuth`, reads the email and password form values and posts `{ email, password }` to `/api/auth/login`.
- **VERIFIED — Client API:** `client/src/api.ts`, `api`, sends a same-origin request and includes credentials. A successful response supplies an in-memory access token and user; the refresh token is an HTTP-only cookie set by the server.
- **VERIFIED — Development routing:** `client/vite.config.ts` proxies `/api` to `http://localhost:4000`.
- **VERIFIED — Input validation:** `server/src/validation.ts`, `loginSchema`, trims and validates email. It checks password length but does not trim or otherwise transform the password.
- **VERIFIED — Login lookup and compare:** `server/src/app.ts`, `POST /api/auth/login`, selects a user with `email = lower($1)`, then calls `bcrypt.compare(input.password, user.password_hash)`. Missing user and failed comparison both return HTTP 401 with `Email or password is incorrect`.
- **VERIFIED — Role check:** Login itself does not reject a role. `server/src/middleware/auth.ts`, `authenticate` and `allowRoles`, verifies access JWTs and checks roles on protected routes. Admin reports and organiser provisioning require `SUPER_ADMIN`.
- **VERIFIED — Tokens:** `server/src/app.ts`, `issueTokens`, signs access and refresh JWTs with configured `JWT_SECRET`; access expiry comes from `JWT_EXPIRES_IN`, refresh expiry is seven days. The browser receives the access token in the response and refresh token in an HTTP-only cookie.
- **VERIFIED — Seed path:** `server/src/db/seed-admin.ts` validates `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`, hashes with `bcryptjs` cost 12, lowercases the inserted email, and uses `ON CONFLICT (email) DO NOTHING`; it does not overwrite an existing password. `README.md` documents running migrations and seeding separately from `npm run dev`.
- **VERIFIED — Test fixture path:** `e2e/globalSetup.ts` recreates a database whose name ends in `_test`, runs migrations, then invokes the same admin seed script with test fixture settings. `e2e/helpers.ts` supplies the browser login helper.
- **VERIFIED — Schema:** `server/src/db/migrations/001_initial.sql` defines `users.email` as unique `TEXT` and `password_hash` as `TEXT`. It has no active, verified, lockout, or failed-login counter columns; it does not enforce lowercase email or a password-hash length.

## 2. Account comparison (metadata only)

**VERIFIED:** No query was issued against a configured/real administrator database. `DIAG_DB_NAME` and `DATABASE_URL` are unset, so its local identity could not be established. The disposable E2E database used in an earlier test run has since been removed. No current real or fixture account metadata is available for comparison.

| Field | Real administrator | Test account | Result |
|---|---|---|---|
| ID, exact stored email, role, created/updated timestamps | Not queried | No current test database; not queried | **UNVERIFIED** |
| Typed email and case/whitespace comparison | No email supplied to this diagnostic | Browser fixture test previously passed; no metadata query | **UNVERIFIED** |
| Active/verified state | No such fields in the current users schema; no record query | No such fields in the current users schema; no record query | **VERIFIED** for schema; actual external state **UNVERIFIED** |
| Password-hash algorithm and length | Not queried; hash was not selected | No current fixture record; not queried | **UNVERIFIED** |
| Lockout/failure counter | No counter/table appears in the inspected application schema or login code | Same | **VERIFIED** for inspected repository; external controls **UNVERIFIED** |

**VERIFIED:** The API applies an in-memory IP rate limit of 10 login requests per 15 minutes. This is not a per-account lockout and would return a rate-limit response rather than the login handler’s generic 401.

## 3. Environment check

**VERIFIED:** In the current shell, all variables below were reported `not set`. The only `.env*` file found in the repository is `.env.example`; no `.env` file was found. Values were not printed.

| Variable | Current shell | Read by |
|---|---|---|
| `DATABASE_URL` | Not set | `server/src/config.ts` via parsed `process.env`; connection created in `server/src/db/pool.ts` |
| `JWT_SECRET` | Not set | `server/src/config.ts`; token signing and verification |
| `JWT_EXPIRES_IN` | Not set | `server/src/config.ts`; access-token expiry |
| `PORT` | Not set | `server/src/config.ts`; `server/src/index.ts` |
| `CLIENT_ORIGIN` | Not set | `server/src/config.ts`; CORS in `server/src/app.ts` |
| `NODE_ENV` | Not set | `server/src/app.ts`; refresh-cookie `secure` flag |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Not set | `server/src/db/seed-admin.ts`, not login request handling |
| `DIAG_DB_NAME`, `ADMIN_LOGIN_PASSWORD`, `TEST_PASSWORD` | Not set | Requested diagnostics; not read by application code |
| `E2E_DATABASE_URL`, `E2E_BASE_URL` | Not set | Playwright setup/helpers |
| `DOTENV_CONFIG_PATH`, `DOTENV_CONFIG_OVERRIDE` | Not set | Optional dotenv loader configuration |

- **VERIFIED:** `server/src/config.ts` imports `dotenv/config` before parsing the environment. No explicit dotenv path or override option appears in application source.
- **VERIFIED:** The application source does not load a second dotenv file. **UNVERIFIED:** The working directory and environment of the real, currently running server cannot be inspected because no such process/configuration was provided. Therefore the exact `.env` path used by that process is not established.
- **VERIFIED:** The current shell has no `DATABASE_URL`; no configured database host or database name can be reported. No connection to a configured/real administrator database was attempted during this diagnostic.

## 4. Login request results

- **Real administrator — UNVERIFIED / not sent:** `ADMIN_LOGIN_PASSWORD`, `DATABASE_URL`, and `DIAG_DB_NAME` are unavailable; no identified local server/database was contacted. HTTP status and message are unknown in this diagnostic.
- **Control test account — UNVERIFIED / no direct request:** `TEST_PASSWORD` and a current test database are unavailable. A previous E2E run passed the browser login/dashboard scenario with its disposable test fixture, but it did not record a direct login HTTP status in the test output. That fixture result does not verify the real administrator.

## 5. Hypotheses

| Hypothesis | Status | Evidence / proving test not run |
|---|---|---|
| H1 — Wrong database | **STILL OPEN** | No configured database target or `DIAG_DB_NAME`; cannot compare server target with account location. |
| H2 — Password mismatch | **STILL OPEN** | No supplied `ADMIN_LOGIN_PASSWORD` and no real account/hash query. |
| H3 — Hash/library mismatch | **STILL OPEN** for the real account | **VERIFIED:** Current seed and login both use `bcryptjs`; seed uses cost 12. The real account’s provenance and hash format/length are unknown. |
| H4 — Email normalization mismatch | **STILL OPEN** | **VERIFIED:** Login trims the input and compares it to `lower(input)`; current seed/registration lowercase inserted emails. The schema allows non-lowercase stored emails, so the real stored value must be inspected to decide. |
| H5 — Role mismatch | **REJECTED** as the cause of the login handler’s generic invalid-credentials response | **VERIFIED:** Role is not checked before the login handler returns that 401; role enforcement occurs on later protected requests. A wrong role could still prevent admin authorization after login. |
| H6 — Inactive/unverified/locked account | **REJECTED** within the inspected repository login/schema | **VERIFIED:** No active/verified/lockout fields or checks exist in the current schema/login path. External account controls were not inspected. |
| H7 — Environment override | **STILL OPEN** for the real server | **VERIFIED:** Current shell variables and repository `.env` are absent; dotenv uses its default loader. **UNVERIFIED:** The live server’s environment and working directory. |
| H8 — Other cause | **STILL OPEN** | No real request, server log, or database record is available to identify another failure point. |

## 6. Root cause

**NOT VERIFIED.** The source narrows the generic `Email or password is incorrect` response to a failed user lookup or failed bcrypt comparison. No evidence distinguishes those cases for the real administrator.

## 7. Proposed fix

**None — no fix proposed.** No hypothesis is confirmed, so changing data or code would be speculative. No SQL was run against a configured/real administrator database. No application code, configuration, schema, database, branch, commit, or PR was changed or created; this requested diagnosis report is the only repository file added.

## 8. Verdict and required evidence

**ROOT CAUSE NOT FOUND.** To continue, make these available in the diagnostic process without pasting secret values into chat:

1. `DATABASE_URL` targeting a local database, and `DIAG_DB_NAME` matching that database name.
2. The real server’s `NODE_ENV` and local API origin, or an explicitly local server process using that same database.
3. `ADMIN_EMAIL` and `ADMIN_LOGIN_PASSWORD` supplied through the process environment.
4. `TEST_PASSWORD` plus a positively identified local test database containing the control fixture, if a direct control request is required.

Until then, no real-record query or login request is safe or possible. If read-only inspection shows the administrator row is absent, creating it still requires explicit authorization.
