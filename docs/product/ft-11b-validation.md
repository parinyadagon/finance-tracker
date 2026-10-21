# FT-11B — Expense UI และฟอร์มบันทึกบน Mobile

วันที่ตรวจ: 30 กันยายน 2026 · งาน: [PAR-170](https://linear.app/parinyadagon/issue/PAR-170) · Parent: [FT-11 / PAR-126](https://linear.app/parinyadagon/issue/PAR-126)

ขอบเขตคือ Expense UI, navigation-safe retry, บัญชีล่าสุดและหมวดใช้บ่อยของ Income/Expense พร้อม tests และเอกสาร ไม่ใช่การปิด parent FT-11 การตรวจรับรวมและเจ้าของทดลองใช้ยังอยู่ [FT-11C / PAR-171](https://linear.app/parinyadagon/issue/PAR-171)

[PRD](prd-thai.md) เป็น source of truth โดยเฉพาะ TXN-01–03, TXN-06–07, TXN-15–16, TXN-21–24, ACC-17 และ VAL-01–08/10–11 รายละเอียด implementation อยู่ใน [Frontend README](../../apps/frontend/README.md) และ [Backend README](../../apps/backend/README.md)

## Implementation

- `/transactions/new` ยังคงเป็น Income; `/transactions/new?type=expense` โหลด active source accounts/expense categories ฝั่ง Server Page แล้วส่งให้ Expense Container และ View ตาม Container/Presentational Pattern
- ฟอร์มใช้ exact minor units, Asia/Bangkok wall time, optional Unicode NFC note และ validation/errors ที่รักษา draft พร้อม focus ช่องที่ผิด ฟอร์มเปิดบน dedicated route ทุก viewport และ focus จำนวนเงินพร้อม `inputMode="decimal"`
- Income/Expense มี context แยกกันใต้ authenticated layout และใช้ retry/session/unload protocol ร่วมกัน Submitted draft/key/payload/reference labels อยู่ข้าม client navigation; pending request จบ off-page ได้; unknown outcome ไม่มี automatic retry และไม่แก้ payload ก่อนยืนยันผลเดิม
- Session reset ล้าง intent และไม่รับ late response; reload/ปิด tab ทิ้ง memory ตาม architecture ไม่มี finance cache ใน browser storage
- Success/replay โหลด balance/recent/options ใหม่จาก API ไม่แก้ยอดด้วย client arithmetic ยอดติดลบแสดงข้อความ Warning และยังบันทึกได้; refresh failure มีปุ่ม retry เฉพาะ reads
- Selection hints อ่านจาก owner-scoped `GET /api/transactions/form-preferences?type=income|expense` แยกตามประเภท บัญชีล่าสุดใช้ลำดับการบันทึก `created_at DESC,id DESC` ในรายการ non-deleted ที่อ้าง active account; หากไม่มีประวัติที่ใช้ได้ไม่เลือกบัญชีให้เอง
- หมวด active เรียงตามจำนวนรายการ non-deleted จากประวัติทั้งหมดของประเภทนั้น จำนวนเท่ากันใช้ `name_normalized,id`; UI ไม่เลือกหมวดให้อัตโนมัติ ไม่จำกัดการนับไว้ที่ recent 20 และไม่เพิ่ม time window/คะแนนธุรกิจ
- Endpoint ใหม่มี application read port/PostgreSQL adapter/HTTP/generated DTO ตาม boundaries เดิม อ่าน hints ใน statement snapshot เดียว ไม่เพิ่ม migration หรือ mutable balance และไม่แทนการตรวจ ownership/active state เมื่อสร้างรายการจริง

## TDG

- Branch: `codex/par-170-ft-11b-expense-ui` ใช้ PAR-170 ใน commit messages และทำ specification ทีละ test case
- Go coverage baseline: **61.8%** จาก unit tests ก่อนแก้ source; ไม่ตั้ง PostgreSQL test environment ใน baseline จึงข้าม database integration fixtures Frontend ไม่มี coverage provider ตาม `TDG.md` จึงไม่รายงาน coverage
- Red ที่ตรวจจริง: missing Expense transport/schema/container, ข้อความ warning ยังเฉพาะ Income, ไม่มี account/category defaults, missing form-preference application/SQL/HTTP capability, route logging เป็น unmatched, query type ผิดยังผ่าน และ missing browser fixture
- Green ตรวจจาก focused test runner แล้วจึงเพิ่ม case ถัดไป กรณีที่ shared protocol รองรับแล้วเพิ่มเป็น Green regression โดยไม่สร้าง Red เทียม Refactor ใช้ intent/session protocol ร่วมโดยรักษา Provider และ lifetime ของ Income เดิม
- TDG helper SHA-256 `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรงค่าที่ skill กำหนด จึงไม่ execute ใช้ผล test runner ระบุ phases และใช้ prefixes `red:`/`green:`/`refactor:` ตามคำขอใช้ TDG รอบนี้; `TDG.md` เดิมของผู้ใช้ไม่รวมใน commits

## หลักฐานและผลตรวจ

| พฤติกรรม | หลักฐาน |
|---|---|
| Expense wire contract/CSRF/key, malformed responses และ safe field errors | [Transport tests](../../apps/frontend/features/transactions/api/expense-api.test.ts) |
| Money/date/note/reference validation | [Schema tests](../../apps/frontend/features/transactions/expense/expense-schema.test.ts) |
| บันทึก/refresh, warning, defaults, keyboard focus | [Container tests](../../apps/frontend/features/transactions/expense/expense-page-content.test.tsx) |
| Navigation replay และ session reset/late response | [Navigation tests](../../apps/frontend/features/transactions/expense/expense-navigation.test.tsx) |
| HTTP serialized key/body เดิมและรายการเดียว | [HTTP tests](../../apps/frontend/features/transactions/expense/expense-http.test.tsx) |
| Server validation/draft, pending/double submit, read retry, protocol/5xx/CSRF/conflict | [Regression tests](../../apps/frontend/features/transactions/expense/expense-regression.test.tsx) |
| Selection hints ที่หาย/ใช้ไม่ได้ | [Preference tests](../../apps/frontend/features/transactions/model/form-preferences.test.ts) |
| ประวัติเกิน 20 รายการ, backdated entry, isolation, archive/deletion | [PostgreSQL tests](../../apps/backend/internal/ledger/adapter/postgres/transaction_form_preferences_repository_integration_test.go) |
| Session owner, nullable/empty contract, type validation และ safe logging | [HTTP tests](../../apps/backend/internal/ledger/adapter/http/transaction_form_preferences_handler_test.go) |
| Browser/API/PostgreSQL และสี่ viewport โดยใช้ Auth session เดิม | [Expense fixture](../../apps/frontend/test/e2e/expense-fixture.ts) ใน [Auth scenario](../../apps/frontend/test/e2e/sign-up.spec.ts) |

| Check | ผลที่รันจริง |
|---|---|
| `bash infra/app.sh check --database` จาก Git Bash บน Windows | **ผ่าน**: Bash syntax, Go formatting/vet/unit/PostgreSQL integration, API+migrator builds, contract drift, Vitest **230/230 ใน 50 files**, ESLint และ Next.js production TypeScript/standalone build |
| `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` | **ผ่าน**: สร้าง Preview images และตรวจ HTTPS/TLS, Web assets, health/readiness และ routing |
| `SIGNUP_E2E_MODE=enabled pnpm test:e2e --workers=1` | **ไม่ผ่านครบ**: 8 ผ่าน, 1 ไม่ผ่าน, 1 ข้ามตาม mode รอบแรกหยุดที่ Income fixture ซึ่งยัง assert ข้อความ warning เดิมก่อนถึง Expense; แก้ assertion แล้วรอบซ้ำหยุดที่ Sign Up HTTP 429 จาก rate-limit bucket เดิม ไม่มีการ reset counters/เปลี่ยน Auth policy |
| Focused Chromium run โดย login บัญชี fixture ที่สร้างสำเร็จแล้ว | **ผ่าน 1/1 scenario**: เรียก `verifyIncome` แล้ว `verifyExpense` กับ Preview API/PostgreSQL จริง โดยใช้ temporary harness ซึ่งลบหลังตรวจ ไม่สร้างผู้ใช้ใหม่หรือเพิ่ม Sign Up attempts |
| Expense browser behavior | **ผ่าน**: validation/focus, lost response หลัง server commit, เปลี่ยนหน้าแล้ว retry key/body เดิม, replay รายการเดียว, ยอด 900.50 บาท, reload จำบัญชี/เรียงหมวด, บันทึกต่อจนยอด −99.50 บาทพร้อม Warning, บัญชีอื่นไม่เปลี่ยน และกลับ Income ใช้ default แยกประเภท |
| Responsive screenshots และ controls | **ผ่าน Chromium** ที่ 390×844, 768×1024, 1024×768 และ 1440×900: controls อยู่ภายในความกว้างหน้าจอ ไม่มี horizontal overflow; ตรวจภาพแบบ manual ทั้งสี่ขนาด |
| `pnpm exec tsc --noEmit`; `pnpm test`; `pnpm lint` หลังปรับ indentation ของ shared intent provider | **ผ่าน**: TypeScript ตรวจ browser fixtures; tests **230/230** และ lint ผ่านหลัง refactor ไม่มีการเปลี่ยน behavior |
| `go test -count=1 -v -run "^TestFormPreferences" ./internal/ledger/adapter/postgres` พร้อม test database environment ตาม infrastructure | **ผ่าน 2/2** หลังเพิ่ม non-deleted entry ใน archive regression เพื่อให้ตรวจ account/category archive โดยไม่ถูก deletion case กลบ |
| Linux/race/GitHub Actions, Safari และอุปกรณ์จริง, เจ้าของตรวจรับ | **ยังไม่ได้รัน/ยังไม่ได้ตรวจรับ** ในรอบนี้ |

Browser artifacts อยู่ใต้ `apps/frontend/test-results/ft-11b-focused/` (local ignored output) รวม screenshots, trace และผล Playwright ส่วนผลชุดเต็มที่ไม่ผ่านอยู่ใต้ `test-results/ft-11b-enabled/` และ `test-results/ft-11b-enabled-final/` ภายใน Frontend ต้องรันชุดเต็มอีกครั้งหลัง rate-limit window ผ่านก่อนกล่าวอ้าง enabled-suite acceptance ครบ

ไม่ปิด parent FT-11 จากผลนี้ การทดลองใช้และผลรวมยังอยู่ FT-11C; ไม่ push/สร้าง PR หรือ deploy production ในรอบนี้

## Checklist สำหรับเจ้าของตรวจรับใน FT-11C

ผลตรวจรวมหลังส่งมอบ FT-11B อยู่ใน [FT-11C validation](ft-11-validation.md) โดยรักษาผล local ของรอบ FT-11B ด้านบนเป็น historical evidence ของรอบนั้น

- [ ] ทดลอง Income/Expense บนอุปกรณ์ที่ใช้จริง ตรวจบัญชีที่เลือกและลำดับหมวด
- [ ] ทดลอง lost-response retry/navigation, validation และ warning โดยไม่สร้างรายการซ้ำ
- [ ] ตรวจ Safari/iPad จริง; Chromium viewport ไม่ถือเป็นผล Safari/อุปกรณ์จริง
- [ ] ยืนยันผลรวมก่อนปิด FT-11C/parent FT-11
