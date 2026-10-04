# FT-12 — Full-stack validation และตรวจรับเจ้าของ

งาน: [PAR-191 / FT-12C](https://linear.app/parinyadagon/issue/PAR-191) · Parent: [PAR-127](https://linear.app/parinyadagon/issue/PAR-127) · วันที่: 4 ตุลาคม 2026

ตรวจบน branch `codex/par-189-ft-12a-transaction-list` ผล FT-12C เดิมใช้ Runtime application source `fdcc427` (FT-12A `47fe7c1`, FT-12B `08faf10` และ category-label fix `fdcc427`) พร้อม test harness/รายงานใน revision `6d166e6` ไม่มี production API/contract/schema changes ใน FT-12C เดิม ผลของ A/B อยู่ใน [FT-12A](ft-12a-validation.md) และ [FT-12B](ft-12b-validation.md) ผลหลังเปลี่ยน controls เป็น shadcn Select/Range Picker อยู่ในส่วนท้ายของรายงานนี้ โดยผลเก่าไม่แทน revision ใหม่

Requirements ใช้ [PRD](prd-thai.md) TXN-11–14, TXN-25, CAT-07/CAT-12 และ archived/soft-deleted rules พร้อม [Transaction List workflow](workflows/13-transaction-list/README.md) และ [Backend contract](../../apps/backend/README.md#transaction-list-api-และ-filter-options-ft-12a) ดู boundaries ใน [Frontend Architecture](../architecture/frontend-architecture.md)

## Fixtures และการป้องกันข้อมูลเดิม

[Browser fixture](../../apps/frontend/test/e2e/transaction-list-validation-fixture.ts) ใช้สอง session จาก Auth suite เดิมผ่าน storage state ใน memory ไม่เพิ่ม Sign Up attempts สร้างบัญชี fixture ใหม่สามบัญชีผ่าน API จากนั้น [database helper](../../apps/frontend/test/e2e/transaction-list-database-fixture.ts) สร้างหมวดเฉพาะ fixture และ Transfer/Adjustment ผ่าน SQL ส่วน Income/Expense ใช้ API จริง

SQL helper ต้องมี `FT12_E2E_DATABASE_FIXTURES=1` กับ `FT12_E2E_COMPOSE_PROJECT` หรือ `COMPOSE_PROJECT_NAME` ที่ระบุชัดเจน ยอมรับเฉพาะ local project `finance-tracker-backend` หรือ CI project `finance-tracker-ci-<run-id>-<attempt>`, exact HTTPS Preview origin, container labels/service, database `finance_preview`, schema version 7 และ account/username ownership ของ Auth fixture ก่อนเขียน ไม่แตะ volume lifecycle หรือผู้ใช้จริง

ข้อมูลใช้ UUID/marker ใหม่ รวมหมวดชื่อเดียวกันต่างประเภท, ties, ขอบเขต Bangkok day, archived account/category และ deleted row ที่ตรวจทันทีว่าไม่ปรากฏแม้ Undo window 10 วินาทียังเปิด Snapshot เปรียบเทียบ transactions/accounts/categories/idempotency records ของสอง fixture owners ก่อน/หลัง reads และ cleanup คืน ledger snapshot ก่อนสร้าง fixtures ลบเฉพาะ children/accounts/categories ของ IDs ชุดใหม่ใน `finally` ไม่ลบ Auth users, sessions หรือ rate-limit counters

## ผลตรวจ FT-12C เดิม — revision 6d166e6

| Check/scenario | ผลและหลักฐาน |
|---|---|
| SQL helper guard tests | ผ่าน 3 tests: opt-in/origin/project, container/database identity และ ownership/non-fixture mutation guards |
| `bash infra/app.sh check --database` | ผ่านรอบซ้ำ: production Bash syntax, Go formatting/vet/unit/PostgreSQL integration/API+migrator builds, generated-contract drift, Frontend 373 tests/65 files, ESLint และ Next.js production TypeScript/standalone build; migrations เป็น no-op |
| Preview rebuild และ verified HTTPS smoke | ผ่าน build/start, schema version 7 และ verified TLS/hostname, Web/assets, liveness/readiness 200, routing/error envelope; smoke ซ้ำก่อน browser รอบล่าสุดผ่าน |
| Enabled full browser suite + FT-12C + System Status | ผ่าน 23 tests, ข้าม 1 disabled-mode case ตาม enabled configuration; 1 worker, 6.1 นาที; System Status 11 scenarios ผ่าน |
| ค้นหา/ตัวกรอง, sort 4 แบบ, ties และทุกหน้า | ผ่าน browser เทียบ API IDs/notes กับ expected order รวม 9 rows ในวันที่เลือก; ทุกหน้าไม่ซ้ำ/ตกหล่นบนข้อมูลคงที่ |
| Bangkok boundary, URL/reload/Back–Forward, หมวดชื่อซ้ำและ archived labels | ผ่าน; ช่วงวันรวม 00:00:00–23:59:59.999 Bangkok และไม่รวมวันข้างเคียง; Unicode NFC และ literal `%_`/backslash search พร้อม typed category labels ตรง fixture |
| สองผู้ใช้, foreign/missing references, deleted ใน Undo window | ผ่าน list/options ของทั้งสอง owner; foreign/random UUID ได้ public response เท่ากัน; archived flags/labels คงอยู่และ deleted row ถูกตัดก่อน Undo expiry |
| Validation/network/503 retry, delayed response และ ledger read-only | ผ่าน real API 422/request ID, network/503 ที่ browser boundary, safe error/focus/retry/URL, หน่วง real response เก่าแล้วคืนหลัง query ใหม่; ledger snapshot ไม่เปลี่ยน |
| ข้อมูลเปลี่ยนระหว่างหน้า, empty-page recovery และ Logout/history | ผ่าน snapshot ใหม่หลัง soft-delete เฉพาะ fixtures, หน้าว่างกลับหน้าแรกได้, reads ไม่แก้ ledger; cleanup snapshot เท่ากับก่อนสร้าง fixtures; Logout/history ไม่คืน private list/options และ API ตอบ 401 |
| Mobile/iPad/Desktop viewport, Light/Dark, keyboard/focus และ regressions | ผ่าน Chromium 320/390/768/1024/1440px สองธีม, overflow/focus/touch controls; Auth/Accounts/Income/Expense/recent/Dashboard regressions ผ่านจาก suite เดิม |
| เจ้าของทดลองใช้/ยืนยันผลรวม | ยังไม่ได้รัน; คง C/parent เปิด |

Checks รอบแรกหยุดที่ boundary test เดิม: โหลด ESLint plugins/config ครั้งแรกใช้เกิน case budget 5 วินาที (372 ผ่าน/1 timeout) Focused retry ยืนยัน timeout เดิมก่อน assertion ย้าย config initialization เข้า `beforeAll` ใน commit `28b9da4` โดยไม่เปลี่ยน assertions หรือ case timeout แล้ว focused boundary 28 tests และ checks เต็มรอบซ้ำผ่าน Helper digest ยังไม่ตรง TDG skill จึงไม่ execute ใช้ผล Red → Green จริงสำหรับการแก้ test setup นี้

Browser รอบแรก: 18 ผ่าน/1 timeout/1 ข้าม/3 ยังไม่ได้รัน Auth 180 วินาทีรวม Income/Expense และ ownership regressions แล้วหมดเวลาก่อนเริ่ม FT-12C จึงแยก ledger regressions เป็น serial scenario ใหม่บนสอง session เดิม พร้อม snapshot storage state ใน memory ไม่เพิ่ม Sign Up attempts หรือ Auth timeout รอบที่สอง 22 ผ่าน/1 ไม่ผ่าน/1 ข้าม เพราะ FT-12C error locator ตรงทั้ง list alert และ Next.js route announcer จึง scope locator ด้วยข้อความของ list error โดยคง assertions ตรวจ TypeScript/ESLint หลังแก้ผ่าน แล้ว enabled suite ทั้งหมดรอบที่สามผ่าน 23/ข้าม 1; Auth 1.9 นาที, ledger regression 1.6 นาที และ FT-12C 32.4 วินาที

ระหว่างเตรียมรอบที่สาม temporary rate-limit secret ผิดรูปแบบทำให้ API ไม่เริ่มหนึ่งครั้ง คืน configuration เดิมและ healthy ก่อนเตรียมใหม่ด้วย hex 32 bytes ตาม config contract รอบที่รัน browser จริงผ่าน smoke ก่อนเริ่มและคืน API configuration เดิมพร้อม healthy ใน `finally` ไม่มี service changes ระหว่าง suite

Commands จาก root ใช้ Git Bash บน Windows: `bash infra/app.sh check --database`, `bash infra/app.sh preview`, `bash infra/app.sh smoke --mode preview` จาก `apps/frontend` ใช้ `corepack pnpm test:e2e --workers=1` โดยตั้ง `SIGNUP_E2E_MODE=enabled`, `EXPECTED_DATABASE_STATUS=available`, `FT12_E2E_DATABASE_FIXTURES=1`, `FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend` สำหรับ local Lifecycle/checks ต้องจบก่อนเริ่ม browser suite

[CI fixture](../../infra/ci-smoke.sh) เปิด SQL opt-in เฉพาะ enabled/available browser phase และใช้ Compose project ที่ CI เป็นเจ้าของ รอบ database-unavailable และ disabled/skip modes ไม่เปิด SQL fixtures การเพิ่ม entrypoint ไม่ใช่หลักฐานว่า GitHub Actions ผ่านแล้ว

Logs/screenshots/traces อยู่ใน ignored `infra/.state/` และ `apps/frontend/test-results/`; ไม่ commit credentials/session tokens หลักฐานรอบสุดท้ายคือ `par191-check.log`, `par191-preview.log`, `par191-smoke-latest.log`, `par191-browser.log` และ `par191-api-restore.log`; รอบที่ไม่ผ่านแยกเป็น `par191-check-first.log`, `par191-browser-first.log` และ `par191-browser-second.log` คืน API config จาก `infra/.env.local` แล้วตรวจ healthy หลังจบ suite ไม่เปลี่ยน services ระหว่าง browser tests

ตรวจภาพจากรอบสุดท้ายด้วยตาเพิ่มที่ Light 320px และ Dark 1440px: controls/labels/result/pagination อ่านได้ และ pagination ไม่ถูก mobile dock บัง การตรวจภาพสองขนาดนี้ไม่แทน automated viewport checks หรือการทดลองบนอุปกรณ์จริง

## ข้อจำกัดและ owner checklist

Browser boundary จำลอง network/503 และหน่วง real API response ไม่อ้างว่า browser ทดสอบ database outage ภายใน list request; PostgreSQL snapshot/failure behavior ตรวจด้วย isolated integration tests ใน checks แต่ละ pagination request อ่าน snapshot ใหม่ จึงไม่คาดหวังลำดับ offset คงเดิมหลัง mutation

ยังไม่ได้รัน Safari/อุปกรณ์จริง, Linux/race/GitHub Actions, production deployment หรือ owner acceptance; iPad หมายถึง viewport ใน Chromium ไม่มี Frontend coverage provider ตาม `TDG.md` เดิมและไม่แก้/stageไฟล์นี้ ยังไม่ push/merge หรือปิด parent

หลัง automated checks ผ่าน ให้เจ้าของเปิด [HTTPS Preview Transaction list](https://preview.finance-tracker.localhost/transactions) ด้วยบัญชีของตน ไม่ใช้ credentials ของ Auth fixtures:

- [ ] ทดลองค้นหา/กรองหลายเงื่อนไข เปลี่ยน sort/page และตรวจรายการกับข้อมูลของตน
- [ ] เปิด URL ซ้ำ, reload, Back/Forward และปรับช่วงวันที่ Asia/Bangkok
- [ ] ทดลอง Mobile/Desktop, keyboard/focus และ empty state
- [ ] ยืนยันผลรวม FT-12 และ defects ที่อาจพบก่อนปิด PAR-191/PAR-127

## ตรวจซ้ำหลังเปลี่ยน shadcn Select/Range Picker

รอบหลัง revision `6d166e6` ตรวจ working-tree source ที่ส่งใน commit เดียวกับส่วนรายงานนี้ เพิ่ม DateRangePicker และใช้ OptionSelect เดิมใน Transaction list รวม browser fixtures ที่เปิด popup จริง ผลเดิมด้านบนเป็นหลักฐานก่อนเปลี่ยน controls

- Focused component/Container/View: ผ่าน 27 tests/3 files
- Full `check --database`: ผ่านรอบซ้ำ รวม Frontend 391 tests/66 files, ESLint, Next.js TypeScript/production build และ Go/PostgreSQL integration; รอบแรก boundary hook timeout แล้ว focused retry ผ่านโดยไม่แก้ hook/source ตามรายละเอียดใน FT-12B report
- Preview rebuild และ verified HTTPS smoke: ผ่านก่อน browser รวม TLS/Web/assets/routing/readiness=200; หลังปรับ synchronization/geometry assertions ของ fixtures ไม่มี production source change
- Enabled browser suite ทั้งหมด + System Status ด้วยหนึ่ง worker: ผ่าน **23/ข้าม 1** ตาม disabled-mode case ใน **6.1 นาที**; FT-12B 19.5 วินาที และ FT-12C 48.0 วินาที ไม่มี scenario ที่ยังไม่ได้รันใน enabled mode
- Range picker ผ่าน from-only/to-only/วันเดียวเทียบ expected IDs ของ Bangkok boundaries และ URL ไม่เปลี่ยนก่อน Apply; คง sort/ties/pagination/URL history/isolation/archived/soft-deleted/failure/retry/race/snapshot/cleanup/Logout assertions เดิม
- Controls ผ่าน Light/Dark 320/390/768/1024/1440px รวม popup ไม่ล้นแนวนอน, หนึ่งเดือนต่ำกว่า768px/สองเดือนตั้งแต่768px, cells ≥44px บน Mobile/≥36px บน Desktop และ Escape/focus; ตรวจภาพ Light320px/Dark1440px เพิ่มด้วยตา โดย popup ใช้ scrolling ภายในเมื่อความสูงว่างไม่พอ
- รอบที่ไม่ผ่านแยกใน [FT-12B report](ft-12b-validation.md): ledger regression timeout, geometry assertion ที่ไม่ตรง Desktop conventions และ popup interaction ก่อน URL read/focus พร้อมหลัง Back/Forward; รัน suite ทั้งหมดซ้ำหลังปรับ assertions/synchronization โดยไม่เพิ่ม Auth/FT-12C timeout หรือ Sign Up attempts ต่อ suite
- คืน temporary rate-limit configuration จาก `infra/.env.local` แล้ว API healthy; TypeScript/ESLint ของ fixtures และ relative targets136รายการใน3เอกสาร/diff check ผ่าน
- Owner acceptance: ยังไม่ได้ยืนยัน ใช้ checklist ด้านบนกับ controls revision ล่าสุด

ยังรักษา SQL opt-in/Compose/database/owner guards และ cleanup manifest เดิม; ไม่เพิ่ม Sign Up attempts, Auth timeout หรือ dependency ไม่เปลี่ยน API/generated contracts/schema/DatePicker ของ Accounts/Income/Expense Logs ของรอบนี้ใช้ prefix `shadcn-filters-` ใน ignored `infra/.state/`

## PR CI: รอ geometry ของ range popup หลัง animation

[PR #28](https://github.com/parinyadagon/finance-tracker/pull/28), CI run `37216643865` บน revision `51a2372`: Go/Frontend checks ผ่านทั้ง Linux และ Windows แต่ integration ไม่ผ่านที่ FT-12B geometry assertion ซึ่งอ่าน Calendar cell ได้ 43.565px ระหว่าง enter animation ก่อนขนาดสุดท้าย44px; FT-12C ยังไม่ได้รันในรอบนั้น Serial retry ยังพบ Auth429 หลัง suite เดิมทดสอบ rate limit แล้ว ไม่อ้างรอบนี้ว่า integration ผ่าน

ปรับเฉพาะ browser fixture ให้ `expect.poll` รอ geometry ผ่านเกณฑ์เดิม44pxบนMobile/36pxบนDesktop แล้วตรวจ popup bounds/screenshot ไม่ลดเกณฑ์ ไม่เพิ่ม timeout หรือเปลี่ยน production UI/API/database/dependencies ใช้ CI failure เป็น Red; ตรวจ TypeScript/ESLint ของ fixture และ diff/ลิงก์ก่อน push ให้ CI ตรวจซ้ำ ผล Green/merge และการอนุมัติปิดงานจะบันทึกใน PR/Linear หลังยืนยันจริง

## PR CI: รักษา draft เมื่อ RSC snapshot มาช้า — 5 ตุลาคม 2026

CI run `37217480706` บน `19953fb`: Linux/Windows ผ่านและ FT-12B geometry ผ่านแล้ว แต่ FT-12C timeout หลัง reload/Back/Forward เมื่อ Server Page ส่ง RSC snapshot ใหม่ด้วย random component key ทำให้ฟอร์ม remount; trace แสดงช่องค้นหาคืนค่า URL เดิมและ popup หายระหว่างเลือกประเภท รอบนี้ integration ยังไม่ผ่าน (21 ผ่าน/1 ไม่ผ่าน/1 flaky จาก serial Auth retry/1 ข้าม)

เอา random key ออก ให้ Container รับ server snapshot ใหม่เฉพาะ query ปัจจุบันโดยรักษา draft/popup; การเปลี่ยน query ยังคง reset draft และอ่านใหม่ ไม่คืน snapshot เก่าจาก history และคง session reset เดิม เพิ่ม regression tests ของ Server Page/Container: Red 2 tests ล้มเหลวก่อนแก้ จากนั้น `corepack pnpm exec vitest run app/transactions-route.test.tsx features/transactions/list/transaction-list-content.test.tsx` ผ่าน 20 tests/2 files (24 วินาที) รวมกรณี snapshot ผิด URL และ snapshot ใหม่ที่ตรง URL; TypeScript และ ESLint เฉพาะไฟล์ที่แก้ผ่าน ไม่เพิ่ม timeout หรือ Sign Up attempts ผล CI/merge ของ revision ที่แก้จะบันทึกใน PR/Linear หลังตรวจจริง

CI run `37219005473` บน `04d4c2c`: Linux/Windows ผ่าน แต่ FT-12C หยุดที่ result-heading focus assertion หลัง Back ก่อนถึง draft scenario เพราะ RSC snapshot อาจทำให้ loading → ready ก่อน browser read เสร็จ ขณะที่ focus condition เดิมข้ามทุก server snapshot (21 ผ่าน/1 ไม่ผ่าน/1 flaky จาก serial Auth retry/1 ข้าม) แก้ให้ย้าย focus เมื่อสถานะเปลี่ยนเป็น ready โดยคง initial hydration และ ready → ready refresh ไม่แย่ง focus จาก controls; regression ของกรณีนี้ Red ล้มเหลวก่อนแก้ จากนั้น focused Server Page/Container ผ่าน **21 tests/2 files** (26 วินาที), TypeScript และ scoped ESLint ผ่าน ผล integration ของ revision ถัดไปยังรอตรวจจริง

CI run `37219867348` บน `23d95ac`: Linux ผ่าน **395 tests/66 files** พร้อม checks/build; integration PostgreSQL/race/Docker/verified HTTPS รวม enabled browser suite ผ่าน **23/ข้าม 1** (3.2 นาที) รวม FT-12B/C และ System Status โดยไม่มี flaky browser retry รอบนี้ Windows ไม่ผ่าน test หมวดชื่อซ้ำเพราะ `getAllByRole` อ่านก่อน async Select portal render (394 ผ่าน/1 ไม่ผ่าน) เปลี่ยนเป็น `findAllByRole`/`findByRole` ตาม helper เดิม รวม test ของ popup ใน Container ให้รอ readiness เช่นเดียวกัน; คง label/ID/order/archived assertions และ production source เดิม Focused View/Container ผ่าน **16 tests/2 files** (18 วินาที) และ scoped ESLint ผ่าน ไม่เพิ่ม timeout ผล CI ของ commit test นี้และ merge จะบันทึกใน PR/Linear หลังยืนยันจริง
