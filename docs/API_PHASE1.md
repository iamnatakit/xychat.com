# API v1: implemented endpoints
All paths prefixed /api/v1. Auth uses HttpOnly xychat_session cookie; unsafe requests require Origin matching WEB_ORIGIN. No bearer token or client-provided role/tenant authorization. POST success default Nest status 201. Standard Nest error responses and X-Request-ID.
| Method | Path | Access / request |
|---|---|---|
| GET | /health, /health/live | Public |
| GET | /health/ready | Public, checks DB |
| GET | /plans, /modules | Public |
| POST | /billing/quote | Public, plan code + cycle (monthly/annual) |
| POST | /auth/register | Public; email, password, tenantName, plan, cycle |
| POST | /auth/login | Public; email, password |
| GET | /auth/me | Session |
| POST | /auth/switch | Session; tenantId validated against membership |
| POST | /auth/logout | Session |
| GET | /dashboard/overview | Any role; current tenant only |
| GET | /teams | OWNER/ADMIN/MEMBER |
| POST | /teams | OWNER; existing account email, ADMIN/MEMBER/VIEWER |
| GET | /audit-logs | OWNER/ADMIN; latest 100 |
## DB
Tenant 1:N Membership N:1 User; Session references unique (tenantId,userId) Membership and User; Tenant 1:1 Subscription, 1:N AuditLog. All protected queries use session tenantId. All audit records contain actorId, action, tenantId, requestId and optional resourceId, no password/token.
## Pricing
Integer satang arithmetic, 20% monthly and 30% annual on undiscounted 12-month price; VAT 7% rounded to satang. Trial record has status and end date. Quotes are estimates, no financial transactions. Renewal, discount eligibility, billing snapshots and entitlement enforcement are future work.
