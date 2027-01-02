# XYCHAT.APP — Enterprise Phase 1 Core Platform

Next.js / NestJS / TypeScript / MySQL 8 / Prisma monorepo. This is pre-production code, not a live product. The source extends the user's v0.2 Homepage ZIP, with the approved transparent 1:1 XYChat.app logo. The intended public URL is https://xychat.app; DNS, hosting and production deployment have not been configured or verified by this change.

## Local development

Prerequisites: Node.js 24, pnpm 11.25.0, Docker Compose or a dedicated MySQL 8 database.

1. `pnpm install --frozen-lockfile`
2. `docker compose up -d mysql` (local development only; wait for healthy) or create a dedicated MySQL database.
3. Copy `apps/api/.env.example` to `apps/api/.env`; set DATABASE_URL to mysql://xychat:local-dev-only@127.0.0.1:3306/xychat for Compose only. Copy `apps/web/.env.example` to `apps/web/.env.local`.
4. `pnpm db:generate && pnpm db:deploy`
5. Terminal 1: `pnpm dev:api`. Terminal 2: `pnpm dev:web`.
6. Browse http://localhost:3000/register, create your own workspace and trial. No seeded admin or default password. Never use real customer data for development.

`pnpm typecheck`, `pnpm test`, `pnpm build`. Run `pnpm test:integration` against an isolated MySQL test database with DATABASE_URL and WEB_ORIGIN exported; the integration test creates and cleans up its own test accounts. CI uses MySQL 8 and does not deploy.

## Implemented phase scope
- Public responsive homepage with 10 sections, actual logo, API-driven quotes, 30-day trial registration.
- Tenant/user/membership/session/subscription/audit database and initial migration.
- Register, sign in/out, switch workspace, role-enforced dashboard, team listing/add existing account, audit listing. Session authentication uses random opaque tokens with server-side revocation.
- Trial record and promotion quote only; payment gateway, recurring billing, paid subscription activation and full entitlement enforcement are not implemented.
- 24 module catalog, most modules are roadmap only. No live AI or integrations. No fake customer metrics on authenticated dashboard.
- No deployment or release automation.

See [implementation report](docs/PHASE1_IMPLEMENTATION_REPORT_TH.md), [security](docs/SECURITY_PHASE1.md), [API](docs/API_PHASE1.md), and [Plesk runbook](docs/DEPLOYMENT_PLESK.md).

## Phase 1.2 security review branch
On the security-hardening feature branch, workspace access requires verified email, current privacy-notice acknowledgement and MFA for OWNER/ADMIN. Use /security after registration. See [Phase 1.2 API and Plesk prerequisites](docs/API_PHASE1_2.md) and [implementation report](docs/PHASE1_2_IMPLEMENTATION_REPORT_TH.md). Email adapter and policy approval are required before production startup. Mock mode is test-only; no production deployment configured.

## Phase 1.3 tenant and user lifecycle review branch
Stacked on Phase 1.2; workspace and membership states, owner transfer, invitation-only admission, offboarding, profile and password update, MFA recovery/device rotation, and tenant-scoped session revocation. See [API and state rules](docs/API_PHASE1_3.md) and [implementation report](docs/PHASE1_3_IMPLEMENTATION_REPORT_TH.md). This is not a production release.

## Phase 1.4 sandbox subscription and billing review branch
Stacked on Phase 1.3. Owner-only billing, server-priced integer-satang checkout, sandbox success/failure, test invoice, manual renewal/cancellation, payment history and subscription seat enforcement. Sandbox is disabled by default; requires a non-production dedicated *_sandbox or *_test MySQL database and explicit BILLING_SANDBOX_ENABLED=true. No live payment or automatic charge. See [API and policies](docs/API_PHASE1_4.md) and [implementation report](docs/PHASE1_4_IMPLEMENTATION_REPORT_TH.md).
