# Digital Event Management System

XYZ Events centralizes event publishing, participant registration, seat-capacity control, and reporting in a role-based web application. It replaces spreadsheet/email-based event workflows with a React client, a TypeScript/Express API, and PostgreSQL.

## Architecture and technology

- **Frontend:** React 18, TypeScript, and Vite.
- **Backend:** Node.js 20, Express, TypeScript, Zod request validation, and JWT access/refresh tokens.
- **Database:** PostgreSQL 16, SQL migrations, transactional booking/cancellation, and a partial unique index for active bookings.
- **Deployment packaging:** Separate API and Nginx client Docker images; the client proxies `/api` to the API so refresh cookies remain same-origin.
- **Automation:** GitHub Actions CI runs lint, unit/integration/E2E tests, builds the frontend and both container images. Azure deployment is a separate manual workflow.

## Requirements

- Node.js 20 LTS (version pinned by `.nvmrc`)
- PostgreSQL 15+ (or Docker Compose)

## Local development

1. Copy `.env.example` to `.env` and set a strong `JWT_SECRET` and `ADMIN_PASSWORD`.
2. Start PostgreSQL with `docker compose up -d db` (or configure `DATABASE_URL` for an existing database).
3. Install the root, server, and client dependencies using the committed locks: `npm ci`, `(cd server && npm ci)`, and `(cd client && npm ci)`.
4. Run `npm run db:migrate` and `npm run db:seed-admin`.
5. To prepare all three roles and sample events, set the demo organiser/participant emails and passwords in `.env`, then run `npm run db:seed-demo`. This command is restricted to `NODE_ENV=development` and a database named `xyz_events` on `localhost` or `127.0.0.1`; it will refuse other targets.
6. Start both applications with `npm run dev`.

The API is available at `http://localhost:4000/api`; the client is at `http://localhost:5173`. API documentation is in `docs/openapi.yaml`.

The demo seed creates a published event with an active participant booking, a draft event, a cancelled event with cancellation history, and a completed event. Use `ADMIN_EMAIL`/`ADMIN_PASSWORD`, `DEMO_ORGANISER_EMAIL`/`DEMO_ORGANISER_PASSWORD`, and `DEMO_PARTICIPANT_EMAIL`/`DEMO_PARTICIPANT_PASSWORD` to sign in as each role. Choose local-only passwords; never reuse production credentials.

To run the production-shaped containers instead, copy `.env.example` to `.env`, replace the JWT and admin passwords, then run `docker compose up --build`. Open `http://localhost:8080`; Compose applies migrations and provisions the super admin from the configured environment. The API is reverse-proxied by the client container so refresh cookies remain same-origin. Compose passes `POSTGRES_PASSWORD` separately from `DATABASE_URL`, so passwords containing URL-reserved characters work without manual encoding.

If the API reports `password authentication failed for user "postgres"` after changing `POSTGRES_PASSWORD`, note that PostgreSQL keeps its original password in the persistent `postgres-data` volume and does not apply the new value automatically. Use the original password in `.env`, or update the PostgreSQL role password in the existing database; do not remove the volume unless its data is disposable.

## Roles and core behavior

- Participants can browse published events, book available seats until an event starts, cancel active registrations, and review their bookings.
- Organisers can create and manage their own events, view event-specific registrations, and export attendee CSVs. Draft events are editable; published events can be completed only after their end time.
- Super admins can manage all events and user accounts, view organization-wide dashboards, and export filtered event and registration reports.
- Each role has a dashboard: Super Admin sees organization totals; Organisers see only their own event and participant data; Participants see only their own booking data and available events.
- Booking and cancellation lock the event row in a database transaction. A partial unique index prevents duplicate active registrations, and seat availability is constrained at the database level.
- Deactivating a user or resetting their password increments their token version, invalidating existing access and refresh sessions. The last active Super Admin cannot be deactivated.

## Environment configuration

Copy `.env.example` to `.env`, then replace every `replace-with-...` value before starting the API. The application rejects the sample JWT/admin placeholders; use a unique local database password, a JWT signing secret of at least 32 random characters, and an admin password of at least 12 characters. Keep `.env` local—`.gitignore` excludes it. Production credentials belong in managed secrets, not repository files.

Required values are `DATABASE_URL`, `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. `CLIENT_ORIGIN`, `PORT`, `JWT_EXPIRES_IN`, and `ADMIN_NAME` have safe development defaults. `POSTGRES_PASSWORD` is passed separately to PostgreSQL by Compose; the API container receives it through `PGPASSWORD`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run API and client in development |
| `npm run build` | Build both applications |
| `npm test` | Run server tests |
| `npm --prefix server run test:integration` | Run PostgreSQL booking, dashboard, lifecycle, and user-management integration tests against `DATABASE_URL` ending in `_test` |
| `npm run lint` | Lint both applications |
| `npm run db:migrate` | Apply database migrations |
| `npm run db:seed-admin` | Create or reconcile the configured super admin from environment variables |
| `npm run db:seed-demo` | Add local demo accounts, events in each lifecycle status, and a sample booking (development-only local `xyz_events` database) |
| `npm run test:e2e` | Run Playwright smoke tests against a dedicated test database |
| `npm run test:e2e:install` | Install Chromium and its system dependencies |
| `npm run test:e2e:report` | Open the generated Playwright HTML report |

### End-to-end tests

E2E setup requires an explicit PostgreSQL database whose name ends in `_test`. It recreates that database before running, applies migrations and test fixtures, and clears test data afterward. Never set `E2E_DATABASE_URL` to a development or production database.

For example, start a disposable local PostgreSQL 16 instance and run the suite:

```sh
docker run -d --name xyz-events-e2e -e POSTGRES_PASSWORD=testpass \
  -e POSTGRES_DB=xyz_events_test -p 5433:5432 postgres:16
E2E_DATABASE_URL=postgres://postgres:testpass@localhost:5433/xyz_events_test \
  E2E_BASE_URL=http://127.0.0.1:5173 npm run test:e2e
docker stop xyz-events-e2e && docker rm xyz-events-e2e
```

Install Chromium and its system dependencies with `npm run test:e2e:install`. CI runs the same suite against its PostgreSQL 16 service and uploads the HTML report and failure artifacts.

Never commit `.env` files or production credentials. Deploy using managed secrets (for example Azure Key Vault) and federated GitHub Actions OIDC credentials.

## GitHub Actions

`.github/workflows/ci.yml` runs for pull requests and pushes to `main`. It provisions PostgreSQL, applies migrations, runs lint/unit/integration/E2E checks, builds the frontend and API, and verifies both Dockerfiles. The CI workflow does not deploy.

## Manual Azure Container Apps deployment

The optional `.github/workflows/deploy-azure.yml` is manual-only (`workflow_dispatch`); it publishes both images to ACR and updates existing Container Apps only when explicitly run. Configure the `production` GitHub environment and its required reviewers, then add these repository variables: `AZURE_CONTAINER_REGISTRY` (ACR name), `AZURE_RESOURCE_GROUP`, `AZURE_API_CONTAINER_APP`, `AZURE_WEB_CONTAINER_APP`, `AZURE_API_UPSTREAM` (the API app's HTTPS URL), and `CLIENT_ORIGIN` (the web app's HTTPS origin). Add the OIDC secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID`.

Provision the Container Apps and their managed identity/ACR pull access first. Configure the API app's `database-url`, `jwt-secret`, and `admin-password` Container Apps secrets, and make the managed PostgreSQL endpoint reachable from the API app. Set `ADMIN_NAME` and `ADMIN_EMAIL` repository variables. The API container takes a PostgreSQL advisory lock, applies migrations, and creates the initial super admin if it does not exist before serving traffic. Configure `CLIENT_ORIGIN` to the web app URL; the web container proxies `/api` to `AZURE_API_UPSTREAM`, keeping browser sessions same-origin.
