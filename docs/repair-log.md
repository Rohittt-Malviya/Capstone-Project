# Repair Log

## Deployment trigger safety

- **Symptom:** The Azure deployment workflow could run automatically after a CI `workflow_run` completed on `main`.
- **Root cause:** `.github/workflows/deploy-azure.yml` declared an automatic `workflow_run` trigger and referenced its run metadata.
- **File changed:** `.github/workflows/deploy-azure.yml`
- **Command that now passes:** `grep -nE 'workflow_dispatch|workflow_run|push:' .github/workflows/deploy-azure.yml` → `workflow_dispatch:`
