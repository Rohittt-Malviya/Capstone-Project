# Repair Log

## Deployment trigger safety

- **Symptom:** The Azure deployment workflow could run automatically after a CI `workflow_run` completed on `main`.
- **Root cause:** `.github/workflows/deploy-azure.yml` declared an automatic `workflow_run` trigger and referenced its run metadata.
- **File changed:** `.github/workflows/deploy-azure.yml`
- **Command that now passes:** `grep -nE 'workflow_dispatch|workflow_run|push:' .github/workflows/deploy-azure.yml` → `workflow_dispatch:`

## Folder lint scripts and ESLint configuration

- **Symptom:** `npm run lint` failed in both `/client` and `/server` with `npm error Missing script: "lint"`.
- **Root cause:** Neither package manifest defined a lint script, neither package declared its ESLint dependencies, and neither folder contained an ESLint flat configuration.
- **Files changed:** `client/package.json`, `client/package-lock.json`, `client/eslint.config.js`, `server/package.json`, `server/package-lock.json`, `server/eslint.config.js`
- **Lint fixes:** No source-code lint fixes were required; the first lint pass reported zero errors and zero warnings in both folders.
- **Commands that now pass:** `npm run lint` in `/client` exit code 0; `npm run lint` in `/server` exit code 0.

## PostgreSQL test suite and booking update fix

- **Symptom:** The expanded integration suite returned HTTP 500 while a protected event update used integer subtraction with ambiguous PostgreSQL parameter types.
- **Root cause:** The `UPDATE events` statement subtracted `$7 - $8` while both parameters had unknown SQL types, producing `operator is not unique: unknown - unknown`.
- **Application file changed:** `server/src/app.ts`
- **Application fix:** Cast `$7` and `$8` to `integer` in the seats-available arithmetic expression.
- **Test files changed:** `server/test/booking.integration.test.ts`
- **Test fixes:** Added a test-database safety guard, explicit integration coverage for protected-route authentication and roles, and measured seats-available output for the concurrency assertion. No test expected value was weakened.
- **Server manifest changed:** `server/package.json`
- **Test scripts added:** `test:unit` and `test:integration`.
- **Commands that now pass:** Unit: 2/2; integration: 3/3; 20 repeated integration runs: 20/20 with `seats_available=0`; clean-database full suite: 5/5.

## Gate 4 Playwright smoke suite

- **Symptom:** The project had no reproducible browser smoke test setup, dedicated test database guard, or Playwright CI quality gate.
- **Root cause:** Playwright and browser dependencies were absent; the CI workflow had no E2E database configuration or artifact upload; no browser smoke fixtures existed.
- **Files changed:** `package.json`, `package-lock.json`, `playwright.config.ts`, `e2e/globalSetup.ts`, `e2e/globalTeardown.ts`, `e2e/helpers.ts`, `e2e/auth.spec.ts`, `e2e/events.spec.ts`, `e2e/registration.spec.ts`, `e2e/cancellation.spec.ts`, `e2e/authorization.spec.ts`, `.github/workflows/ci.yml`, `.gitignore`
- **Application fixes:** No application business logic was changed for Gate 4.
- **Test fixes:** Added explicit `E2E_DATABASE_URL` validation, test-database reset and safe teardown, browser UI fixtures, direct test-only JWT signing for API authorization setup, exact status selectors, and browser concurrency coverage.
- **Commands that now pass:** `npm --prefix client run lint`; `npm --prefix server run lint`; `npm --prefix server run test:unit`; `npm --prefix server run test:integration`; `CI=true npm --prefix client run build`; `E2E_DATABASE_URL=postgres://postgres:testpass@localhost:5433/xyz_events_test npm run test:e2e`.
- **Evidence:** Final Playwright run: 9 passed, 0 failed, 0 skipped, duration 16.4 seconds.

## Gate 5 GitHub Actions CI verification

- **Symptom:** CI did not invoke the folder-specific lint, unit, PostgreSQL integration, or client build commands, and its integration script hardcoded a different test database URL than the workflow service.
- **Root cause:** `.github/workflows/ci.yml` used aggregated root scripts while `server/package.json` embedded a local-only connection URL in `test:integration`.
- **Files changed:** `.github/workflows/ci.yml`, `server/package.json`, `server/test/booking.integration.test.ts`, `e2e/globalSetup.ts`, `e2e/globalTeardown.ts`, `playwright.config.ts`, `README.md`
- **Fix:** Split CI checks into explicit steps, use the job's PostgreSQL 16 test-only `DATABASE_URL`, strengthen the database safety checks to require an `_test` suffix, pin CI actions to verified commit SHAs, install Playwright system dependencies, and document safe local E2E setup.
- **Local commands that now pass:** `npm ci`; `npm --prefix server ci`; `npm --prefix client ci`; `npm run db:migrate`; client/server lint; server unit/integration tests; `CI=true npm --prefix client run build`; Playwright E2E (9/9).
- **GitHub PR verification:** Pending actual run; do not treat local results as GitHub CI evidence.
