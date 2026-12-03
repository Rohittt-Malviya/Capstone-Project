# Functional QA and Requirements Report

**Run date:** 2026-12-03
**Base commit:** `f606ccb74dc4632e90318e8f586ec3decbcc90e0`
**Scope:** Dashboard completion, event lifecycle, user administration, reports, placeholder credential cleanup, and regressions.
**Azure:** Not tested or deployed; deployment is intentionally owner-managed.

> Historical report for the stated base/change set. It is not verification of later commits or the current working tree; use CI results tied to the exact commit being evaluated.

## Verification summary

| Area | Result | Evidence |
|---|---|---|
| Super Admin dashboard | PASS | Organization-wide user/event/booking/capacity KPIs, event statistics, recent registrations, users, and events render from `/api/dashboard/admin`. |
| Organiser dashboard | PASS | Event and participant data are constrained by authenticated `organiser_id`; database integration tests verify no cross-organiser rows or totals leak. |
| Participant dashboard | PASS | Booking totals/history and upcoming events are scoped to the authenticated participant; integration and browser tests pass. |
| Dashboard authorization | PASS | Missing credentials return 401; cross-role dashboard access returns 403. |
| Organiser login | PASS | E2E provisions an organiser as Super Admin, signs out, logs in as the new organiser, and verifies its dashboard and restricted navigation. |
| Event completion | PASS | Only an event owner or Super Admin can complete a published event after its end time. Ended published events reject new bookings; completed events cannot be republished, unpublished, or cancelled. |
| User administration | PASS | Super Admin can search/filter safe user records, provision organisers, reset passwords, and deactivate/reactivate accounts. Reset/deactivation/reactivation increment token versions; self-deactivation and disabling the last active Super Admin are blocked. |
| Reports and CSV | PASS | Existing admin/attendee exports remain; admin report endpoints accept status and date filters, with filters covered by integration tests. |
| Booking and capacity | PASS | Existing row locks, transactions, partial unique index, cancellation seat restoration, and concurrent-capacity tests pass. |
| Environment examples | PASS (working tree) | Fixed values were replaced by explicit placeholders. API/JWT and seed-admin validation reject the sample JWT/admin placeholders. `.env` remains ignored. |
| Database migration | PASS | Existing schema already supports event statuses, user activation, and token versions; no schema change or migration was required. `npm run db:migrate` completed successfully. |
| Azure deployment | NOT VERIFIED | No Azure workflow was triggered, no Azure resource was modified, and no deployment endpoint was tested. |

## Implemented APIs

- `GET /api/dashboard/admin` — organization-wide KPIs and recent activity; SUPER_ADMIN only.
- `GET /api/dashboard/organiser` — own event, capacity, registration, and participant statistics; ORGANISER only.
- `GET /api/dashboard/participant` — own booking summary, history, and available events; PARTICIPANT only.
- `GET /api/admin/users?search=&role=` — safe user records with optional name/email search and role filtering; SUPER_ADMIN only.
- `PATCH /api/admin/users/:userId/status` — activate/deactivate while invalidating sessions and protecting the last active administrator.
- `POST /api/events/:eventId/complete` — complete an owned, published event after its end time.
- `GET /api/admin/reports` and `/api/admin/reports.csv` — optional `from`, `to`, and `status` filters.

User API responses do not include password hashes or token versions. Organiser dashboard and attendee queries always filter through events owned by that organiser.

## Test and build results

Executed locally on Node.js `v20.19.0` with an isolated PostgreSQL 16 test database:

| Command/check | Result |
|---|---|
| `npm run build` | PASS — server TypeScript and frontend production build |
| `npm run lint` | PASS — server and client |
| `npm test` | PASS — 4 non-database unit cases; database suites are gated off in this command |
| `npm --prefix server run test:integration` | PASS — 7 PostgreSQL integration tests, including role-scoped dashboard totals, user session invalidation, event completion, and concurrent capacity |
| `npm run test:e2e` | PASS — 15 Playwright tests, including all three role journeys, user management, booking, cancellation, and event completion |
| `docker build -f Dockerfile.server -t capstone-events-api:audit .` | PASS |
| `docker build -f Dockerfile.client -t capstone-events-web:audit .` | PASS |

The local E2E setup recreated and used only the explicitly named `xyz_events_test` database. No production database was accessed.

## Environment and history note

The audited base commit tracked fixed values in `.env.example`; this change replaces them in the working tree but does not rewrite Git history. The available checkout is shallow, so earlier history beyond the base commit was not inspected. The values were not verified as production credentials. Rotate any of them if reused outside local development; removing them from the latest version does not remove historical copies.

## CI and manual deployment

The repository's GitHub Actions CI workflow remains unchanged. The last observed green run was for the pre-change base commit; this working-tree revision has been verified locally but must still pass its PR-specific CI after it is pushed.

Azure deployment remains manual and NOT VERIFIED. Before the owner deploys, provision the Azure Container Apps, ACR access, managed PostgreSQL connectivity, and `production` GitHub environment; configure the existing deployment workflow's repository variables and OIDC secrets; add the API Container Apps secrets `database-url`, `jwt-secret`, and `admin-password`; and verify the frontend/API URLs and database connection after deployment.
