# XYCHAT.APP security API v1 (Phase 1.2 review candidate)
Existing /api/v1 endpoints remain; direct POST /teams now rejects and directs callers to invitations. Existing sessions are expired by migration. Register/login create a session; workspace operations require verified email and current privacy acknowledgement, plus MFA for OWNER/ADMIN. Login supports optional mfaCode which is mandatory when MFA is enabled. Session credentials and security tokens never appear in real HTTP responses except the one-time authenticator setup secret/recovery codes. Mock email tokens appear only when NODE_ENV=test and MAIL_MODE=mock.

## New routes (prefix /api/v1/security)
| Method | Path | Access / input |
|---|---|---|
| GET | policy | Public; configured policy version and text |
| GET | status | Session, including pending; current user only |
| POST | email/request | Session; sends link to its account email |
| POST | email/confirm | Session; token from same account |
| POST | password/request | Public; email; generic response |
| POST | password/reset | Public; token, password; revokes all sessions, preserves MFA |
| POST | mfa/setup | Verified session; current password; authenticator enrollment |
| POST | mfa/confirm | Session; 6-digit TOTP activates MFA, rotates session, eight recovery codes once |
| POST | consent | Verified session; purpose=privacy_notice or marketing, granted boolean, current version |
| POST | sessions/revoke-others | Session; revoke other sessions for current user |
| POST | sessions/revoke | Session; id of another session owned by user |
| GET | invitations | Owner; list own tenant only |
| POST | invitations | Owner; email, role ADMIN/MEMBER/VIEWER; subject to entitlement |
| POST | invitations/revoke | Owner; own tenant invitation id |
| POST | invitations/accept | Verified session and notice acknowledgement; token bound to recipient email |
| GET | entitlements | Workspace-authorized session; status, limit, member count |

All unsafe methods require exact Web Origin; DTO whitelist, no client-provided tenant for scoped operations. Session cookie required for session routes; mutations use MySQL-backed sensitive-IP limits and selected per-account/tenant limits on top of existing throttler. Tokens are random, hashed in database, time-limited and atomically consumed. MFA TOTP is 6 digits, SHA1, 30s, +/-1 step, one-time use; AES-256-GCM encrypted credential and high-entropy single-use recovery codes. No MFA disable/recovery override is implemented: lost authenticator and all recovery codes require an approved support procedure (not public bypass).

## Security mail adapter (not configured/tested with real provider)
SECURITY_MAIL_URL is a trusted HTTPS endpoint under operator control; SECURITY_MAIL_KEY bearer credential. POST JSON {to,kind,link}; kind verify/reset/invite. It must deliver the fragment-token link to the exact recipient, avoid logging body/link, reject unauthorized requests and return 2xx only for accepted delivery. Timeout 8 seconds; redirects rejected. No provider account or credential assumed. Password recovery response is generic even if delivery fails; provider monitoring required. No retry queue in this release. Users may request again subject to limits. Email confirm and invitation accept need a signed-in matching account; open the message link again after signing in if necessary.

## Plesk operation
Use current Node 24, pnpm, two Node processes and dedicated MySQL 8. Apply additive migration only in approved staging after backup: legacy sessions expire. Configure MFA_ENCRYPTION_KEY (32 random bytes hex) and securely back it up; rotate only via planned re-encryption migration. Configure mail, SECURITY_POLICY_VERSION, SECURITY_POLICY_NOTICE and SECURITY_POLICY_APPROVED only after approval of actual policy. Exact HTTPS WEB_ORIGIN required, keep API private; TRUST_PROXY_HOPS must reflect restricted proxy-only topology, otherwise omit (shared IP limiting may be restrictive).
Build with pnpm build; scheduled task: from apps/api run pnpm security:maintenance with explicit AUDIT_RETENTION_DAYS=approved integer 90–3650. Dry-run default shows counts; append --apply only after documented retention approval and backup. Removes expired sessions/challenges/invitations/rate buckets/pending MFA and old audit logs; consent records are not deleted by this job. No automatic scheduler enabled.
