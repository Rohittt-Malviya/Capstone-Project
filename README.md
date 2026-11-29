# XYZ Events

An event management system with role-based access for participants, organisers, and super admins. It includes a PostgreSQL-backed Express API and a React client.

## Requirements

- Node.js 20 LTS (version pinned by `.nvmrc`)
- PostgreSQL 15+ (or Docker Compose)

## Local development

1. Copy `.env.example` to `.env` and set a strong `JWT_SECRET` and `ADMIN_PASSWORD`.
2. Start PostgreSQL with `docker compose up -d db` (or configure `DATABASE_URL` for an existing database).
3. Install the root, server, and client dependencies using the committed locks: `npm ci`, `(cd server && npm ci)`, and `(cd client && npm ci)`.
4. Run `npm run db:migrate` and `npm run db:seed-admin`.
5. Start both applications with `npm run dev`.

The API is available at `http://localhost:4000/api`; the client is at `http://localhost:5173`. API documentation is in `docs/openapi.yaml`.

To run the production-shaped containers instead, copy `.env.example` to `.env`, replace the JWT and admin passwords, then run `docker compose up --build`. Open `http://localhost:8080`; Compose applies migrations and provisions the super admin from the configured environment. The API is reverse-proxied by the client container so refresh cookies remain same-origin.

## Roles and core behavior

- Participants can browse published events, book available seats, cancel active registrations, and review their bookings.
- Organisers can create and manage their own events. Draft events are editable; published events can be cancelled but not edited.
- Super admins can manage all events and view SQL-generated event and registration reports.
- Booking and cancellation lock the event row in a database transaction. A partial unique index prevents duplicate active registrations, and seat availability is constrained at the database level.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run API and client in development |
| `npm run build` | Build both applications |
| `npm test` | Run server tests |
| `npm run lint` | Lint both applications |
| `npm run db:migrate` | Apply database migrations |
| `npm run db:seed-admin` | Create the initial super admin from environment variables if it does not exist |

Never commit `.env` files or production credentials. Deploy using managed secrets (for example Azure Key Vault) and federated GitHub Actions OIDC credentials.

## Azure Container Apps

The optional `.github/workflows/deploy-azure.yml` publishes both images to ACR and updates existing Container Apps after a push to `main`. Configure the `production` GitHub environment and its required reviewers, then add these repository variables: `AZURE_CONTAINER_REGISTRY` (ACR name), `AZURE_RESOURCE_GROUP`, `AZURE_API_CONTAINER_APP`, `AZURE_WEB_CONTAINER_APP`, `AZURE_API_UPSTREAM` (the API app's HTTPS URL), and `CLIENT_ORIGIN` (the web app's HTTPS origin). Add the OIDC secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, and `AZURE_SUBSCRIPTION_ID`.

Provision the Container Apps and their managed identity/ACR pull access first. Configure the API app's `database-url`, `jwt-secret`, and `admin-password` Container Apps secrets, and make the managed PostgreSQL endpoint reachable from the API app. Set `ADMIN_NAME` and `ADMIN_EMAIL` repository variables. The API container takes a PostgreSQL advisory lock, applies migrations, and creates the initial super admin if it does not exist before serving traffic. Configure `CLIENT_ORIGIN` to the web app URL; the web container proxies `/api` to `AZURE_API_UPSTREAM`, keeping browser sessions same-origin.
