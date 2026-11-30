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
- **GitHub PR verification at this entry:** Pending actual run; subsequent PR-run evidence is recorded below.

## PR #5 CI failure investigation

- **Investigation date:** 2026-11-30.
- **Initial symptom:** PR #5 run `46371022634` was initially reported as `failure` for event `pull_request`, branch `gate5/pin-workflow-actions-20261130`, head SHA `4d459b94527886f63f45594434e5f90b701aa85d`. Workflow ID `434886727` is `CI` at `.github/workflows/ci.yml`; attempt 1 was created and started at `2026-11-30T07:04:55Z` and last updated at `2026-11-30T07:12:38Z`.
- **Attempt 1 evidence:** `gh run view 46371022634 --attempt 1 --json jobs,conclusion,status,event` returned `{"conclusion":"failure","event":"pull_request","jobs":[],"status":"completed"}`. The Jobs API and check-suite API reported zero jobs/check runs. CLI log retrieval returned `log not found`; the attempt log endpoint returned HTTP 404; the artifact endpoint returned zero artifacts. The available evidence does not establish approval gating, permissions, workflow configuration, runner failure, cancellation, action policy, or application failure.
- **Later attempt observation:** Attempt 2 for the same run/head SHA started at `2026-11-30T07:16:59Z`, before this investigation began, and completed successfully at `2026-11-30T07:18:40Z`; it is the current run conclusion. This agent did not approve or rerun the workflow. Its three jobs all concluded `success`: `checks`, `container-images (Dockerfile.server)`, and `container-images (Dockerfile.client)`. The checks job passed installs, migrations, client/server lint, unit and PostgreSQL integration tests, client build, Playwright E2E, and the report-upload step. The run has a `playwright-report` artifact (ID `15354444486`) and two Docker build artifacts.
- **Attempt 2 log search:** The error/permission/secret search found a PostgreSQL duplicate-key line during the successful `checks` job's container shutdown. It is not evidence for the attempt 1 failure: attempt 2's integration step and all three jobs succeeded. Logs also contain the configured test `JWT_SECRET` environment variable name; its literal test value is intentionally not copied here. No production secret dependency was found in the CI workflow.
- **Workflow comparison:** PR #5 changed only `.github/workflows/deploy-azure.yml`; the CI workflow blob SHA was identical at the PR head and the successful main commit (`f75b0c1525d6d5b26c8db910667ef65c78b38b55`). Current CI triggers on `pull_request` to `main` and `push` to `main`, with `contents: read`; its `checks` and `container-images` jobs do not write to the repository. The checks job uses test-only PostgreSQL/JWT environment values and uploads the Playwright report. Container builds set `push: false`. All third-party actions are pinned to full SHAs. No PR comment or repository-write step is present.
- **Deployment workflow review:** `.github/workflows/deploy-azure.yml` triggers only on `workflow_dispatch`, grants `contents: read` and `id-token: write`, and uses production Azure secrets in its manual deployment job. It was not invoked by this investigation.
- **Settings checks:** `GET /repos/Rohittt-Malviya/Capstone-Project/actions/permissions`, `GET /repos/Rohittt-Malviya/Capstone-Project/actions/permissions/workflow`, and `GET /repos/Rohittt-Malviya/Capstone-Project/branches/main/protection` each returned HTTP 403 with `Resource not accessible by integration`. `GET /repos/Rohittt-Malviya/Capstone-Project/rulesets` returned `[]`. Thus Actions policies and branch protection remain unverified; the visible rulesets endpoint returned no entries.
- **Workflow YAML validation:** Ruby YAML parsing succeeded for both workflow files. No workflow or application code was changed, so the failing attempt's commands were not reproduced locally.
- **Primary category:** G — Unknown. Evidence quote: `"conclusion":"failure","event":"pull_request","jobs":[],"status":"completed"` together with the attempt log endpoint's HTTP 404. The later successful attempt does not reveal the cause of attempt 1.
- **Repository fix:** None indicated by available evidence. No settings were changed, no workflow was rerun by this agent, no deployment occurred, and `main` was not modified.
- **Administrator handoff:** Inspect repository Settings → Actions → General, including allowed actions, workflow permissions, and PR workflow approval policy; inspect Settings → Branches/rulesets for `main` protection and required checks. The administrator should also review any retained attempt 1 run diagnostics. Required check names cannot be compared against protection rules while the protection endpoint returns 403; the successful attempt's actual job names are `checks`, `container-images (Dockerfile.server)`, and `container-images (Dockerfile.client)`. No allowlist issue was evidenced. After any settings action, confirm with `gh run list --event pull_request --limit 3`.
- **Disposition:** Initial failure cause remains undetermined; current PR run attempt 2 is green. No no-op PR was created to trigger CI.
