# CAPSTONE AUDIT REPORT

**Project:** XYZ Events Pvt Ltd — Event Management System
**Audit date:** 2026-12-03
**Executive score:** **95 / 100**
**Readiness verdict:** **NEEDS FIXES**

The application features and CI pipeline are validated. The verdict is held at **NEEDS FIXES** because the repository’s individual-project status cannot be established from the shallow local Git history. Local execution was also not verified in this workspace: it has Node.js 26.13.0, while the project pins Node.js 20.19.0, and dependencies are not installed. GitHub Actions did run the project under its pinned runtime and the latest main-branch CI run succeeded.

**Process note:** The requested delegated-agent launches were rejected with HTTP 400 (“The requested model is not supported”). To avoid presenting fabricated independent-agent findings, the audit phases were completed sequentially in this session, followed by a separate citation-validation pass. The table below records that validator’s decision for every requirement.

## Requirement-by-requirement proof

| Phase / requirement | Agent 4 validation | Evidence and proof | Marks |
|---|---|---|---:|
| **Agent 1 — Individual-project repository check** | **REJECTED** — individual-project status is not proven. The local clone contains only one commit and is shallow; GitHub’s contributor endpoint returned one account, which does not establish the absence of other collaborators or hidden history. | Command output: `git rev-list --count HEAD` → `1`; `git rev-parse --is-shallow-repository` → `true`; `git shortlog -sne HEAD` → one author. `gh api repos/Rohittt-Malviya/Capstone-Project/contributors --jq '.[] \| [.login, .contributions] \| @tsv'` returned `Rohittt-Malviya 32`. | 0 / 5 |
| **Agent 1 — Setup documentation and dependency files** | **VALIDATED** — instructions specify the required Node/PostgreSQL setup, installation from all three lockfiles, migration/seeding, and startup; package manifests define the scripts and supported Node version. This validates the setup artifacts, not local execution in this workspace. | `README.md:13-24`, `README.md:47-60`, `package.json:5-18`, `server/package.json:6-18`, `client/package.json:6-13`, `.nvmrc:1-1` | 3 / 3 |
| **Agent 1 — GitHub Actions CI/CD** | **VALIDATED** — PR and `main` triggers run lint, unit/integration/E2E checks, frontend build, and both container builds. Both the latest main push and the latest PR run completed successfully. | `.github/workflows/ci.yml:3-8`, `.github/workflows/ci.yml:12-61`, `.github/workflows/ci.yml:72-85`, `Dockerfile.server:1-6`, `Dockerfile.client:1-6`. `gh run view 47175276904 --repo Rohittt-Malviya/Capstone-Project --json status,conclusion,jobs,headSha` returned success for `checks` and both container-image jobs. `gh run view 47174867484 ...` also returned success for all three jobs. | 7 / 7 |
| **Agent 1 — Local execution in this workspace** | **REJECTED** — unverified locally. The available Node.js is `v26.13.0`; `.nvmrc` pins `20.19.0`, and the root/server/client manifests require Node `>=20 <21`. All three `node_modules` directories are absent, so no local install, build, lint, or test was run. | `.nvmrc:1-1`, `package.json:5-7`, `server/package.json:6-8`, `client/package.json:6-8`. Command output: Node `v26.13.0`; root/server/client `node_modules: absent`. | 0 / 0* |
| **Agent 2 — JWT generation, secret management, expiry, and validation** | **VALIDATED** — access and refresh tokens are signed using environment-configured `JWT_SECRET`; access expiry defaults to 15 minutes and refresh expiry is 7 days. The access middleware verifies the token, checks its type and claims, then checks current user status, role, and token version. Refresh tokens are verified before re-issuing. | `server/src/config.ts:4-15`, `server/src/app.ts:42-53`, `server/src/app.ts:332-354`, `server/src/middleware/auth.ts:8-44`. `.env.example:1-4` contains placeholders, not production credentials. The literal JWT value in `.github/workflows/ci.yml:29-33` is a CI test fixture. | 10 / 10 |
| **Agent 2 — Three distinct roles in schema and protected routes** | **VALIDATED** — `SUPER_ADMIN`, `ORGANISER`, and `PARTICIPANT` are represented in the TypeScript role type and database constraint, and role middleware gates role-specific dashboard and business routes. | `server/src/types.ts:1-1`, `server/src/db/migrations/001_initial.sql:1-7`, `server/src/middleware/auth.ts:47-52`, `server/src/app.ts:144-144`, `server/src/app.ts:195-195`, `server/src/app.ts:247-247` | 8 / 8 |
| **Agent 2 — Password hashing** | **VALIDATED** — registration, organiser provisioning, password changes, and admin seeding hash passwords with bcryptjs (cost 12); login compares against the stored hash. The schema stores `password_hash`, not a plaintext password. | `server/src/app.ts:291-306`, `server/src/app.ts:308-317`, `server/src/app.ts:375-397`, `server/src/app.ts:399-406`, `server/src/db/seed-admin.ts:1-12`, `server/src/db/migrations/001_initial.sql:1-7` | 7 / 7 |
| **Agent 3 — Event create, edit, publish, visibility, and management** | **VALIDATED** — creation persists events as drafts by default; only drafts can be edited/published; public listings and detail access expose published events only. Organisers/admins can unpublish, cancel, complete, and view/manage events, with ownership checks. | `server/src/db/migrations/001_initial.sql:10-24`, `server/src/app.ts:495-550`, `server/src/app.ts:524-580`, `server/src/app.ts:582-666`, `server/src/app.ts:132-140`, `client/src/App.tsx:299-343`, `client/src/App.tsx:378-393` | 20 / 20 |
| **Agent 3 — Booking, cancellation, and history** | **VALIDATED** — participant registration creates a booking; cancellation marks it cancelled and restores one seat; the participant history endpoint includes prior registrations, and the UI presents booking history and cancellation controls. | `server/src/app.ts:668-703`, `server/src/app.ts:705-736`, `client/src/App.tsx:62-65`, `client/src/App.tsx:345-350` | 7 / 7 |
| **Agent 3 — Duplicate active-registration prevention** | **VALIDATED** — a partial unique database index blocks a second active booking for the same event/user; duplicate-key errors are returned as HTTP 409. Canceled bookings can be rebooked. | `server/src/db/migrations/001_initial.sql:29-40`, `server/src/app.ts:679-688`, `server/test/booking.integration.test.ts:35-105`. The latest main CI log reported the duplicate/cancel/rebook concurrency subtest as passing. | 6 / 6 |
| **Agent 3 — Capacity, cancellation seat release, and concurrency** | **VALIDATED** — booking locks the event row in a transaction, rejects when no seats remain, and decrements availability; cancellation locks the event and restores availability. Database checks constrain available seats to `[0, capacity]`. The CI integration run passed the 50-participant, 10-seat concurrency test: 10 bookings succeeded, 40 were rejected, and availability ended at 0. | `server/src/app.ts:668-692`, `server/src/app.ts:705-735`, `server/src/db/migrations/001_initial.sql:18-20`, `server/test/booking.integration.test.ts:35-80`. Latest main CI log (`gh run view 47175276904 --repo Rohittt-Malviya/Capstone-Project --log`) included `CONCURRENCY_SEATS_AVAILABLE=0` and `ok 1 - never allocates more seats than capacity and allows rebooking after cancellation`. | 12 / 12 |
| **Agent 3 — Reports/dashboard API and frontend** | **VALIDATED** — backend dashboards and reports use PostgreSQL aggregate queries; the frontend fetches the role-specific dashboard endpoint and renders live counts, event registrations, cancellations, capacity/utilization, and reports. The UI is not backed by hardcoded dashboard totals. | `server/src/app.ts:102-129`, `server/src/app.ts:144-192`, `server/src/app.ts:195-245`, `server/src/app.ts:247-289`, `server/src/app.ts:738-753`, `client/src/Dashboard.tsx:95-106`, `client/src/Dashboard.tsx:112-181`, `client/src/App.tsx:67-75`, `client/src/App.tsx:352-376` | 15 / 15 |

\* Local execution is reported as an Agent 1 verification outcome, but it has no separate allocation in the supplied 100-mark rubric. Its environment limitation is recorded above and in the checklist.

## Score

| Rubric category | Awarded |
|---|---:|
| Auth, JWT & RBAC | 25 / 25 |
| Event Management | 20 / 20 |
| Booking, Duplicate Lock & Capacity Control | 25 / 25 |
| Reports / Dashboard | 15 / 15 |
| GitHub Repo & GitHub Actions CI/CD | 10 / 15 |
| **Total** | **95 / 100** |

Within GitHub Repo & CI/CD, 5 marks are withheld because individual-project status is not proven. The setup documentation/dependency files earn 3 marks and the workflow plus successful Actions runs earn 7 marks.

## Critical bugs and hallucination flags caught by Agent 4

- **Repository attribution is not established:** the local Git history is shallow and has only one visible commit. The contributor API result is evidence of one contributor account, not proof that this is an individual-only repository.
- **Local runnability is not established in this workspace:** the environment has Node.js 26 rather than the pinned Node.js 20.19.0, and dependencies are not installed. Do not treat this as a project build failure; the latest main CI run succeeded on the configured Node 20 workflow.
- **No UI-only/mock dashboard claim:** the dashboard uses API responses backed by SQL aggregate queries (`server/src/app.ts:144-289`, `client/src/Dashboard.tsx:95-106`).
- **No frontend-only capacity claim:** server-side row locking, capacity checks, transaction rollback, and database constraints are present (`server/src/app.ts:668-692`, `server/src/db/migrations/001_initial.sql:18-20`); the CI integration log confirms the concurrent booking case passed.
- **No critical code defect was confirmed in the requested feature set.** This is a scoped audit, not a claim that the entire application is vulnerability-free.
- **Process limitation:** the requested subagent launches were unavailable, so no independent-agent result is claimed; the audit proceeded sequentially and cited each validated finding.

## Prioritized fix / verification checklist

1. **Verify individual-project status (5 marks).** Fetch complete history and inspect contributors; also check repository collaborators or the project’s required authorship evidence. Suggested commands: `git fetch --unshallow && git shortlog -sne --all` and `gh api repos/Rohittt-Malviya/Capstone-Project/contributors --jq '.[] | [.login, .contributions] | @tsv'`.
2. **Verify local setup under the supported Node version.** With nvm available, run: `nvm install 20.19.0 && nvm use 20.19.0 && npm ci && (cd server && npm ci) && (cd client && npm ci) && npm run lint && npm run build && npm test`. For local PostgreSQL integration tests, configure `DATABASE_URL` to a disposable database ending in `_test`, then run `npm --prefix server run test:integration`. Do not point integration tests at development or production data.
3. **No feature-code fix is required by the evidence reviewed.** CI run `47175276904` completed successfully for the current main commit, including unit/integration/E2E checks and both container builds.
