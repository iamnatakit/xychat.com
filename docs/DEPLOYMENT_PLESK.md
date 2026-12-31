# XYCHAT.APP — Plesk Shared Hosting — preflight and staging runbook (not deployed)

Hosting support is NOT verified. Require Node.js Toolkit supporting Node 24 and pnpm 11, shell or build artifact installation, separate persistent web and API applications, MySQL 8, TLS, a supported upstream routing mechanism and environment variables. If the provider cannot host both processes or runtime ports, move API to VPS or managed Node service rather than replacing the stack.

1. Create a private staging domain and a dedicated MySQL database/user; separate staging credentials from production. Obtain approved DNS and TLS. Restrict staging access to authorized testers.
2. Install dependencies at monorepo root using `pnpm install --frozen-lockfile`; generate Prisma client using `pnpm db:generate`. Build using `pnpm build` (set API_INTERNAL_URL in web environment before build). Keep node_modules on same platform/runtime.
3. Configure API app root apps/api, startup file dist/main.js, NODE_ENV=production, WEB_ORIGIN=https://<staging-web-host>, DATABASE_URL, provider-assigned PORT and BIND_HOST as required by host. No hardcoded credentials. API should only be reachable via approved web proxy/private network if supported.
4. Run `pnpm db:deploy` only on the dedicated staging database after backup. Confirm /api/v1/health/ready.
5. Web app root apps/web, startup file server.cjs (if Plesk supports custom startup) or provider-supported `pnpm start`; configure NODE_ENV=production and assigned PORT. API_INTERNAL_URL points to approved upstream before build. Next rewrites /api/v1/* to backend; verify forwarding Origin and Set-Cookie. If using Plesk reverse proxy instead of Next rewrites, preserve same public origin and verify with real registration.
6. UAT: desktop/mobile homepage, signup/login/logout, switch workspace, OWNER vs VIEWER, unauthorized foreign tenant switch, trial/quote, audit visibility; confirm no fake activity metrics and no real payments. Review logs and resource use. Validate HTTPS Secure cookie and deny untrusted Origin.
7. Backups: database consistent dump and restore to separate test database; preserve previous source and deployment artifact. On failed migration stop, restore approved snapshot only with explicit authorization. Confirm migration compatibility before rollback.
8. No production release until CI pass, security and privacy controls from SECURITY_PHASE1 complete, Plesk sizing approved and UAT accepted. No deploy action exists in CI.

## Intended production domain (not deployed)
The planned public origin is `https://xychat.app`. After explicit deployment approval and DNS/TLS verification, set API `WEB_ORIGIN=https://xychat.app` (exact origin, no trailing slash). Configure the private `API_INTERNAL_URL` independently per hosting environment; do not point the API proxy at the public frontend. Keep local and staging origins distinct. No DNS or hosting changes are performed by this repository update.
