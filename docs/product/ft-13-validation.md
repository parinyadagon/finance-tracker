# FT-13 — Full-stack validation และตรวจรับเจ้าของ

งาน: [PAR-194 / FT-13C](https://linear.app/parinyadagon/issue/PAR-194) · Parent: [PAR-128](https://linear.app/parinyadagon/issue/PAR-128) · วันที่: 5 ตุลาคม 2026

Branch `codex/par-194-ft-13c-validation` ต่อจาก A/B ที่ `4a1c10f` รวม Backend/contracts ของ [FT-13A](ft-13a-validation.md) และ UI/recovery ของ [FT-13B](ft-13b-validation.md) ผล full-stack C รอบแรกใช้ runtime `4a1c10f` กับ tests/เอกสาร `c99da76`; หลัง review เพิ่ม warning ยอดติดลบใน Edit ตามส่วนท้ายรายงาน ไม่มีการเพิ่ม API, schema, dependency หรือ production deployment ใช้ [PRD](prd-thai.md), [Edit Transaction workflow](workflows/09-edit-transaction/README.md) และ [Local Development](../../infra/README.md) เป็นกฎหลัก

## Fixture และหลักฐาน TDG

[Browser fixture](../../apps/frontend/test/e2e/transaction-edit-validation-fixture.ts) ใช้สองผู้ใช้จาก Auth suite เดิมกับสาม browser contexts โดยไม่สมัครเพิ่มต่อ scenario สร้างบัญชีใหม่ห้าบัญชีผ่าน API และหมวดใหม่ห้าหมวดผ่าน [SQL helper](../../apps/frontend/test/e2e/transaction-edit-database-fixture.ts) เพื่อ archive เฉพาะ references ใหม่ Income/Expense และ edit ใช้ API จริง

SQL ต้องเปิด `FT13_E2E_DATABASE_FIXTURES=1` และระบุ `FT13_E2E_COMPOSE_PROJECT` ชัดเจน ยอมรับเฉพาะ exact local HTTPS Preview กับ project `finance-tracker-backend` หรือ `finance-tracker-ci-<run-id>-<attempt>` ตรวจ container labels/service, database `finance_preview`, schema version 7, username ของ Auth fixture และ account ownership ก่อนเขียน ไม่ fallback จาก `COMPOSE_PROJECT_NAME` ของ environment

Cleanup ใน `finally` ลบเฉพาะ children/accounts/categories ของ IDs ชุดใหม่ รวมรายการที่ commit แต่ response หาย แล้วเปรียบเทียบ ledger snapshot ของผู้ใช้สองคนกับก่อนสร้าง fixture ไม่ลบ Auth users, sessions หรือ rate-limit counters รายงานแนบ browser evidence เฉพาะ ID/version/amount/balance ไม่แนบ credentials

อ่าน `TDG.md` เดิมและรักษาไว้นอก commits Baseline Go coverage ผ่าน **62.4%** โดยข้าม PostgreSQL tests เพราะ baseline ไม่ได้ตั้ง database environment; ไม่มี Frontend coverage provider TDG phase helper มี checksum ไม่ตรง จึงไม่ execute ใช้ Red จริง `d7c6daf` (ยังไม่มี fixture database helper) → Green `b3c4cb4` เป็นหลักฐาน เพิ่ม negative guard และ full-stack regressions ของ A/B ที่มี implementation แล้วโดยไม่สร้าง Red เทียม

## Matrix และยอดที่คำนวณด้วยมือ

ค่าตารางเป็น minor units (100 = ฿1.00) บัญชี A เริ่ม 100000, B เริ่ม 50000, archived A เริ่ม 30000 และ foreign A เริ่ม 70000

| ขั้นตอน | Version | A | B | archived A | foreign A |
|---|---|---|---|---|---|
| สร้าง Income A 1000 และ archived Income 100; foreign Expense 100 | main 1 | 101000 | 50000 | 30100 | 69900 |
| main เป็น Expense B 300; เปลี่ยนหมวด/หมายเหตุ/เดือน | main 2 | 100000 | 49700 | 30100 | 69900 |
| main เป็น Income B 1250 | main 3 | 100000 | 51250 | 30100 | 69900 |
| สอง contexts ส่ง Income B 1500 กับ 1700 จาก version 3 | main 4 | 100000 | 51500 หรือ 51700 ตามผู้ชนะ | 30100 | 69900 |
| แก้ archived Income เป็น 200 แล้วย้ายเข้า B โดยคงหมวด archived เดิม | archived 2 → 3 | 100000 | 51700 หรือ 51900 | 30000 | 69900 |
| main เป็น Income B 2525; response หาย อ่านครั้งแรก 503 แล้วอ่านใหม่ | main 5 | 100000 | 52725 | 30000 | 69900 |
| Cleanup | — | ledger snapshot เท่ากับก่อน fixture ทั้งสองคน | — | — | — |

ตรวจ ID เดิม/version เพิ่มครั้งเดียว, Bangkok month filter/list, latest conflict representation, losing draft/confirmation, foreign GET/PATCH ทั้งสองทิศ, invalid amount/date/category, archived เดิมคงได้/ใหม่เลือกไม่ได้, network recovery และ list/recent/Accounts/Dashboard ที่มี implementation แล้ว หลักฐาน locking/account-set change/rollback/commit failure ใช้ PostgreSQL integration tests ของ A ตาม [รายงาน A](ft-13a-validation.md#หลักฐานรายพฤติกรรม) ไม่อ้างว่า browser ทดสอบ transaction commit failure ภายใน PostgreSQL

Responsive/keyboard ใช้ [edit presentation fixture](../../apps/frontend/test/e2e/transaction-edit-fixture.ts) บน Chromium Light/Dark ที่ 320×568, 390×844, 768×1024 และ 1440×900: amount touch target, focus outline, Calendar bounds/Escape/focus return และ save ไม่ทับ bottom dock การตรวจนี้ไม่แทน Safari หรืออุปกรณ์จริง

## ผล checks

| Check | ผลจริง |
|---|---|
| Fixture guard tests | ผ่าน 7/7: opt-in/origin/project, ownership และ cleanup ที่จำกัด IDs/owners |
| TypeScript / lint | ผ่าน `corepack pnpm exec tsc --noEmit` และ `corepack pnpm lint` |
| `bash infra/app.sh check --database` รอบแรก | ไม่ผ่าน: Backend/PostgreSQL และ contract drift ผ่าน; Frontend ผ่าน 417 tests แต่ boundary suite hook timeout และข้าม 28 tests จึงยังไม่ได้รัน lint/build ในคำสั่งนี้ |
| `check --database` รอบสุดท้าย | ผ่าน: Go formatting/vet/unit/PostgreSQL integration/API+migrator builds, contract drift, Frontend **451/451 tests ใน 73 files** (179.26 วินาที), ESLint และ Next.js TypeScript/production standalone build |
| Preview / HTTPS smoke | ผ่าน `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview`: Docker production build/standalone, migration/grants, healthy API/Web/PostgreSQL และ verified TLS/Web asset/health/readiness/routing/error envelope |
| Enabled browser suite พร้อม FT-12/FT-13 SQL opt-ins รอบแรก | ผ่าน 23 scenarios ใน 4.5 นาที; C ไม่ผ่านจาก locator `role=alert` จับ route announcer ด้วย, FT-12 matrix ไม่ได้รันเพราะ serial suite หยุด, disabled-Sign Up ข้าม 1 scenario ตาม mode |
| Scoped C/FT-12 retry กับ Auth sessions เดิม | รอบแรกหยุดที่ test กรอกก่อน RHF hydration ทำให้ amount ต่อกับค่าเดิม; เพิ่ม read-only popup readiness ก่อน fill แล้วรอบสุดท้าย **ผ่าน 1 composite scenario ใน 56.0 วินาที** ครบ C matrix และ FT-12 matrix ที่ถูกข้าม ไม่เพิ่ม Sign Up/Login attempts |

Logs/screenshots/traces อยู่ใต้ `apps/frontend/test-results/` ซึ่ง Git ignore บันทึกผลรอบที่ไม่ผ่านและผลตรวจซ้ำแยกกัน

Environment: Windows/Git Bash, Docker local Preview, Go API และ PostgreSQL จริง, Next.js 16.3.4, Playwright 1.63.0 และ Chromium ทั้งสองธีม แก้เฉพาะ fixture selector/readiness จากรอบที่ไม่ผ่าน ไม่พบ production defect จาก scenarios ที่ตรวจใน C ชุด enabled ทั้งหมดไม่ได้รันใหม่รอบเดียวหลังแก้ fixtures; ใช้ผล 23 scenarios เดิมประกอบกับ scoped retry ที่ตรวจ C/FT-12 ครบ ส่วน disabled-Sign Up ไม่ได้เลือกในรอบนี้

Logs: `ft13c-baseline.log`, `ft13c-check.log` (รอบแรก), `ft13c-check-final.log`, `ft13c-lint.log`, `ft13c-preview.log`, `ft13c-smoke.log`, `ft13c-browser.log`, `ft13c-retry.log` และ `ft13c-final.log` Screenshots อยู่ใน `ft13c-browser/` และ failure traces อยู่ใน `ft13c-browser/`, `ft13c-retry/` Scoped retry ใช้ temporary harness กับ storage state จาก fixture trace แล้วลบ harness/session file หลังตรวจ ตรวจภาพ Mobile Light 320×568 และ Desktop Dark 1440×900 ด้วยตาเพิ่มเติม: labels/fields/focus อ่านได้และ save พ้น mobile dock

คำสั่ง browser จาก `apps/frontend` สำหรับ Preview ที่เปิด public Sign Up:

```bash
SIGNUP_E2E_MODE=enabled \
FT12_E2E_DATABASE_FIXTURES=1 FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT13_E2E_DATABASE_FIXTURES=1 FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend \
corepack pnpm test:e2e --workers=1 --output=test-results/ft13c-browser
```

## ข้อจำกัดและ checklist เจ้าของ

ยังไม่ได้ตรวจ Linux/race/GitHub Actions, Safari/อุปกรณ์จริง, production deployment หรือ owner acceptance ไม่ปิด C/parent จาก automated checks และยังไม่ push/merge branch นี้ Scope รอบนี้มีเฉพาะ Income/Expense; Transfer ต่อ FT-16, Adjustment ต่อ FT-17, Delete/Undo ต่อ FT-14 และ Budget/Reports ตรวจเพิ่มเมื่อมี implementation

เมื่อ automated checks ผ่าน ให้เจ้าของใช้บัญชีของตนบน [HTTPS Preview Transaction list](https://preview.finance-tracker.localhost/transactions):

- [ ] เปิด “แก้ไข” ใต้ยอดรายการ Income/Expense เปลี่ยนจำนวน บัญชี หมวด วันเวลา/เดือน หมายเหตุและประเภท แล้วตรวจยอดก่อน–หลังกับรายการล่าสุด/Dashboard
- [ ] เปิดรายการเดียวกันสองหน้าต่าง แก้จาก version เดียวกัน ตรวจ conflict ว่า draft คงอยู่และต้องยืนยันก่อนใช้ข้อมูลล่าสุด
- [ ] ทดลอง Mobile/Desktop, keyboard/focus, reload และ error recovery ตาม flow ที่ใช้งานจริง
- [ ] ยืนยันผลรวม FT-13 และรายงาน defects ที่พบก่อนปิด PAR-194/PAR-128

## แก้ review — Warning ยอดติดลบใน Edit

แก้ P2 ที่หน้า Edit ไม่แสดง warning ตาม ACC-17/VAL-08: Container ใช้ยอดปัจจุบันของบัญชีที่เลือกใน `snapshot.accounts` ตรวจด้วย `BigInt` และส่งชื่อ/ยอดผ่าน props ให้ View แสดง Alert ใต้ช่องบัญชีพร้อม money formatter เดิม Warning ไม่บล็อก submit หรือเปลี่ยน validation/conflict/navigation ไม่คำนวณยอดคาดการณ์หลังแก้ หาก reference archived ไม่มีข้อมูลยอดใน snapshot จะไม่สมมติว่าเป็นศูนย์หรือเพิ่ม API

TDG: baseline Go coverage รอบนี้ผ่าน **62.4%**, PostgreSQL baseline ข้ามตาม environment และ Frontend ยังไม่มี coverage provider; helper checksum ไม่ตรงจึงไม่ execute Red `bef6795` ล้มเพราะไม่มี warning → Green `5786984` เพิ่ม Container/View และ focused test ผ่าน 1/1 (16 tests อื่นข้ามเพราะเลือก test name) ทั้งไฟล์ Container รอบแรกผ่าน **17/17 tests** รวม validation/conflict/network/session recovery เดิม แล้วเพิ่ม Green regressions โดยไม่สร้าง Red เทียม

| Check/scenario หลังแก้ warning | ผลจริง |
|---|---|
| Income/Expense | Warning มีชื่อบัญชี/ยอด, ใช้ exact `BigInt` แม้ยอดเกิน safe integer ของ `Number`; submit สำเร็จและกลับ query เดิมได้ |
| เปลี่ยนบัญชี/ยอดศูนย์ | Warning เปลี่ยนชื่อ/ยอดตามบัญชีติดลบที่เลือก และหายสำหรับบัญชีบวก/ศูนย์ แม้บัญชีอื่นติดลบ; draft คงอยู่และไม่ส่ง mutation |
| Reload/failure | Same-version reload เปลี่ยน warning ตามยอดจาก API โดยไม่ reset amount/note/version; read failure คง draft/ยอดล่าสุดที่รู้; session reset ล้าง warning และ archived reference ที่ไม่มี balance ไม่ถูกสมมติเป็นศูนย์ |
| Relevant Vitest regressions | ผ่าน **96/96 tests ใน 15 files** (67.68 วินาที) รวม Edit Container **20 tests**, schema/API/invalidation/route/list และ create Income/Expense |
| TypeScript / ESLint / build | `corepack pnpm exec tsc --noEmit`, `corepack pnpm lint` และ `corepack pnpm build` ผ่าน; production standalone มี edit route |
| Preview / HTTPS smoke หลังแก้ | `bash infra/app.sh preview` ผ่าน Docker production build/standalone และ healthy API/Web/PostgreSQL; `bash infra/app.sh smoke --mode preview` ผ่าน verified TLS/Web asset/health/readiness/routing/error envelope Preview ใช้ UI warning ของ runtime `5786984` แล้ว |

Logs รอบแก้ review อยู่ใน `apps/frontend/test-results/ft13-warning-*.log` ซึ่ง Git ignore ไม่ได้รัน full `check --database` หรือ full browser matrix ใหม่สำหรับ UI patch นี้ ผลข้ามชั้นของ C ด้านบนเป็นผลก่อน warning patch และไม่อ้างว่าแทน browser verification ของ runtime ใหม่ ยังรอเจ้าของตรวจรับ C/parent และรักษา `TDG.md` เดิมนอก commits
