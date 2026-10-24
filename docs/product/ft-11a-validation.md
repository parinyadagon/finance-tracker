# FT-11A — Expense Backend/API และ generated contracts

วันที่ตรวจ: 30 กันยายน 2026 · งาน: [PAR-169](https://linear.app/parinyadagon/issue/PAR-169) · Parent: [FT-11 / PAR-126](https://linear.app/parinyadagon/issue/PAR-126)

ขอบเขต implementation คือ create Expense, active expense categories, recent transactions/derived balance และ generated Go → TypeScript contracts ใน branch `codex/par-169-expense-backend-api` ไม่ใช่การตรวจรับ Expense UI/Mobile หรือการปิด parent FT-11

[PRD](prd-thai.md) เป็น source of truth โดยเฉพาะ TXN-01, TXN-03, TXN-07, TXN-21–24, VAL-02, VAL-05–07, VAL-10–11 และสูตร balance ส่วน 9 รายละเอียด API อยู่ใน [Backend README](../../apps/backend/README.md#expense-backendapi-และ-generated-contracts-ft-11a)

## TDG และขอบเขตการเปลี่ยนแปลง

- Baseline ก่อนแก้ source: `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out` ผ่านที่ **61.7%** บน Windows โดยไม่ตั้ง PostgreSQL test environment จึงข้าม database integration fixtures; Frontend ยังไม่มี coverage provider ตาม `TDG.md`
- Red: Expense Domain factory และ application ports ยังไม่มี จึง compile ไม่ผ่านใน focused specifications; PostgreSQL specification ยังไม่มี Expense unit of work; active expense categories ยังไม่มี read method; API composition test คืน `404` ก่อนประกอบ route
- Green: เพิ่ม implementation ตาม boundaries แล้ว focused Domain/application/PostgreSQL/HTTP/composition tests ผ่าน รวม validation, ownership, replay, concurrency และ rollback
- Logging specification พบ Expense routes ถูกบันทึกเป็น `unmatched`; เพิ่ม route whitelist แล้วยืนยัน matched templates และไม่มีข้อมูลส่วนตัวใน logs
- Refactor: ใช้ creation orchestration/input validation, occurrence validation, HTTP parsing/safe error mapping และ PostgreSQL category/write/range helpers ร่วมกับ Income รักษา public commands และ canonical JSON ของ Income โดยมี regression test ของ hash เดิม
- TDG helper มี SHA-256 `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรง digest `86e2fcc4601f23c5b77c7d565de763a0da4e5953c327fca7265318d4dbe781cf` ที่ skill กำหนด จึงไม่ execute; ใช้ผล tests ตรวจ phase โดยตรง และใช้ atomic Conventional Commit ตาม `AGENTS.md` แทนการ commit สถานะ tests ที่ยัง fail
- ใช้ schema version 6 เดิม ไม่เพิ่ม migration, dependency หรือ mutable balance; generated contract เปลี่ยนเฉพาะ Expense request/result/category types

รายการงาน TDG ของรอบนี้:

- [x] ระบุ issue PAR-169 และสร้าง branch ใหม่
- [x] ตรวจ coverage baseline และร่าง Domain/application/API contract ก่อน implementation
- [x] รัน focused Red specifications และเพิ่ม implementation ให้ Green
- [x] เพิ่ม negative/concurrency/regression scenarios และ refactor logic ที่ใช้ร่วมกัน
- [x] Generate contracts, รัน checks รวม และตรวจเอกสาร/links/diff
- [ ] PR/CI ของ branch นี้และการตรวจรับรวม FT-11 ในงานถัดไป

## หลักฐานตามพฤติกรรม

| พฤติกรรม | หลักฐาน | ผลตรวจ |
|---|---|---|
| จำนวนบวก, source account, expense category, optional note และเวลา Asia/Bangkok | [Domain tests](../../apps/backend/internal/ledger/domain/expense_test.go), [application tests](../../apps/backend/internal/ledger/application/expense_create_service_test.go), [HTTP tests](../../apps/backend/internal/ledger/adapter/http/expense_create_handler_test.go) | ผ่าน; ตรวจหมวด Income, archived/foreign/missing references, จำนวนศูนย์/ติดลบ/เกินช่วง, tracking boundary และ server clock +5 นาที |
| รายจ่ายลด balance และบัญชีอื่นไม่เปลี่ยน | [HTTP/PostgreSQL integration](../../apps/backend/internal/ledger/adapter/postgres/expense_create_repository_http_integration_test.go) | ผ่าน: 1,150.75 − 250.25 = 900.50 บาท; replay ID เดิมไม่ลดซ้ำ, บัญชี Wallet คง 777.00 บาทและยังไม่ถูกใช้; recent view มี source label และ destination null |
| ยอดติดลบและ signed int64 boundaries | [Balance integration](../../apps/backend/internal/ledger/adapter/postgres/expense_create_repository_balance_integration_test.go), [repository integration](../../apps/backend/internal/ledger/adapter/postgres/expense_create_repository_integration_test.go) | ผ่าน; รายจ่ายจากบัญชียอดติดลบยัง valid, underflow/overflow ทุก cumulative instant รวม future/backdated/same-time entries ถูกตรวจด้วย numeric และ failure ไม่ทิ้ง claim/markers/Transaction |
| Atomic mutation, commit failure และ waiter takeover | Repository integration และ application failure tests | ผ่าน; rollback ทุก stage รวม deferred-trigger commit failure, claim ที่ rollback กลับมาใช้ได้ และ waiting request รับช่วงต่อได้ |
| Same-key replay/conflict และ fresh locked state | Repository integration | ผ่าน; concurrent same-key/payload มีรายการเดียว, payload ต่างคืน conflict, different keys ไม่สูญเสีย mutation, usage markers ตั้งครั้งเดียว, อ่าน tracking/archive state ล่าสุดหลังรอ lock และ replay ไม่ล็อก archived references |
| Scope แยกตาม operation และ lock ร่วมกับ Income | [Income/Expense concurrency integration](../../apps/backend/internal/ledger/adapter/postgres/expense_income_concurrency_integration_test.go), [Income hash regression](../../apps/backend/internal/ledger/application/income_create_service_test.go) | ผ่าน; key เดียวกันสร้าง Income/Expense คนละ ID โดยรอ Account lock เดียวกัน; replay ทั้งคู่ถูกต้อง และ hash ของ Income เดิมคงเดิม |
| Active expense categories และ ownership | [Category integration](../../apps/backend/internal/ledger/adapter/postgres/expense_categories_integration_test.go), HTTP read/composition tests | ผ่าน; ไม่มีหมวด Income, archived หรือของผู้อื่น, metadata ตรงฐานข้อมูล และ HTTP ใช้ array/empty array |
| Authentication/CSRF, strict JSON, decimal strings และ safe errors/logs | HTTP tests, [route logging tests](../../apps/backend/internal/ledger/adapter/http/expense_create_handler_logging_test.go), [composition integration](../../apps/backend/cmd/api/expense_integration_test.go) | ผ่าน; ปฏิเสธ unprotected requests/unknown owner/destination fields, oversized body และ malformed amount/key; session ถูก revoke ใช้ mutation/replay/read ต่อไม่ได้; ไม่เปิดเผย owner/key/token/note/SQL errors |
| Account usage guards และ Income regression | HTTP/PostgreSQL integration กับ Income tests เดิม | ผ่าน; ล็อก opening balance/tracking date หลังใช้บัญชี ยังแก้ชื่อ/ประเภทได้ และ update/conflict snapshot มียอด Expense ที่ถูกต้อง |

## ผล checks รวม

รัน `bash infra/app.sh check --database` ผ่าน Git Bash บน Windows หลัง refactor ผ่านครบ Go formatting/vet/unit+PostgreSQL integration/API+migrator builds, generated contract drift, Vitest **213/213 ใน 43 files**, ESLint และ Next.js production TypeScript/standalone build ผลบันทึกใน [Local Development](../../infra/README.md#ft-11a-expense-backendapi-และ-generated-contracts--30-กันยายน-2026) โดยใช้ PostgreSQL จริงและ isolated schemas ตาม fixtures เดิม

## ข้อจำกัดและงานต่อ

ยังไม่ได้รัน Linux/race, GitHub Actions, HTTPS Preview browser E2E, Safari/อุปกรณ์จริง หรือ deploy production ในงานนี้ เครื่อง Windows มี `CGO_ENABLED=0` และไม่มี `gcc` จึงยังไม่ยืนยัน race check ไม่ใช้ CI ของ FT-10 แทนผลตรวจ source รอบนี้

Expense UI/Mobile, negative-balance warning, จำบัญชีล่าสุด และจัดหมวดที่ใช้บ่อยอยู่ [FT-11B / PAR-170](https://linear.app/parinyadagon/issue/PAR-170); full-stack validation และเจ้าของตรวจรับรวมอยู่ [FT-11C / PAR-171](https://linear.app/parinyadagon/issue/PAR-171) ไม่ถือว่า checklist หรือ backend tests ที่ผ่านเป็นผลตรวจรับ UI
