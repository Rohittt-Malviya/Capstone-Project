# Security release checklist

- [ ] Configure a unique, random `JWT_SECRET` of at least 32 characters through a managed secret store.
- [ ] Set `ADMIN_PASSWORD` through a managed secret store; initial admin creation is insert-only, so document and use an audited rotation procedure.
- [ ] Use HTTPS in production; the refresh cookie is `HttpOnly`, `SameSite=Strict`, and `Secure` in production.
- [ ] Set `CLIENT_ORIGIN` to the exact production frontend origin.
- [ ] Keep PostgreSQL private, require TLS, and use a least-privilege application role.
- [x] Run the API process as a non-root user in its container.
- [ ] Run migrations with a separate deployment identity where possible; do not expose database credentials to the client.
- [ ] Review role checks, event ownership, booking concurrency behavior, and error responses before release.
- [ ] Run CI and review changes before merging; configure Azure GitHub Actions OIDC and production approval outside this repository.
