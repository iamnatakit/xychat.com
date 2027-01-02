# XYCHAT.APP Phase 1.2 — Enterprise Security Hardening
วันที่ 2 มกราคม 2570 | Review candidate — ห้าม Merge/Deploy จนกว่าจะได้รับอนุมัติ
Base: 98ffdd6536cfcfe0246e1fded3530bb69fea3a37 | feature/phase-1.2-security-hardening

## As-is inventory
[PHASE1_2_SOURCE_INVENTORY.md](PHASE1_2_SOURCE_INVENTORY.md) ระบุ 44 blobs โดย verify content/blob hash ของ 43 text files; logo PNG 1 รายการตรวจ metadata และไม่แก้ไข. Baseline CI verify #53018343522 ผ่าน. ใช้ original tree ใน GitHub เพื่อรักษาไฟล์ภาพที่ไม่ได้ดาวน์โหลด. ไม่ใช่การทดสอบ live hosting.

## Implementation
| Package | Code evidence / changes |
|---|---|
| Email verification | AccountChallenge, security/email/request + confirm; same logged-in email, hashed single-use token 30 นาที |
| MFA | TOTP, AES-256-GCM, replay prevention, required for Owner/Admin on workspace; 8 hashed recovery codes, password-confirmed enrollment, pending enrollment expires in 10 min |
| Password reset | Generic response; verified accounts; token 20 นาที, atomic consumption, revoke all sessions, preserve MFA and audit |
| Invitation | Owner invite only, email binding, 48h expiry, accept/revoke, recheck inviter role and quota, block legacy direct team add |
| Privacy controls | versioned notice acknowledgement, separate optional marketing consent with withdrawal; draft policy not legal approval |
| Session | 8h absolute, 30min idle, rotation preserves absolute expiry, individual/other revocation, migration expires old sessions |
| Rate limits | MySQL atomic fixed-window counters across API instances; selected account/tenant scopes plus existing throttler |
| Tenant isolation | session identity only, membership and tenant rows locked for admission; fail-closed permission and owner/admin MFA gate |
| Audit retention | explicit CLI dry run, approved days and apply flag; no schedule enabled |
| Entitlements | trial expiry and paidThrough checked; team admission cap and permission enforcement; read-only dashboard remains accessible |
| Frontend | /security settings, mail token forms, MFA setup/recovery, consent, sessions, invitation acceptance; dashboard redirects to required setup, invitations UI, login MFA |
| CI | existing MySQL migration, validation, typecheck, unit, integration, build and audit plus maintenance dry run |
Prisma 6 original models + 6 new models = 12 models; additive generated migration + explicit legacy-session expiry; no new dependency or lockfile changes.

## Decisions / limitations
- Proposed team limits starter/growth/business/enterprise = 3/10/30/100. Not yet a commercial policy; confirm before launch. Billing provider, payment, renewal and quota enforcement for future AI/CRM modules remain out of scope; current enforcement covers membership admissions.
- Role OWNER/ADMIN must enroll MFA before workspace access; other roles may opt in. No MFA device reset/disable or recovery-code regeneration workflow; controlled support procedure, key management and MFA UX/browser UAT remain gates.
- Mail integration uses generic HTTPS adapter; no live service configured; test-only mock. No queued mail retry or delivery metrics. Password reset generic response does not guarantee timing resistance against sophisticated enumeration; production needs delivery monitoring and review.
- Privacy text is a draft placeholder, not a legal assessment. Require operator-approved versioned text and real policy, record retention, rights workflow, legal/PDPA review before enabling public service.
- Audit logs are application append-only, not WORM; cleanup dry run by default, actual deletion requires explicit approvals and backup. No production deletion or deploy performed.
- Persistent fixed-window limits do not replace WAF, reverse proxy sizing or abuse monitoring; configure IP trust only with verified topology. No penetration test, accessibility audit, full UI runtime/browser UAT or Plesk account verification.
- GitHub baseline CI is separate from phase 1.2 CI. Local dependencies, Prisma generation/schema and TypeScript checked; unit 8 tests; local build checked; dependency audit exit 0 with 7 moderate advisories, no high/critical. Local workspace has no MySQL service, so DB migration/integration result requires remote CI. Do not represent green tests as production approval.
- No actual payments, messages, DNS changes, merge or deployment.

## Acceptance gates
1. Review CI on exact feature SHA; inspect the verify job steps (MySQL 8 integration and migration), resolve failures.
2. Independently review identity and race-condition controls, test negative paths, real provider and proxy.
3. Approve policy text, plan entitlements, retention, recovery procedures, backup/restore; private staging and UAT.
4. Request explicit merge and deployment approval separately.
