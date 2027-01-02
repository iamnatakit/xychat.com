# Phase 1.4 — Subscription & Billing Engine (sandbox)

All paths are relative to `/api/v1`. All new billing operations require an active, verified, current-policy-acknowledged OWNER with MFA; tenant scope derives from the session. A paused workspace cannot access these endpoints. The existing public POST /billing/quote remains a first-term marketing quote, not an entitlement or paid invoice.

| Method/path | Request | Result |
|---|---|---|
| GET /billing/summary | — | Subscription/effective status, current seat count, plan catalog, promotion flag, pending checkout, explicit sandbox/live/auto-charge flags |
| GET /billing/history?after=orderId | Optional cursor | Up to 50 tenant-scoped orders, payment and sandbox invoice; next cursor or null |
| POST /billing/estimate | plan, cycle | Authoritative integer-satang quote, proposed term dates, seat and lifecycle eligibility |
| POST /billing/checkout | plan, cycle, idempotencyKey (16–64 URL-safe chars) | Server-computed price snapshot; 30-minute pending order; same key + same inputs returns same order, different inputs conflict |
| POST /billing/sandbox/settle | id (order), outcome: success or failure | Local simulation ONLY; atomic payment, subscription, audit and invoice on success; failure leaves entitlement unchanged |
| POST /billing/checkout/cancel | id (order) | Cancel pending checkout, idempotent final cancellation |
| POST /billing/subscription/cancel | {} | Cancel future manual renewal, keep access through paidThrough; cancel pending order |
| POST /billing/subscription/resume | {} | Permit manual renewal again, including after expiration |

Success POSTs return HTTP 201 (Nest default); unauthorized 401, forbidden 403, validation or unavailable scoped order 400, lifecycle/idempotency conflict 409, rate limit 429, sandbox disabled 503. No API accepts tenant ID, amount, card data, currency, invoice ID or arbitrary payment reference from the client. No live webhook/gateway endpoint is provided.

## Policy

- Four existing plans Starter/Growth/Business/Enterprise, monthly or annual. Base amounts 490/990/2490/7990 THB/month; current first successful paid term discount 20% monthly, 30% annually; later renewal is full price. Existing 7% VAT calculation retained as a **test pricing assumption**, not a legal/tax determination. All persisted money values are integer satang.
- Trial conversion may occur early and the paid period begins on settlement, replacing remaining trial; no prorated credit/refund. Existing active paid term may only renew the same plan/cycle within its last 30 days; renewal extends from paidThrough. After expiration plan/cycle changes are permitted if ACTIVE seat count fits target plan. UTC calendar months/year, clamp at the target month's last day. No auto-charge, real payment, credit card, refund, tax invoice, proration or deferred plan-change scheduling.
- A canceled subscription retains current paid entitlement until the end of that term. Resume explicitly re-enables future manual checkout. Effective status expires at the time boundary; the existing team entitlement requires active trial/paid term, rejects unknown plans/cycles, and rejects sandbox-derived payment when sandbox disabled or production. Other roadmap modules have no implementation yet; do not claim comprehensive feature/action quotas.
- Tenant lock serializes checkout, success/failure, cancellation, invitation and membership changes. One pending checkout at a time; same-outcome replay returns persisted payment/invoice; opposite outcome or expired transition conflicts. Final settlement re-checks price and seats. Payment references and invoice numbers are server-generated with one payment and invoice unique per order.
- Failed, canceled or expired checkout never activates a subscription or uses first-term promotion. Prior migrated paidThrough suppresses first-term promotion to avoid granting a duplicate discount. Paid orders are labeled SANDBOX; invoice is a test document only.
- Audit events store action, actor, order/subscription and request IDs. Billing records retained; maintenance marks expired pending orders without deleting financial history.

## Isolation and Plesk

Use a separate MySQL 8 database named with suffix `_sandbox` or `_test`. Set `BILLING_SANDBOX_ENABLED=true` with non-production NODE_ENV. API verifies both name and environment; production bootstrap refuses explicit sandbox enablement, checkout disabled by default, and sandbox-derived entitlement fails closed in production. Never copy sandbox payment records to production. No payment credentials needed. Follow Phase 1.2 Plesk prerequisites; migration additive. Backup and use staging before any approved deployment.

No real payment gateway is selected. Future production adapter needs a separately approved provider, secure signed webhook and replay verification, amount/currency/merchant checks, reconciliation, settlement and refunds, invoice/tax policy and end-to-end provider testing.
