# Phase 1.3 — Tenant & User Lifecycle API

All paths are relative to `/api/v1`. Existing Phase 1.2 cookie-based authentication, origin checks, privacy notice, verified email, session expiry and MFA requirements are retained. Lifecycle mutations re-read the session, membership and tenant using MySQL transactions and row locks. IDs are scoped to the active tenant, never accepted as an authorization grant.

| Method/path | Body | Authorization and result |
|---|---|---|
| POST /lifecycle/workspace/name | name | Active owner; rename and audit |
| POST /lifecycle/workspace/status | status: ACTIVE or PAUSED | Owner; pause revokes other workspace sessions and pending invitations; owner may resume |
| POST /lifecycle/members/role | id (membership), role: ADMIN/MEMBER/VIEWER | Active owner; active non-owner only; revoke affected tenant sessions |
| POST /lifecycle/members/status | id, status: ACTIVE/SUSPENDED/REMOVED | Active owner; enforce entitlement on reinstatement; revoke affected tenant sessions |
| POST /lifecycle/members/leave | empty object | Active non-owner; mark removed, revoke tenant sessions, clear cookie |
| POST /lifecycle/workspace/transfer | id, password, mfaCode | Owner; fresh password and MFA/recovery; target active, verified, MFA-enabled admin; atomic role swap, revoke both tenant sessions and old owner's pending invitations |
| POST /lifecycle/profile | displayName | Authenticated user; update own account |
| POST /lifecycle/password/change | password, newPassword, mfaCode (when enabled) | Verified account; fresh credentials, invalidate reset challenges and all sessions, issue new cookie |
| POST /lifecycle/mfa/recovery-rotate | password, mfaCode | Verified MFA-enabled user; invalidate previous recovery codes; return 8 once; revoke other account sessions |
| POST /lifecycle/mfa/device/start | password, mfaCode | Verified MFA-enabled user; return new secret and URI, encrypted pending key bound to current session for 10 minutes; old key remains valid |
| POST /lifecycle/mfa/device/confirm | code | Same session plus valid new TOTP; replace key, regenerate recovery codes, revoke all existing sessions and issue new cookie |
| POST /lifecycle/invitations/join | token, password, mfaCode (when enabled), version, acknowledged: true | Single-use email-bound invitation; new account without extra trial workspace, or existing account with valid password/MFA; create/reactivate membership, audit and issue cookie |
| GET /teams?status=ACTIVE&after=membershipId | — | Active team access; owners may filter all states and paginate, others see active members only; up to 100 items |

POSTs return 201 on success by Nest default. Invalid parameters/invalid invitation: 400; invalid session/credentials: 401; role, state, quota, or policy denial: 403; membership/invariant conflict: 409; throttling: 429. Secrets must not be logged or stored by UI. Recovery codes are shown once. Email delivery still requires the configured provider from Phase 1.2.

### State rules
* Membership ACTIVE → SUSPENDED or REMOVED; SUSPENDED → ACTIVE or REMOVED; REMOVED → ACTIVE only via new authorized invitation. Owners cannot leave, be suspended, removed, or assigned via ordinary role changes; ownership transfer is the dedicated operation.
* ACTIVE memberships, including the owner, occupy seats. A suspended or removed member does not occupy a seat. Reinstatement checks the current quota under a tenant lock.
* PAUSED workspace denies ordinary workspace access; owner can reach security/resume controls. Pausing invalidates pending invitations and sessions for other users, not their membership in unrelated tenants.
* Password change and MFA rotation are global account operations. Membership changes and transfer are tenant-scoped.
* `joinedAt` records current admission date; it is not a verified historical registration timestamp for migrated memberships.
* Device replacement is not MFA bypass or lost-all-factors recovery. Pending replacement expires after 10 minutes and maintenance clears expired records.

### Migration and operations
Apply only after backup and Phase 1.2 migrations: `pnpm db:generate`, `pnpm db:deploy` on a separately provisioned MySQL 8 database. Migration is additive; default existing workspace/member states are ACTIVE and missing joinedAt values are initialized during migration. No production migration is run by CI. Plesk still requires Node 24 support, environment configuration, HTTPS and scheduled maintenance as in the Phase 1.2 runbook. Validate upgrade with real staging clone and approved retention/notification/privacy settings before release.
