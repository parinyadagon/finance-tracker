# FT-13B — Edit Income/Expense UI และ conflict recovery

## ขอบเขตและหลักฐาน

[PAR-193](https://linear.app/parinyadagon/issue/PAR-193) implement บน `codex/par-193-ft-13b-edit-transactions` ซึ่งต่อจาก Backend/contracts ของ [FT-13A](ft-13a-validation.md) ที่ commit `9aae656` ใช้ [PRD](prd-thai.md), [Edit Transaction workflow](workflows/09-edit-transaction/README.md), [Frontend Architecture](../architecture/frontend-architecture.md) และ [Local Development](../../infra/README.md) เป็นแหล่งอ้างอิง

มีหน้า `/transactions/[id]/edit` สำหรับ Income/Expense และทางเข้าจาก Transaction list แล้ว Server Page อ่าน detail/references ผ่าน transactions feature; Client Container ดูแล React Hook Form, validation, mutation, read/retry และ conflict; View รับ props เพื่อแสดงผล ใช้ generated `TransactionDetailResponse` / `UpdateTransactionRequest` ของ A และ controls/money/date adapters เดิม

Transfer/Adjustment edit, Delete/Undo, Budget และ Reports ยังไม่อยู่ใน implementation รอบนี้ ไม่เปลี่ยน lifetime ของ Income/Expense intents ใต้ authenticated layout ไม่มี production deployment หรือการปิด parent FT-13 จากผลนี้

## TDG

เริ่มจาก working tree เดิมที่มี `TDG.md` untracked และรักษาไฟล์นั้นไว้นอก commits Baseline `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out` ผ่าน โดยรวม **62.4%**; PostgreSQL tests ใน baseline ถูกข้ามเพราะไม่ได้ตั้ง database environment ผลนี้ไม่ใช่ Frontend coverage ไม่มีการเพิ่ม coverage provider หรือกล่าวอ้าง coverage ของ UI

อ่าน TDG skill และตรวจ phase helper แล้ว checksum ไม่ตรงกับค่าที่ skill กำหนด จึงไม่ execute helper ใช้ tests และ commit history เป็นหลักฐาน Red → Green จริงแทน

| วงรอบ | Red ที่พบจริง | Green |
|---|---|---|
| Edit adapters / conflict | `f04651c`: ยังไม่มี GET/PATCH adapters และ safe transaction conflict | `8a157e6`: exact money, ไม่มี creation key, safe latest snapshot ผ่าน |
| Form schema | `ae0a543`: ยังไม่มี edit schema | `89eebd0`: fields/type, archived เดิม, note และ Bangkok date ผ่าน |
| Save / return query | `1a9ed57`: ยังไม่มี Container/View | `63d3a23`: versioned save, invalidation และ client navigation ผ่าน |
| Conflict draft / confirmation | `adce8cf`: ไม่แสดงข้อมูลล่าสุดและ confirmation | `fe33472`: draft คงอยู่ ยกเลิก/ยืนยันแทนค่าฟอร์มผ่าน |
| Lost response | `11295f4`: ยังไม่บังคับอ่านก่อน retry | `9aefcbc`: read failure/read latest/กลับรายการโดยไม่ PATCH ซ้ำผ่าน |
| Server route / list entry | `e4c404e`: route import ไม่มี และ list ไม่มี edit links | `1ae5d23`: initial reads, safe return URL, link เฉพาะ Income/Expense ผ่าน |
| Confirmed save / view failure | `cfcffab`: loading state ยังแสดงว่ากำลังบันทึกหลัง mutation สำเร็จ | แก้ loading และแยก retry invalidation/navigation จาก mutation พร้อม regression |

เพิ่ม cases ที่ implementation รองรับแล้วเป็น Green regression โดยไม่สร้าง Red เทียม เช่น invalid references, initial read recovery, changed type, session reset และ late responses

## พฤติกรรมที่ตรวจ

| พฤติกรรม | หลักฐานและผล |
|---|---|
| Initial data / archived เดิม | Schema และ component tests ตรวจ exact amount, note, version, original archived labels; archived ใหม่และ reference ที่ไม่อยู่ใน options ถูกปฏิเสธ |
| Fields / Income ↔ Expense | Schema ตรวจจำนวน วันเวลา tracking/future หมวดตรงประเภท note NFC/NUL/500 ตัวอักษร; component เปลี่ยนเป็น Expense แล้วส่งเฉพาะ source account และ clear note ได้ |
| Version / wire contract | Adapters ตรวจ UUID/detail shape, response ID และ version +1; conflict parser เก็บเฉพาะ generated fields ที่ปลอดภัย ไม่เก็บข้อความภายในหรือ foreign detail |
| Validation / conflict | Draft คงอยู่, local invalid amount รับ focus, API field messages เป็นข้อความปลอดภัย; 409 แสดง latest fields และบล็อกการส่งใหม่จนผู้ใช้ยืนยันแทนค่าฟอร์ม |
| Response หาย / retry | Network/protocol/5xx และ incomplete conflict บังคับอ่านก่อนส่งใหม่; ถ้า read ล้มเหลวยังบล็อก; version เดิมเก็บ draft และ retry โดยผู้ใช้; version ใหม่แสดงให้เปรียบเทียบ |
| Commit สำเร็จแต่ response หาย | ถ้า latest ตรงกับ command และ draft ปัจจุบัน ผู้ใช้เลือกกลับรายการโดยไม่ PATCH ซ้ำ; ถ้ามี draft ใหม่ ไม่เสนอการกลับที่จะทิ้ง draft นั้น |
| Save สำเร็จแต่ invalidation ล้มเหลว | ล็อกฟอร์มและให้ retry เฉพาะ invalidation/navigation ไม่ทำ mutation อีกครั้ง |
| Read / session recovery | Initial/reload failure มี safe retry; session reset ล้าง fields/data และ abort requests พร้อม generation check ไม่ให้ late read/mutation คืนข้อมูลเก่า |
| Navigation / refresh | กลับ `/transactions` พร้อม committed query เดิมผ่าน `router.replace`; Server Function invalidate `/transactions`, `/transactions/new`, `/settings/accounts`, `/` ก่อน `router.refresh`; ไม่มี full-document navigation ที่จะล้าง creation intents |

Tests อยู่ใน [edit schema](../../apps/frontend/features/transactions/edit/edit-schema.test.ts), [edit Container](../../apps/frontend/features/transactions/edit/transaction-edit-content.test.tsx), [edit adapters](../../apps/frontend/features/transactions/api/edit-api.test.ts), [invalidation](../../apps/frontend/features/transactions/api/revalidate.test.ts), [Server Page](../../apps/frontend/app/transaction-edit-route.test.tsx) และ [list View](../../apps/frontend/features/transactions/list/transaction-list-view.test.tsx)

## ผล checks — 5 ตุลาคม 2026

| Check | ผลจริง |
|---|---|
| Focused schema/component/route tests | ผ่าน 34 tests ในรอบแรก; หลังเพิ่ม regressions ตรวจ edit schema/component/adapters/invalidation **39/39 tests ใน 4 files** ผ่าน รวมสาม cases ใหม่ที่เพิ่มระหว่าง full suite |
| Frontend Vitest ทั้งหมด `corepack pnpm test --maxWorkers=1` | ผ่าน **441/441 tests ใน 72 files** ใช้ 631.04 วินาที; ตรวจ focused files ที่เพิ่มสาม cases ระหว่าง suite อีกครั้งแยกต่างหาก |
| `corepack pnpm exec tsc --noEmit` | ผ่าน |
| `corepack pnpm lint` | ผ่าน ไม่มี errors/warnings หลังปรับ clock/state และ cleanup |
| `corepack pnpm build` | ผ่าน production build/TypeScript และ standalone output มี dynamic edit route |
| `bash infra/app.sh preview` | ผ่าน Docker production build/standalone, migration/grants, API/Web/PostgreSQL startup และ readiness |
| `bash infra/app.sh smoke --mode preview` | ผ่าน verified TLS, Web/Next.js asset, liveness/readiness และ routing/error envelope |
| Scoped Playwright บน HTTPS Preview | Auth scenario ผ่าน (1.8 นาที); edit รอบแรกหยุดเพราะ expected query ไม่ได้ sort, retry แรกหยุดเพราะ Node request resolver ไม่รู้จัก `.localhost` แก้ fixture ด้วย canonical query และ request-target helper เดิมแล้ว scoped retry **1 scenario ผ่านใน 9.5 วินาที**; เพิ่ม Calendar/Escape/focus และ bottom dock clearance แล้วรอบสุดท้าย **1 scenario ผ่านใน 12.1 วินาที** |

[Browser fixture](../../apps/frontend/test/e2e/transaction-edit-fixture.ts) ใช้ identity จาก Auth scenario เดิม ไม่สร้างผู้ใช้เพิ่มต่อ viewport ตรวจ Chromium, Light/Dark ที่ **320×568, 390×844, 768×1024 และ 1440×900**, overflow, touch target ของ amount, focus outline, Calendar popup bounds/Escape/focus return และ save button ไม่ทับ bottom dock รวม keyboard validation, success/list/version, conflict draft/confirmation และ real commit ที่ตัด responseก่อนอ่านล่าสุด Browser screenshots/traces อยู่ใน `apps/frontend/test-results/ft13b-preview/`, `ft13b-retry/` และ `ft13b-final/` ซึ่ง Git ignore เปิดดู Mobile Light และ Desktop Dark แบบ manual เพิ่มเติมแล้ว

คำสั่งเริ่ม browser tests จาก `apps/frontend`: `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1 --grep 'completes registration|FT-13 edit' --output=test-results/ft13b-preview` หลังแก้ fixture ใช้ temporary harness กับ storage state ของ fixture session เดิมเพื่อไม่เพิ่ม Sign Up/Login attempts; นำ harness และ temporary session file ออกหลังตรวจ Fixture ถาวรถูกเรียกจาก Auth suite ใน `sign-up.spec.ts`

## ข้อจำกัดและงานตรวจรับต่อ

ยังไม่ได้รัน default full `check --database` ของ B, full enabled/disabled browser suites, two-context/two-owner edit matrix, Linux/race/GitHub Actions, Safari/อุปกรณ์จริง หรือเจ้าของตรวจรับรวม การอ่าน backend/current session ผ่าน A และ protected layouts เดิมไม่ได้แทน full-stack acceptance ของ [FT-13C / PAR-194](https://linear.app/parinyadagon/issue/PAR-194) ให้ตรวจยอดก่อน–หลังและข้ามชั้นตาม checklist ของ C ก่อนปิด C/parent
