# CAPSTONE AUDIT REPORT

**Project:** XYZ Events Pvt Ltd — Event Management System
**Audit date:** 2026-12-03
**Executive score:** **100 / 100**
**Readiness verdict:** **DEMO READY**

All rubric requirements are validated. The complete Git history and GitHub contributor data show one GitHub author account; both Git author-name variants map to that account. At the time of the authorship check, a co-author trailer for `copilot-swe-agent[bot]` appeared on 17 commits and was explicitly disclosed below. The final report-update commit also carries the standard Copilot co-author trailer. The README build, database, startup, and test commands were run in the workspace using Node.js 20.19.0 in Docker because the host runtime is Node.js 26.13.0.

**Process note:** The requested delegated-agent launches were rejected with HTTP 400 (“The requested model is not supported”). To avoid presenting fabricated independent-agent findings, the audit phases were completed sequentially in this session, followed by a separate citation-validation pass. The table below records that validator’s decision for every requirement.

## Requirement-by-requirement proof

| Phase / requirement | Agent 4 validation | Evidence and proof | Marks |
|---|---|---|---:|
| **Agent 1 — Individual-project repository check** | **VALIDATED** — complete history has only two Git author-name variants, and GitHub maps both to the same account, `Rohittt-Malviya`. The contributors endpoint lists only that account. A bot co-author trailer is present and disclosed; no second human GitHub author account was found. | After `git fetch --unshallow origin`, `git rev-parse --is-shallow-repository` returned `false`; `git shortlog -sn --all` returned `17 Rohit Malviya` and `17 Rohittt-Malviya`. GitHub API author lookups for commits `2ad4d091ab43` and `51594381beda` both returned `Rohittt-Malviya`; the contributors endpoint returned `Rohittt-Malviya 34`. `git log --all` found 17 `Co-authored-by: copilot-swe-agent[bot]` trailers. | 5 / 5 |
| **Agent 1 — Setup documentation and dependency files** | **VALIDATED** — instructions specify the required Node/PostgreSQL setup, installation from all three lockfiles, migration/seeding, and startup; package manifests define the scripts and supported Node version. Local execution was also verified under the pinned runtime. | `README.md:13-24`, `README.md:47-60`, `package.json:5-18`, `server/package.json:6-18`, `client/package.json:6-13`, `.nvmrc:1-1` | 3 / 3 |
| **Agent 1 — GitHub Actions CI/CD** | **VALIDATED** — PR and `main` triggers run lint, unit/integration/E2E checks, frontend build, and both container builds. The successful main and PR runs recorded during the original audit validated the workflow. A later report-only PR run ended `action_required` with zero jobs, so it did not execute checks; the application code is unchanged from the successful CI runs. | `.github/workflows/ci.yml:3-8`, `.github/workflows/ci.yml:12-61`, `.github/workflows/ci.yml:72-85`, `Dockerfile.server:1-6`, `Dockerfile.client:1-6`. `gh run view 47175276904 --repo Rohittt-Malviya/Capstone-Project --json status,conclusion,jobs,headSha` returned success for `checks` and both container-image jobs. `gh run view 47174867484 ...` also returned success for all three jobs. The report-only PR run `47178860976` had conclusion `action_required` and zero jobs. | 7 / 7 |
| **Agent 1 — Local execution in this workspace** | **VALIDATED** — the exact documented install, build, database migration/seeding, and development startup commands completed in a Node.js 20.19.0 container with the workspace mounted. The backend health endpoint returned `{"status":"ok"}` and the frontend returned HTTP 200. The documented production-shaped Compose build/startup also succeeded. | `README.md:18-28`, `README.md:41-60`, `.env.example:1-9`, `.nvmrc:1-1`, `package.json:5-18`, `docker-compose.yml:1-53`. Terminal results are recorded under **Local build, startup, and test results** below. | 0 / 0* |
| **Agent 2 — JWT generation, secret management, expiry, and validation** | **VALIDATED** — access and refresh tokens are signed using environment-configured `JWT_SECRET`; access expiry defaults to 15 minutes and refresh expiry is 7 days. The access middleware verifies the token, checks its type and claims, then checks current user status, role, and token version. Refresh tokens are verified before re-issuing. | `server/src/config.ts:4-15`, `server/src/app.ts:42-53`, `server/src/app.ts:332-354`, `server/src/middleware/auth.ts:8-44`. `.env.example:1-4` contains placeholders, not production credentials. The literal JWT value in `.github/workflows/ci.yml:29-33` is a CI test fixture. | 10 / 10 |
| **Agent 2 — Three distinct roles in schema and protected routes** | **VALIDATED** — `SUPER_ADMIN`, `ORGANISER`, and `PARTICIPANT` are represented in the TypeScript role type and database constraint, and role middleware gates role-specific dashboard and business routes. | `server/src/types.ts:1-1`, `server/src/db/migrations/001_initial.sql:1-7`, `server/src/middleware/auth.ts:47-52`, `server/src/app.ts:144-144`, `server/src/app.ts:195-195`, `server/src/app.ts:247-247` | 8 / 8 |
| **Agent 2 — Password hashing** | **VALIDATED** — registration, organiser provisioning, password changes, and admin seeding hash passwords with bcryptjs (cost 12); login compares against the stored hash. The schema stores `password_hash`, not a plaintext password. | `server/src/app.ts:291-306`, `server/src/app.ts:308-317`, `server/src/app.ts:375-397`, `server/src/app.ts:399-406`, `server/src/db/seed-admin.ts:1-12`, `server/src/db/migrations/001_initial.sql:1-7` | 7 / 7 |
| **Agent 3 — Event create, edit, publish, visibility, and management** | **VALIDATED** — creation persists events as drafts by default; only drafts can be edited/published; public listings and detail access expose published events only. Organisers/admins can unpublish, cancel, complete, and view/manage events, with ownership checks. | `server/src/db/migrations/001_initial.sql:10-24`, `server/src/app.ts:495-550`, `server/src/app.ts:524-580`, `server/src/app.ts:582-666`, `server/src/app.ts:132-140`, `client/src/App.tsx:299-343`, `client/src/App.tsx:378-393` | 20 / 20 |
| **Agent 3 — Booking, cancellation, and history** | **VALIDATED** — participant registration creates a booking; cancellation marks it cancelled and restores one seat; the participant history endpoint includes prior registrations, and the UI presents booking history and cancellation controls. | `server/src/app.ts:668-703`, `server/src/app.ts:705-736`, `client/src/App.tsx:62-65`, `client/src/App.tsx:345-350` | 7 / 7 |
| **Agent 3 — Duplicate active-registration prevention** | **VALIDATED** — a partial unique database index blocks a second active booking for the same event/user; duplicate-key errors are returned as HTTP 409. Canceled bookings can be rebooked. | `server/src/db/migrations/001_initial.sql:29-40`, `server/src/app.ts:679-688`, `server/test/booking.integration.test.ts:35-105`. The latest main CI log reported the duplicate/cancel/rebook concurrency subtest as passing. | 6 / 6 |
| **Agent 3 — Capacity, cancellation seat release, and concurrency** | **VALIDATED** — booking locks the event row in a transaction, rejects when no seats remain, and decrements availability; cancellation locks the event and restores availability. Database checks constrain available seats to `[0, capacity]`. The CI integration run passed the 50-participant, 10-seat concurrency test: 10 bookings succeeded, 40 were rejected, and availability ended at 0. | `server/src/app.ts:668-692`, `server/src/app.ts:705-735`, `server/src/db/migrations/001_initial.sql:18-20`, `server/test/booking.integration.test.ts:35-80`. Latest main CI log (`gh run view 47175276904 --repo Rohittt-Malviya/Capstone-Project --log`) included `CONCURRENCY_SEATS_AVAILABLE=0` and `ok 1 - never allocates more seats than capacity and allows rebooking after cancellation`. | 12 / 12 |
| **Agent 3 — Reports/dashboard API and frontend** | **VALIDATED** — backend dashboards and reports use PostgreSQL aggregate queries; the frontend fetches the role-specific dashboard endpoint and renders live counts, event registrations, cancellations, capacity/utilization, and reports. The UI is not backed by hardcoded dashboard totals. | `server/src/app.ts:102-129`, `server/src/app.ts:144-192`, `server/src/app.ts:195-245`, `server/src/app.ts:247-289`, `server/src/app.ts:738-753`, `client/src/Dashboard.tsx:95-106`, `client/src/Dashboard.tsx:112-181`, `client/src/App.tsx:67-75`, `client/src/App.tsx:352-376` | 15 / 15 |

\* Local execution is an Agent 1 verification outcome but has no separate allocation in the supplied 100-mark rubric. The host remains on Node.js 26.13.0; verification used the project-pinned Node.js 20.19.0 container.

## Local build, startup, and test results

The README setup and required environment variables are complete; no README changes were needed. `.env.example:1-9` provides the required values, `README.md:41-45` documents which are required and their constraints, and `README.md:18-28` documents both local development and the container startup path.

Commands were run in the current workspace mounted into `node:20.19.0-alpine`, since the host itself is on Node.js 26.13.0:

| Commands | Result |
|---|---|
| `npm ci && npm --prefix server ci && npm --prefix client ci` | All three installs succeeded. |
| `npm run build` | Server TypeScript build and client TypeScript/Vite production build succeeded. |
| `npm run lint` | Server and client ESLint completed with no errors. |
| `npm test` | 6 tests passed; 0 failed. |
| `npm run db:migrate && npm run db:seed-admin` | Migrations applied and the local admin was configured. |
| `npm run dev` | API listened on port 4000; Vite became ready on port 5173. `curl http://127.0.0.1:4000/api/health` returned `{"status":"ok"}`; `curl http://127.0.0.1:5173/` returned HTTP 200. |
| `docker compose up --build` | API and client images built; database and API became healthy. `curl http://127.0.0.1:8080/` returned HTTP 200 and `/api/health` returned `{"status":"ok"}`. |
| `npm --prefix server run test:integration` against a separate `xyz_events_test` database | 7 integration tests passed; 0 failed. The concurrency test reported `CONCURRENCY_SEATS_AVAILABLE=0`, with 10 of 50 concurrent bookings accepted and 40 rejected; duplicate rejection, cancellation, and rebooking also passed. |

Build and startup commands are defined in `package.json:8-18`, `server/package.json:9-18`, and `client/package.json:9-13`. Database integration and concurrency assertions are in `server/test/booking.integration.test.ts:35-105`; role-scoped dashboard and lifecycle assertions are in `server/test/dashboard.integration.test.ts:103-169`.

## Score

| Rubric category | Awarded |
|---|---:|
| Auth, JWT & RBAC | 25 / 25 |
| Event Management | 20 / 20 |
| Booking, Duplicate Lock & Capacity Control | 25 / 25 |
| Reports / Dashboard | 15 / 15 |
| GitHub Repo & GitHub Actions CI/CD | 15 / 15 |
| **Total** | **100 / 100** |

Within GitHub Repo & CI/CD, 5 marks are awarded for the verified single GitHub author account, 3 for complete setup documentation/dependency files, and 7 for the workflow plus successful Actions runs.

## Critical bugs and hallucination flags caught by Agent 4

- **Authorship aliases and bot co-author metadata:** at verification time, full history showed Git author names `Rohit Malviya` and `Rohittt-Malviya`, both mapped by GitHub API to `Rohittt-Malviya`. Seventeen existing commits contained a `copilot-swe-agent[bot]` co-author trailer; report-only commits made after that snapshot also carry the standard Copilot co-author trailer. These are disclosed, not misrepresented as a second human GitHub author account.
- **Host runtime differs from project runtime:** the host is Node.js 26, outside the declared `>=20 <21` range. The build, tests, migration, seed, and startup were instead verified in Node.js 20.19.0, matching `.nvmrc:1-1` and `package.json:5-7`.
- **No UI-only/mock dashboard claim:** the dashboard uses API responses backed by SQL aggregate queries (`server/src/app.ts:144-289`, `client/src/Dashboard.tsx:95-106`).
- **No frontend-only capacity claim:** server-side row locking, capacity checks, transaction rollback, and database constraints are present (`server/src/app.ts:668-692`, `server/src/db/migrations/001_initial.sql:18-20`); the CI integration log confirms the concurrent booking case passed.
- **No critical code defect was confirmed in the requested feature set.** This is a scoped audit, not a claim that the entire application is vulnerability-free.
- **Process limitation:** the requested subagent launches were unavailable, so no independent-agent result is claimed; the audit proceeded sequentially and cited each validated finding.
- **PR workflow gate:** the follow-up report-only Actions run concluded `action_required` with zero jobs. The previous successful main and PR runs covered the unchanged application code; no new CI test result is claimed for the report-only commit.

## Prioritized fix / verification checklist

**No outstanding code FAIL or PARTIAL items remain.** Full-history authorship, local setup, builds, startup, unit tests, and database/concurrency integration tests are verified. The follow-up report-only PR workflow gate is disclosed above; no application-code or README fix was indicated by the audit.
