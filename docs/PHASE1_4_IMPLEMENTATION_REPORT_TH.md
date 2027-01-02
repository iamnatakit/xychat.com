# XYCHAT.APP — Phase 1.4 Enterprise Subscription & Billing Engine

## Baseline
- Repository: iamnatakit/xychat.com (branding XYCHAT.APP).
- main: 98ffdd6536cfcfe0246e1fded3530bb69fea3a37; Phase 1.2: ae19138c4adfc90cbca390c416ea49f1947f8f7b.
- Phase 1.3 draft PR #5, head 2631a13c2e9a6631693436e47612ea8b3a19ad22; push CI #28 and PR CI #29 both success before starting. Full source inventory: 59 remote blobs (58 text blobs matched local Git hashes, original binary logo preserved).
- Phase 1.4 stacked PR targets feature/phase-1.3-tenant-user-lifecycle. No merge, production deploy, DNS updates, real payment or real customer data.

## Implemented
1. Plan catalog and authenticated quote, integer minor-unit THB price snapshot, first-paid-term promotion versus regular renewal.
2. Additive Prisma MySQL migration: Subscription lifecycle fields, BillingOrder, BillingPayment, BillingInvoice.
3. Sandbox checkout, status timeline, cancel/expire/retry, deterministic payment references, transactional idempotency and invoice issuance.
4. Manual renewal, cancel at end of period, resume and plan/cycle changes after expiry; effective subscription status and active seat enforcement on quote and settlement.
5. Owner-only access (session, verified email, current policy and MFA), tenant isolation, rate limits, audit, fail-closed sandbox configuration, no client-controlled amounts.
6. Next.js Billing Workspace, plan selection, quote, sandbox settlement, cancellation/renewal, payment history and test invoice details; dashboard link and paid-through indicator.
7. Maintenance updates expired pending checkout; no automatic charge/real provider or financial-history deletion.
8. Unit and MySQL integration tests with existing Phase 1.2 and 1.3 regression suites and stacked branch CI.

## Verification
Local commands: Prisma validate/generate, TypeScript typecheck, unit tests, production build, pnpm audit --audit-level high. CI isolated MySQL 8 service applies all migrations, runs all test suites, build, dry-run maintenance and audit. Verify actual commit results on the PR; local environment has no MySQL 8 service. MySQL integration exercises concurrent replay, cross-tenant and role denial, amount injection, failure/expiry/cancel, invoice uniqueness, promo, renewal, seat cap recheck and sandbox disablement.

## Decisions for review
- Existing 20% monthly/30% annual first-paid-term promotion and 7% VAT test calculation retained. Paid renewal manually initiated; no auto-charge. Plan/cycle change only at end of active paid term, same-plan early renewal in final 30 days, early trial conversion replaces remaining trial. Active members count toward plan seats. Dates use UTC, display Asia/Bangkok. These billing rules are proposed and require business approval.
- Sandbox documents are not actual invoices/tax receipts. No real gateway or webhook, refunds, reconciliation, proration, coupons beyond current first-term discount, billing contact/tax identity, automatic renewal or provider integration.
- Sandbox cannot run in production or ordinary database. Production still needs independent review of payment integration, policy, tax and invoice requirements, concurrent real provider events, access security, dependency advisories, backup/restore, actual Plesk staging upgrade, mobile/browser UAT and live mail provider. No production certification claimed.

See [API_PHASE1_4.md](API_PHASE1_4.md).
