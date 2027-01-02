# XYCHAT.APP Phase 1.3 — Enterprise Tenant & User Lifecycle

สถานะ: implementation สำหรับ Draft Pull Request แบบ stacked บน Phase 1.2; ไม่ใช่การรับรอง production readiness

## Baseline
- Repository: iamnatakit/xychat.com (แบรนด์ XYCHAT.APP)
- main: `98ffdd6536cfcfe0246e1fded3530bb69fea3a37`
- Phase 1.2 head: `ae19138c4adfc90cbca390c416ea49f1947f8f7b`; Draft PR #3; CI #17/#18 ผ่าน ณ เวลาตรวจ
- ตรวจ GitHub tree ของ Phase 1.2: 53 blobs; เทียบ git blob hashes ของข้อความทั้ง 52 ไฟล์กับ local snapshot ตรงทั้งหมด; โลโก้ไบนารีคงเดิมจาก GitHub tree ไม่ได้แก้ไขใน phase นี้

## Implementation
1. Tenant ACTIVE/PAUSED, rename, resume; revoke sessions and invitations when paused.
2. Membership ACTIVE/SUSPENDED/REMOVED, owner-controlled role, offboarding, leave, readmission, seat enforcement, scoped history and pagination.
3. Ownership transfer with fresh credentials, target verified MFA-enabled admin, transaction and owner invariant.
4. Invite-only onboarding for new/existing users; no extra trial workspace; account without a workspace can rejoin via authorized invitation.
5. Profile display name, password change and account-wide session rotation.
6. MFA recovery code regeneration, staged device replacement (session-bound encrypted key, 10-minute expiry, no existing-factor bypass).
7. Tenant-state checks in authentication/guard, admission under tenant lock, audit events, throttling and maintenance.
8. Next.js dashboard and security screens, API documentation, additive Prisma MySQL migration, automated unit and MySQL integration tests, CI for stacked branch.

## Validation and evidence
- `pnpm --filter @xychat/api exec prisma validate`, `pnpm db:generate`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm audit --audit-level high` are local verification commands.
- CI uses an isolated MySQL 8 service, frozen dependency installation, Prisma validation and migration deployment, typecheck, unit tests, both integration suites, build, maintenance command, dependency audit. Actual CI status must be checked on the PR commit, not inferred from previous runs.
- Integration scenarios include cross-tenant IDs/role denial, invitation replay, seat cap and reinstatement, removed member readmission, revoked sessions, owner pause/resume, concurrent owner transfer, account password changes and MFA recovery/device replacement, audit tenant scope. Not a penetration test or browser UAT.

## Decisions and outstanding release gates
- ใช้การนับเฉพาะ ACTIVE seats (พักสมาชิกแล้วคืน seat), OWNER เท่านั้นเปลี่ยนสิทธิ์และจัดการสมาชิก, โอนเจ้าของไปยัง ADMIN ที่เปิด MFA แล้วเท่านั้น เป็น policy ที่เสนอใน phase นี้ รอผู้ดูแลอนุมัติ
- ไม่ hard-delete tenant/user; ไม่รองรับ lost-all-factors MFA reset อัตโนมัติ; ไม่แก้ไข payment activation/paid billing หรือขยาย entitlement ไปยังโมดูล roadmap
- ข้อมูล joinedAt ของสมาชิกเดิมเป็นค่า ณ migration ไม่ใช่ historical join date
- Source tests ไม่ใช้ข้อมูลลูกค้าจริง; mail mock ใน CI ไม่ยืนยันการส่ง email จริง; ยังไม่มี live SMTP/provider UAT, privacy/legal approval, browser/mobile UAT, Plesk staging upgrade/backup restore test หรือ independent security assessment
- Phase 1.2 ยังไม่ merge จึงใช้ stacked PR เป้าหมาย feature/phase-1.2-security-hardening เพื่อตรวจเฉพาะ diff ของ Phase 1.3; retarget to main หลัง Phase 1.2 ได้รับการอนุมัติ
- ห้าม merge, deploy, เปลี่ยน DNS หรือใช้ production DB โดยอัตโนมัติ

API: [API_PHASE1_3.md](API_PHASE1_3.md).
