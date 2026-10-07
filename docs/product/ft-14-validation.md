# FT-14 — Delete/Undo และ cleanup validation

วันที่ตรวจ: 7 ตุลาคม 2026 · Branch: `codex/ft-14-delete-undo-cleanup` · เริ่มจาก `main` ที่ `40a6a28`

พัฒนา [PAR-129 / FT-14](https://linear.app/parinyadagon/issue/PAR-129) ตาม [PRD](prd-thai.md), [Delete/Undo workflow](workflows/10-delete-undo/README.md) และ architecture ที่เกี่ยวข้อง ผลอัตโนมัติไม่แทน owner acceptance และยังไม่ปิด issue

## ผลลัพธ์และขอบเขต

- Backend เพิ่ม versioned Delete และ single-use Undo โดยใช้ ordered account locks และ fresh row read ภายใน READ COMMITTED Transaction รวม Transfer สองบัญชีเป็น mutation เดียว รองรับ Income, Expense, Transfer และ Adjustment ที่มีใน storage โดยไม่เพิ่ม create/edit ของ Transfer/Adjustment
- Soft-delete ตัดรายการออกจาก reads/derived balance ทันทีหลัง commit Undo คืน ID/reference เดิมและเพิ่ม version; ไม่ reset usage markers หรือ archive state ตรวจ bigint balance range และ rollback ทั้ง mutation เมื่อ write/commit ล้มเหลว
- Raw token เป็น random 32 bytes แบบ canonical base64url เก็บใน response/browser memory เท่านั้น PostgreSQL เก็บ SHA-256 hash Migration 8 เพิ่ม owner-scoped partial lookup index และ migrator เพิ่ม UPDATE lifecycle columns/DELETE transactions แบบ least privilege
- Worker อยู่ใน Go API ทำรอบแรกเมื่อเริ่มและทุกหนึ่งนาที ครั้งละไม่เกิน 500 rows มี timeout 5 วินาที ใช้ SKIP LOCKED และ recheck expiry ปิด worker ก่อน pool และ retry รอบถัดไปเมื่อ error Logs ไม่มี token/SQL detail
- Frontend เพิ่ม confirmation จาก saved representation บน list และหน้าแก้ Income/Expense พร้อม independent Undo notifications ใต้ authenticated layout ยังคงใช้ Container/Presentational Pattern และ Sonner ตาม UI foundation
- หลัง success invalidate list/new/accounts/Dashboard และ dynamic edit pages ไม่ส่ง mutation ซ้ำเพราะ refresh ล้มเหลว Notification อยู่เหนือ mobile dock ปุ่ม 44px และ deadline ไม่ยืดเมื่อ hover/focus

## Failure/retry และ capability lifetime

Delete ที่ response หายต้องอ่านล่าสุดก่อนส่งใหม่ หากรายการถูกลบแล้วและ browser ไม่ได้รับ raw token จะกู้ capability จาก read ไม่ได้ UI อธิบายข้อจำกัดนี้ ไม่ auto-replay Delete Undo ที่ response หายอ่าน detail/version ก่อนส่งใหม่ ถ้ารายการกลับมาแล้วให้แสดงผลสำเร็จที่ตรวจพบ

Token อยู่เฉพาะ memory และล้างเมื่อ Undo สำเร็จ/session reset/unmount หรือ timer พบ deadline ผ่าน Handler ตรวจ deadline ซ้ำ กรณี response หายคง ID/version เพื่ออ่านผลโดยไม่คง token หลังหมดเวลา Logout/session reset abort คำขอและไม่รับ late response

`410 UNDO_EXPIRED` ไม่เปิดเผยว่า token เป็นของใคร เคยใช้แล้วหรือถูก cleanup หรือไม่ Malformed token ตอบ 422 และ Delete missing/foreign/deleted ตอบ 404; stale version ตอบ 409 พร้อม latest representation

## ผลการตรวจ

| การตรวจ | ผลและหลักฐาน |
|---|---|
| Backend formatting/vet/unit/PostgreSQL/API+migrator builds และ generated contract drift | ผ่านทั้งรอบแรกและรอบสุดท้ายของ `check --database`; migrations เป็น no-op ที่ version 8 ในรอบสุดท้าย |
| Focused PostgreSQL lifecycle/cleanup/migration grants | ผ่านบน PostgreSQL จริง ครอบคลุมทั้งสี่ประเภท, owner isolation, single use, parallel Undo, before/after purge, fresh expiry หลังรอ lock, moved-account conflict, SKIP LOCKED, batch 500+1, parallel workers, write/deferred commit failure และ bigint range rollback |
| Frontend API/provider tests | ผ่าน 10/10 หลังเพิ่ม JSDOM Pointer Capture stub; focused provider+revalidation รอบล่าสุดผ่าน 9/9 |
| Frontend full suite | รอบแรก 466 ผ่าน/1 ไม่ผ่าน ใน 76 files: source เปลี่ยนระหว่างรัน; focused rerun ผ่านแล้ว รอบซ้ำผ่าน 467/467 ใน 76 files |
| TypeScript/ESLint | ผ่านรอบล่าสุดรวม deadline handler และ bundled Sonner CSS; temporary harness type mismatch แก้แล้วก่อนรันซ้ำ |
| HTTPS Preview build และ smoke | ผ่าน production TypeScript/standalone build, TLS/web/assets/liveness/readiness/routing/error envelope บน Go API/PostgreSQL จริง |
| Browser FT-14 matrix | ผ่าน Chromium บน production HTTPS Preview: light/dark 320/390/768/1440px, keyboard Undo, balance/version, client navigation, conflict/read/reconfirm, lost Delete response หลัง commit, foreign token, expiry และ actual worker physical purge; รอบสุดท้ายผ่านเพิ่มหน้าแก้พร้อม unsaved draft/Cancel preservation รวมกับ Backend refactor regression 2/2 tests (1.6 นาที) |
| Full checks รอบสุดท้าย | `bash infra/app.sh check --database` ผ่าน exit 0: production Bash syntax, Go formatting/vet/unit/PostgreSQL/API+migrator builds, Platform/Auth/Ledger contract drift, Vitest 467/467 ใน 76 files, ESLint และ Next.js production TypeScript/standalone build; log อยู่ใน ignored `infra/.state/ft14-check-final.log` |

รอบก่อนผลสุดท้ายมี failures ที่แก้แล้ว: fixture expected schema 7 ต้องเปลี่ยนเป็น 8, JSDOM Pointer Capture stub, source เปลี่ยนระหว่าง test run และ temporary harness imports/types ถูก lint/TypeScript ตรวจพบ หลังแก้และลบ harness รัน full checks ซ้ำผ่านทั้งหมด

CI smoke เพิ่ม FT-14 opt-in และ explicit Compose project สำหรับ disposable CI project แล้ว `bash -n infra/ci-smoke.sh` ผ่าน แต่ยังไม่ได้ execute Linux/CI integration ในรอบนี้

คำสั่งตรวจ Backend/Frontend รวมใช้ `bash infra/app.sh check --database` และ generated output ใช้ `bash infra/app.sh generate-contracts` จาก repository root ผ่าน Git Bash บน Windows PostgreSQL tests ใช้ local runtime/migrator configuration และ isolated schemas โดยไม่แสดง credentials

Browser command หลัง `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` จาก `apps/frontend`:

```bash
SIGNUP_E2E_MODE=enabled \
FT12_E2E_DATABASE_FIXTURES=1 FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT13_E2E_DATABASE_FIXTURES=1 FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT14_E2E_DATABASE_FIXTURES=1 FT14_E2E_COMPOSE_PROJECT=finance-tracker-backend \
corepack pnpm test:e2e --workers=1 --output=test-results/ft14
```

Browser รอบแรก 23 ผ่าน/1 timeout/1 skip/3 ยังไม่ได้รัน โดย FT-13 concurrent test หยุดก่อน FT-14; focused FT-13 และ FT-12 full-stack rerun ผ่านจาก sessions เดิม Temporary harness ใช้ ignored `test-results` และไม่เป็น production code; หลังตรวจลบ harness และ session snapshots แล้ว เก็บภาพ matrix ใน `apps/frontend/test-results/ft14-final` พบและแก้ลำดับ FT-14 ให้รันก่อน FT-12 Logout และใช้ bundled Sonner CSS asset เพราะ CSP บล็อก injected styles โดยไม่ผ่อน CSP

FT-14 reuse authenticated sessions จาก Auth/FT-12/FT-13 suite เพิ่มรายการผ่าน API จริงและเก็บ manifest ID/owner/note marker เพื่อ cleanup เฉพาะ fixtures ที่สร้าง ไม่ reset database Fixtures ต้อง explicit opt-in และตรวจ Compose/database identity ก่อน SQL Browser ตรวจ light/dark ที่ 320/390/768/1440px, keyboard Undo, balance/version, client navigation, stale confirmation, lost Delete response หลัง server commit, foreign token, expiry และ observe worker physical purge จริง ไม่มี SQL manipulation เพื่อเร่ง expiry

ก่อนเริ่ม Finance Tracker containers เป็น stopped และ PostgreSQL ของโปรเจกต์อื่นทำงานอยู่ การตรวจเริ่ม Dev/Preview โดยไม่ลบ volumes Migration 8 เปลี่ยน draft index จาก unique เป็น non-unique ระหว่างพัฒนา และปรับเฉพาะ index ที่เคย apply แล้วใน local Dev ให้ตรง SQL สุดท้าย ไม่เปลี่ยนข้อมูลผู้ใช้ หลังตรวจคืน Preview/Dev database/Caddy เป็น stopped ด้วย lifecycle commands และปล่อย PostgreSQL ของโปรเจกต์อื่นทำงานต่อ

ภาพ light/dark ทั้ง 8 combinations อ่าน PNG แบบ manual บน Windows และ mobile geometry ผ่าน; ภาพ 768px จับระหว่าง Sonner enter animation จึงไม่ใช้ภาพนั้นยืนยันตำแหน่งสุดท้ายของ toast ส่วน keyboard Undo ผ่านทุก viewport; raw browser artifacts อยู่ใน ignored test-results ไม่แนบ token หรือ session cookies ในเอกสาร

## เกณฑ์ตรวจรับโดยเจ้าของ

- [ ] ตรวจ dialog แสดง saved representation และปุ่ม Cancel/Confirm ชัดเจน โดยเฉพาะหน้าแก้ที่มี unsaved draft
- [ ] ลบ Income/Expense แล้ว list/balance ถูกต้อง; Undo ภายใน 10 วินาทีคืนรายการเดิม
- [ ] ทดลองหลาย notifications และเปลี่ยนหน้าภายใน app แล้ว Undo ยังใช้ได้
- [ ] ทดลอง deadline, version conflict และ response หาย; ข้อความ recovery เข้าใจได้และไม่ส่ง mutation ซ้ำโดยไม่ยืนยัน
- [ ] ทดลอง keyboard, light/dark และ mobile dock บนอุปกรณ์จริง
- [ ] ตรวจผลรวมและยืนยันปิด FT-14 ใน Linear

ยังไม่ได้ตรวจ Linux/race/GitHub Actions, Safari/อุปกรณ์จริง, owner acceptance หรือ production deployment ของรอบนี้ Budget/Reports และ account/category lifecycle APIs ที่ยังไม่มี implementation อยู่นอกขอบเขต

## แหล่งอ้างอิง

- [Backend README](../../apps/backend/README.md), [Frontend README](../../apps/frontend/README.md), [Local Development](../../infra/README.md)
- [Backend Architecture](../architecture/backend-architecture.md), [Frontend Architecture](../architecture/frontend-architecture.md), [Database Design](../database/database-design.md)
- [Migration 8](../../apps/backend/migrations/00008_transaction_undo_lookup.sql), [Lifecycle service](../../apps/backend/internal/ledger/application/transaction_lifecycle.go), [Worker](../../apps/backend/internal/ledger/adapter/worker/transaction_cleanup.go)
