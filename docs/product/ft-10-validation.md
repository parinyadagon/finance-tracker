# FT-10E — Full-stack validation และตรวจรับ Income

วันที่ตรวจ: 29 กันยายน 2026 · Parent: [FT-10 / PAR-125](https://linear.app/parinyadagon/issue/PAR-125)

สถานะ: **พร้อมให้เจ้าของตรวจรับ** — automated validation บน Windows/Chromium และ CI ของชุดทดสอบล่าสุดผ่านแล้ว ยังไม่ปิด FT-10 จนเจ้าของทดลองและยืนยัน

## ขอบเขตและหลักฐาน

[PRD](prd-thai.md) เป็น source of truth ของ requirements ส่วน [แผนพัฒนา](development-plan.md) กำหนด FT-10 เป็น create Income พร้อม idempotency/account locking และรายการ/ยอดพื้นฐาน งานนี้ไม่ครอบคลุม Expense, search/filter/pagination, Reports หรือ Dashboard รายเดือนเต็ม

E2E ใช้ HTTPS Preview, Chromium, Next.js, Go API และ PostgreSQL จริงผ่าน [Auth scenario](../../apps/frontend/test/e2e/sign-up.spec.ts) และ [Income fixture](../../apps/frontend/test/e2e/income-fixture.ts) เดิม ไม่เพิ่ม Sign Up attempts Auth helper เคลียร์ฟอร์มแล้วรอ client validation ของฟอร์มว่างจน `aria-invalid=true` ก่อนกรอก credentials พร้อม assertion ว่าช่วงนั้นไม่มี Sign Up/Login POST จึงไม่ใช้ fixed delay หรือกิน rate-limit attempt

ก่อนส่ง PR เพิ่มตัวอย่าง UI ตาม checklist ของ PAR-168 โดยใช้ session เดิม: Opening Balance 1,000 บาท → Income 500 บาท → balance 1,500 บาท → ส่ง key/body เดิมอีกครั้ง → Transaction ID เดิม รายการเดียวและยอด 1,500 บาทหลัง reload ผลตรวจเพิ่มเติมนี้จะบันทึกใน Linear จาก CI ของ PR โดยแยกจากผล local รอบก่อนด้านล่าง

| พฤติกรรม / Requirement | หลักฐาน | ผลและขอบเขต |
|---|---|---|
| เงินบวก, destination account และ income category — TXN-01–02, VAL-01–02 | [Domain tests](../../apps/backend/internal/ledger/domain/transaction_test.go), [HTTP tests](../../apps/backend/internal/ledger/adapter/http/income_create_handler_test.go), [Frontend schema tests](../../apps/frontend/features/transactions/income/income-schema.test.ts) | ผ่านใน `check --database`; API ตรวจ decimal-string minor units และ Frontend แปลงเงินโดยไม่ใช้ floating point |
| เวลา Asia/Bangkok, tracking date, future boundary และ note — TXN-06–07, VAL-05, VAL-07, VAL-11 | Domain/schema tests และ [HTTP/PostgreSQL tests](../../apps/backend/internal/ledger/adapter/postgres/income_create_repository_http_integration_test.go) | ผ่าน; ตรวจ timezone/date boundary, server clock, Unicode NFC และ note ว่าง/ยาวเกินกำหนด |
| Replay, concurrent same-key/payload และ payload conflict — TXN-21–24, VAL-06 | [PostgreSQL concurrency tests](../../apps/backend/internal/ledger/adapter/postgres/income_create_repository_integration_test.go), Income fixture | ผ่าน; E2E ตรวจ real commit → lost response → replay ID/key/body เดิม และ 409 ของ payload ต่าง จากนั้น reload ยืนยันว่ามี Transaction เดียวและยอดไม่เปลี่ยนจาก conflict |
| Atomic claim/Transaction/usage markers/replay และ commit failure — TXN-24 | PostgreSQL concurrency tests และ [application failure tests](../../apps/backend/internal/ledger/application/income_create_service_test.go) | ผ่าน; รวม rollback ทุก stage, waiter takeover หลัง rollback, ต่าง key บัญชีเดียวกัน และไม่คืน result สำเร็จเมื่อ commit ล้มเหลว |
| Ownership, active references, category type และ safe errors — TXN-02, VAL-10 | PostgreSQL/HTTP tests, [logging tests](../../apps/backend/internal/ledger/adapter/http/income_create_handler_logging_test.go), [session composition tests](../../apps/backend/cmd/api/income_integration_test.go) | ผ่าน; การเปลี่ยนสถานะระหว่างรอ locks ใช้ state ล่าสุด replay ไม่ตรวจ reference ซ้ำ และ revoked session ใช้ mutation/replay/read ต่อไม่ได้ |
| Derived balance และ signed int64 overflow — PRD §9.1–9.2 | [Balance integration tests](../../apps/backend/internal/ledger/adapter/postgres/income_create_repository_balance_integration_test.go) และ Income fixture | ผ่าน; Integration ตรวจทุก cumulative instant รวมรายการเวลาเดียวกัน/future occurrence และ rollback เมื่อ overflow/query failure; E2E ตรวจ −100.00 + 1,250.75 = 1,150.75 บาท พร้อมยอดรวม Dashboard และบัญชีอื่นไม่เปลี่ยน |
| Opening Balance ไม่สร้าง Income; usage guards — ACC-03, ACC-10–11 | HTTP/PostgreSQL tests และ Income fixture | ผ่าน; E2E ตรวจไม่มี Transaction จากยอดตั้งต้น, ล็อก opening balance/tracking date และยังแก้ชื่อ/ประเภทเป็น bank พร้อม version เพิ่มครั้งเดียวและ reload; รายการ Income แสดงชื่อบัญชีใหม่ |
| Navigation, pending/off-page outcome และ unload warning | [Income navigation tests](../../apps/frontend/features/transactions/income/income-navigation.test.tsx) และ Income fixture | ผ่าน; E2E ตรวจ lost-response draft ข้ามหน้าและยกเลิก refresh ก่อน replay ส่วน pending request ที่จบขณะอยู่หน้าอื่น/success ครั้งเดียวพิสูจน์ด้วย component tests |
| Session reset/late response และ CSRF retry | Navigation tests และ [browser transport tests](../../apps/frontend/lib/api/browser.test.ts) | ผ่าน; reset ล้าง intent/guard ก่อน navigation ไม่รับ response เก่า ส่วน CSRF_INVALID ไม่ล้าง intent |
| Loading, fields/focus, safe error และ retry reads หลัง confirmed success — VAL-01, VAL-08, ACC-17 | [Income component tests](../../apps/frontend/features/transactions/income/income-page-content.test.tsx), Income fixture | ผ่าน; E2E ตรวจ field locking/validation/keyboard/negative warning และ viewport โดยไม่ถือ warning เป็น validation error; read-only retry หลัง confirmed success พิสูจน์ด้วย component tests |

## ผล validation ของรอบนี้

- Focused Income component/navigation/HTTP tests ผ่าน **16/16**; TypeScript และ Playwright discovery ผ่าน มี **10 tests ใน 2 files**
- `bash infra/app.sh check --database` ผ่าน: Go formatting/vet/tests รวม PostgreSQL integration, API/migrator builds, generated contract drift, Vitest **213/213 ใน 43 files**, ESLint และ Next.js production/standalone build
- `bash infra/app.sh preview` build/start ผ่าน และ `bash infra/app.sh smoke --mode preview` ผ่าน certificate chain/hostname, Web/assets, API readiness และ routing
- Enabled Sign Up: `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1` ผ่าน **9 scenarios** ใน 1.2 นาที ข้าม disabled scenario 1 รายการตาม mode; Income รันใน Auth scenario หลักครบ ไม่ใช้ temporary harness หรือ skip recovery
- Disabled Sign Up: เริ่ม Preview ด้วย `AUTH_SIGNUP_ENABLED=false` แล้วรัน `SIGNUP_E2E_MODE=disabled corepack pnpm test:e2e --workers=1 --output=test-results/ft-10e-disabled` ผ่าน **6 scenarios** ข้าม enabled scenarios 4 รายการตาม mode จากนั้นคืน `AUTH_SIGNUP_ENABLED=true` ไม่ลบ volumes หรือ reset rate-limit counters
- ตรวจ screenshots ของ Income ทั้งสี่ viewport ด้วยตา: labels, fields, validation message และ warning อ่านได้ ไม่มี horizontal overflow; มือถือใช้ bottom navigation และตั้งแต่ 768px ใช้ sidebar
- CI ของ test revision `d890b11`: [Full-stack CI](https://github.com/parinyadagon/finance-tracker/actions/runs/36588296276) ผ่านทั้ง Windows checks, Linux checks และ PostgreSQL/Playwright/Docker HTTPS integration รวม `go test -race` ไม่ใช้ CI ของ baseline แทน assertions รอบนี้; commit ที่บันทึกผลตามหลังเปลี่ยนเฉพาะเอกสาร ไม่เปลี่ยน source/tests ที่ CI ตรวจ
- CI enabled acceptance ผ่าน **9 scenarios** ข้าม disabled 1 รายการ; health rounds ตอนฐานข้อมูลยังไม่พร้อม/หยุด/กู้คืนใช้ `SIGNUP_E2E_MODE=skip` ตาม lifecycle fixture เดิม ผ่านรอบละ **5 scenarios** ข้าม Auth 5 รายการเพื่อรักษา counters การข้ามเหล่านี้ไม่แทน Income acceptance ซึ่งผ่านใน enabled round แล้ว

ไม่มี production code/API/schema/generated contract change จากผลตรวจรอบนี้ การแก้จำกัดอยู่ที่ E2E readiness/assertions กับเอกสารหลักฐาน

ผลคำสั่งและ environment อยู่ใน [Local Development](../../infra/README.md) Screenshots/trace ของ Playwright อยู่ใน `apps/frontend/test-results/` ซึ่ง Git ignore

## Checklist สำหรับเจ้าของตรวจรับ

ทดลองผ่าน HTTPS Preview โดย Login ด้วยบัญชีเดิม ชุด Auth E2E ตรวจ Sign Up rate limit จนถึง 429 และยังคง counters เดิมไว้ การสมัครจาก IP เดียวกันอาจต้องรอ window สิ้นสุดก่อน

- [ ] บันทึกรายรับผ่าน UI แล้วตรวจหมวด บัญชี จำนวน หมายเหตุ เวลา และยอดหลัง reload
- [ ] ทดลอง response สูญหาย → ไปหน้ารายการ → กลับมา → retry แล้วมีรายการเดียว โดยใช้หลักฐาน E2E ประกอบ
- [ ] ทดลองยกเลิก refresh เมื่อผลยังไม่แน่ชัด แล้ว retry ต่อได้; ยืนยันข้อจำกัดว่า refresh/ปิดหน้าแล้วทิ้ง memory
- [ ] บัญชีที่มีรายรับล็อกยอดตั้งต้น/วันที่เริ่มติดตาม แต่แก้ชื่อ/ประเภทได้
- [ ] ทดลอง keyboard และ layout บนอุปกรณ์ที่ใช้จริง รวม loading/error/warning
- [ ] ตรวจผล automated validation และยืนยันก่อนปิด parent FT-10

รอบนี้ใช้ Chromium กับ viewport 390×844, 768×1024, 1024×768 และ 1440×900; ไม่ใช่ผลตรวจ Safari หรือ iPad/มือถือจริง Browser อาจไม่แสดง unload warning ในบางสถานการณ์บนมือถือ ดู [ข้อจำกัด Income intent](../../apps/frontend/README.md#income-form-และ-network-retry-ft-10d) ยังไม่มีการ deploy production หรือ merge PR จากงานนี้
