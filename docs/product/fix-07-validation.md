# FIX-07 Ledger/Idempotency/worker safe diagnostics validation

## ขอบเขตและสถานะ

[FIX-07 / PAR-209](https://linear.app/parinyadagon/issue/PAR-209) เชื่อม diagnostic contract ของ [FIX-06](fix-06-validation.md) เข้ากับ Ledger/PostgreSQL, Platform Idempotency และ financial cleanup worker อ้างอิง [PRD ส่วน 13 และ 16](prd-thai.md), [Backend architecture](../architecture/backend-architecture.md) และ [operations workflow](../architecture/diagrams/16-operations/README.md)

ตรวจบน branch `codex/par-209-safe-ledger-diagnostics` จาก `main` commit `adb0b69` ซึ่งรวม FIX-06 ที่เจ้าของตรวจรับและ merge แล้ว วันที่ 11 ตุลาคม 2026 ตามเวลา Asia/Bangkok FIX-07 ไม่มี comments ณ รอบอ่าน issue อ่าน description/comments ของ FIX-06, FIX-05 และ parent PAR-201 พร้อม dependencies แล้ว

ผลอัตโนมัติด้านล่างแยกจาก owner acceptance ยังไม่ปิด PAR-209 หรือ PAR-201 และหยุดก่อน merge PR

## พฤติกรรมที่ส่งมอบ

- SQL failure branches ใช้ fixed operation registry และเก็บ original cause ให้ `errors.Is/As` ตรวจได้ `Error()`, formatting และ `slog` ของ wrapper ใช้ข้อมูลที่ปลอดภัย
- `Inspect` คง budget 64 nodes และ summary ที่มีเพียง `operation`/`category` เพิ่ม `deadlock`, `lock_unavailable` และ `query_canceled` Typed evidence มี priority ตายตัว จึงไม่ขึ้นกับลำดับ joined causes ภายใน budget
- PostgreSQL `57014` เพียงอย่างเดียวใช้ `query_canceled` ทั้ง statement timeout และ operator cancellation `timeout`/`canceled` ต้องมี context หรือ network evidence ไม่อ่านข้อความ driver เพื่อเดาสาเหตุ
- Worker เพิ่ม safe summary ใน `transaction_cleanup_failed` รอบแรก, ticker retry, timeout 5 วินาที, batch 500 และ shutdown cancel/join คงเดิม
- Missing replay เก็บ `sql.ErrNoRows` ด้วย internal unavailable operation Malformed hash/count invariants ใช้ nil cause ส่วน Edit/Delete/Restore count ไม่เท่ากับหนึ่งยังคืน `false,nil`

Application/Domain และ public DTOs ไม่เปลี่ยน Business mappings ตัดสินก่อน wrap Callback errors และ deferred best-effort rollback คงเดิม เลือก explicit failure branches แทน DB decorator เพื่อให้ผู้ดูแลเห็น operation และ business mapping ใน adapter เดียว

## ผลตาม Test cases ทั้งหกข้อ

| ข้อกำหนด | หลักฐานจากการรันจริง | ผล |
|---|---|---|
| Begin/query/write/commit failure ระบุ operation/category | `TestFIX07BeginQueryAndCallbackBoundaries` ใช้ canceled begin, missing-table query/schema; `TestFIX07IncomeDriverCauseSurvivesRollback` ใช้ INSERT trigger; `TestFIX07DeferredCommitAndIdempotencyFaultsAreAtomic` ใช้ deferred constraint trigger ที่ COMMIT ตรวจ original `PgError`, exact operation/category และไม่มี successful result | ผ่าน |
| Deadlock/timeout/cancellation แยกได้โดยไม่เผย SQL parameters | `TestFIX07ActualIdempotencyDeadlockPreservesVictimCause` สร้าง inverted claims บนสอง PostgreSQL transactions เกิด `40P01/deadlock`; `TestFIX07HeldAccountLockContextCauses` ตรวจ context deadline/cancel; `TestFIX07ServerLockTimeoutAndQueryCancellation` ตรวจ `55P03/lock_unavailable` และ `57014/query_canceled` จาก statement timeout กับ `pg_cancel_backend` | ผ่าน |
| Claim/read/complete เก็บ cause และ replay/conflict คงเดิม | Claim/Complete trigger faults, Read permission fault `42501`, missing table `42P01` และ missing replay `sql.ErrNoRows`; `TestFIX07ReplayReadDriverFaultThenSameKeyRetry` ให้ Claim loser ผ่านก่อน Read ล้ม ถอน fault แล้ว same-key replay และ changed-payload conflict ผ่าน | ผ่าน |
| Worker failure ตรวจพบและ retry ตาม lifecycle โดยไม่มี token | `TestFIX07RealCleanupWorkerRetriesSafeRepositoryFailure` ใช้ repository จริงกับ expired transaction และ DELETE fault trigger พบ safe failure log ถอน triggerแล้ว ticker ลบได้หนึ่งรายการ ยกเลิก context แล้ว join สำเร็จ Existing worker test ตรวจ batch 500, recovery, shutdown join และไม่มี SECRET; source/diff ยืนยัน immediate pass, timeout 5 วินาที และ cancellation silence คงเดิม | ผ่าน |
| Rollback/ownership/version conflict/balance-range regression | Full Backend suite รวม Income/Expense rollback และ same-key concurrency, cross-owner reads/writes, concurrent edit/version, lifecycle rollback/expiry/cleanup และ balance underflow/overflow ทุก instant; fault cases ตรวจ financial/idempotency rows และ usage markers ไม่ค้าง | ผ่าน |
| Note/amount/undo token/raw driver ไม่รั่ว | `TestFIX07LedgerFaultPrivacyOverTCPAndPostgres` ตรวจ INSERT/COMMIT/Claim/Complete failures ผ่าน TCP จริง; `TestFIX07UndoCapabilityPrivacyOverTCP` ใช้ token จริง ตรวจ response/log ไม่มี token, note, numeric amount, session/header/query markers หรือ raw driver fields; wrapper formatting และ worker logs ตรวจแยก | ผ่าน |

Tests อยู่ใน [PostgreSQL fault suite](../../apps/backend/internal/ledger/adapter/postgres/diagnostics_integration_test.go), [TCP/worker suite](../../apps/backend/cmd/api/ledger_diagnostics_integration_test.go), [classifier tests](../../apps/backend/internal/platform/diagnostics/diagnostics_test.go) และ [driver seam tests](../../apps/backend/cmd/api/ledger_diagnostics_driver_test.go)

PostgreSQL fixture ใช้ task-owned `postgres:18.6-bookworm` ตาม [Compose](../../infra/compose.yaml) บน localhost port 55409 มี migration/runtime roles แยกกันและ migrations 8 รายการ Tests สร้าง isolated schemas และลบเมื่อจบ ไม่เปลี่ยน shared database ของผู้ใช้ TCP ใช้ `httptest.NewServer`, HTTP client, real session/CSRF และ application/adapters ที่ประกอบจริง

Synthetic `database/sql` driver ใช้เฉพาะหก `RowsAffected` failure branches และสอง schema `Rows.Close` seams ที่ pgx result/zero-row query สร้าง error ไม่ได้ ไม่ใช้หลักฐาน synthetic แทน PostgreSQL fault/retry ข้างต้น

## หลักฐาน HTTP และ worker จริง

จาก focused run `TestFIX07LedgerFaultPrivacyOverTCPAndPostgres/write` ค่า `X-Request-ID` คือ `Y4PAOASFO7XC25HIIUR2RWWFOA` ตรงกับ body/log ด้านล่าง Public status เป็น 500 และ diagnostic มีเพียงสอง fields

```json
{"code":"INTERNAL_ERROR","message":"Internal Server Error","fieldErrors":{},"requestId":"Y4PAOASFO7XC25HIIUR2RWWFOA"}
{"diagnostic":{"category":"database","operation":"ledger.income_insert"},"durationMs":26,"level":"INFO","msg":"http_request","requestId":"Y4PAOASFO7XC25HIIUR2RWWFOA","route":"/api/transactions/income","status":500,"time":"2026-10-11T00:50:35.6435395+07:00"}
```

รอบ worker พบ failure ก่อนถอน fault แล้ว ticker retry สำเร็จ ไม่มี HTTP request ID หรือ financial payload ใน log

```json
{"diagnostic":{"category":"database","operation":"ledger.transaction_cleanup"},"durationMs":4,"level":"ERROR","msg":"transaction_cleanup_failed","time":"2026-10-11T00:50:37.9347597+07:00"}
{"deletedCount":1,"durationMs":6,"level":"INFO","msg":"transaction_cleanup_complete","time":"2026-10-11T00:50:37.9565045+07:00"}
```

## Commands และผลตรวจ

ใช้ Backend commands จาก [implementation README](../../apps/backend/README.md) และ [infrastructure README](../../infra/README.md) หลัง inject `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE` ของ fixture ไม่เก็บ credentials ใน repository

Focused command จาก `apps/backend` ผ่าน 14 top-level tests รวม tests/subtests 42 ข้อ ไม่มี fail/skip

```powershell
go test -json -count=1 -run 'FIX07|FinancialCauseEvidence|ConnectionSQLSTATE' ./internal/ledger/adapter/postgres ./internal/platform/diagnostics ./cmd/api
```

| การตรวจรอบสุดท้าย | ผลและหลักฐาน local |
|---|---|
| `gofmt -l cmd internal migrations tools/cmd` | ผ่าน ไม่มี output |
| `go run ./cmd/archcheck` | ผ่าน application/adapter/Platform boundaries |
| `go -C tools vet ./cmd/deprecatedcheck` และ `go -C tools test -count=1 ./cmd/deprecatedcheck` | ผ่าน |
| Build `deprecatedcheck`; รัน `-checks=SA1019,DEPR1001,DEPR1002 -show-ignored -fail=all` กับ Backend `./...` และ tools `./cmd/...` | ผ่าน |
| `go vet ./...` | ผ่าน |
| `go test -json -count=1 ./...` พร้อม PostgreSQL/runtime role | ผ่าน 366 top-level tests รวม tests/subtests 1,164 ข้อ, fail 0, test skips 0; มี 5 packages ไม่มี test files ซึ่งแยกจาก test skips; `.audit/par-209-backend-tests.jsonl` และ `.audit/par-209-backend-summary.json` |
| `go build -trimpath -o bin/api.exe ./cmd/api` และ `go build -trimpath -o bin/migrate.exe ./cmd/migrate` | ผ่าน |
| `bash infra/app.sh generate-contracts` จาก Git Bash | ผ่าน Platform/Auth/Ledger TypeScript ทั้งสามไฟล์มี SHA-256 ก่อน/หลังตรงกัน ไม่มี generated diff; `.audit/par-209-contracts.txt` |
| SQL literal comparison กับ base และอ่าน production diff | ผ่าน 39 SQL blocks ใน 16 adapter/idempotency files ตรงกัน Arguments, lock order, transaction options และ callback/business branches คงเดิม |
| Markdown, relative links และ `git diff --check` | ผ่าน code fences และ relative targets 174 จุดในเอกสารสามไฟล์ ไม่มี missing target/diff whitespace error |
| Independent correctness/comment review | ผ่าน reviewer แยกจากผู้เขียนไม่พบ must-fix หลังอ่าน production/tests ครบ; comment review คงหนึ่งบรรทัดที่อธิบาย pgx/Go dependency ด้วยหลักฐาน ไม่มี deletion/root-cause flags; `.audit/par-209-correctness-review.md` และ `.audit/par-209-comment-review.md` |

Backend gate log อยู่ใน `.audit/par-209-backend-gates.txt` และ focused evidence อยู่ใน `.audit/par-209-final-focused.jsonl` Audit artifacts เป็น local working evidence Tests ที่ลิงก์ไว้เป็นหลักฐานที่ reviewer รันซ้ำได้

ก่อนแก้ INSERT fault จริงทำให้ `errors.As` หา `PgError` ไม่พบ ผล `driver cause was lost` อยู่ใน `.audit/par-209-red.log` หลังแก้ test เดิมและ full fault/retry matrix ผ่าน Baseline full suite ครั้งแรกมี readiness failure เพราะ public schema ว่าง หลัง migrate 8 รายการ focused readiness ผ่าน ไม่ถือรอบ baseline แรกว่า green

ระหว่างเพิ่ม tests พบ fixture setup ส่ง multiple commands พร้อม bind args ซึ่ง pgx ปฏิเสธ จึงแยก commands อีกสองจุดเป็น count-helper allowlist และการถอน SELECT ทั้งตารางที่ทำให้ Claim ล้มก่อน Read แก้ fixture ให้ตรงจุดโดยไม่เปลี่ยน production SQL ผลผ่านด้านบนเป็นรอบหลังแก้แล้ว

## การแก้ CI หลังเปิด PR

[CI รอบแรกของ PR #43](https://github.com/parinyadagon/finance-tracker/actions/runs/38074222813) ผ่าน Ubuntu checks แต่ integration ล้มที่ `operator_cancel` และ Windows ล้มที่ Income navigation test เดิมด้วย timeout 5 วินาที ผล local ด้านบนเป็นการตรวจครั้งแรกและไม่แทนผล CI

ทดสอบซ้ำบน PostgreSQL 18.6 ด้วย migrator/runtime ที่เป็น `NOSUPERUSER` และไม่มี role membership ระหว่างกัน พบว่า `pg_locks` ตรวจพบ waiter ได้ แต่ migrator เรียก `pg_cancel_backend` ของ runtime แล้วได้ `42501` ก่อน context หมดเวลา Local fixture ครั้งแรกใช้ superuser เป็น migrator จึงไม่พบข้อจำกัดนี้ หลักฐาน red และ typed probe อยู่ใน `.audit/par-209-ci-role-red.txt` กับ `.audit/par-209-ci-role-diagnosis.txt`

แก้ test หนึ่งบรรทัดให้ runtime connection ยกเลิก waiter ของ runtime role เดียวกัน ไม่เพิ่ม database privileges และไม่เปลี่ยน assertions, timeouts หรือ production code คำสั่งด้านล่างผ่านทั้ง `lock_timeout`, `statement_timeout` และ `operator_cancel` ด้วย restricted roles หลักฐานอยู่ใน `.audit/par-209-ci-role-green.txt`

```powershell
go test -count=1 -v ./internal/ledger/adapter/postgres -run '^TestFIX07ServerLockTimeoutAndQueryCancellation$'
```

รัน full Backend suite ใน Linux container `golang:1.27.1-bookworm` ด้วย `CGO_ENABLED=1 go test -race -json -count=1 ./...` บน PostgreSQL และ restricted roles ชุดเดียวกัน ผ่าน 366 top-level tests รวม tests/subtests 1,164 ข้อ, fail 0, test skips 0 และ race reports 0 มี 5 packages ไม่มี test files หลักฐานอยู่ใน `.audit/par-209-ci-linux-race.jsonl` และ `.audit/par-209-ci-linux-race-summary.json`

Independent correctness/comment reviewer ตรวจ caller ใหม่, pool capacity และ assertions แล้วไม่พบ findings หรือ comment deletions ใช้ `gpt-6.1-sol` แยกจากผู้เขียนตาม AGENTS.md จึงไม่มี model diversity หลักฐานอยู่ใน `.audit/par-209-ci-review.md` Formatting, Markdown links และ `git diff --check` ผ่าน

Windows failure อยู่ใน Frontend ที่ไม่มี diff ใน FIX-07 และฐาน `main` ไม่เปลี่ยน จึงตรวจจาก fresh CI build ของ commit ที่แก้ test แทนการเพิ่ม timeout หรือเปลี่ยน Frontend โดยไม่มีหลักฐาน ผล CI รอบใหม่นี้ยังรอการรัน ไม่ถือว่า green จาก focused tests

## เกณฑ์ตรวจรับและวิธีส่งมอบทุกข้อ

| ข้อกำหนดของ FIX-07 | สถานะและหลักฐาน |
|---|---|
| ส่งมอบผลในขอบเขตพร้อม meaningful tests และ regression | ผ่าน Test cases หกข้อด้านบน และ full Backend checks |
| Implementation/tests/generated output ที่ได้รับผล/docs ครบ logical change เดียว | ส่ง source/tests, Backend README, validation และ documentation index ใน commit/PR เดียว Generated contracts ไม่มี drift |
| Checks ที่ตรงขอบเขต พร้อมผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รันและหลักฐาน | บันทึก commands/results ด้านบน ข้อจำกัดที่ยังไม่ได้รันอยู่ด้านล่าง |
| Owner review ยืนยันผลและ limitations ก่อนปิด Task; parent รอผลรวม | **รอเจ้าของยืนยัน** ไม่ปิด PAR-209 หรือ PAR-201 จากผลอัตโนมัติ |
| หนึ่ง Task ต่อหนึ่ง PR เข้า `main` | จัดส่งบน branch นี้เป็น PR เดียว อ้างอิง FIX-07/PAR-209 และหยุดก่อน merge |
| อ่าน source/README และใช้ checks ที่รองรับจริง | ผ่าน Backend gates ที่นำจาก `infra/app.sh checks` และ database fixture ตาม README |
| รักษา application/adapter boundaries, ownership และ transaction semantics | ผ่าน architecture gate, SQL/diff inspection และ PostgreSQL regression ไม่แก้ Application/Domain/migrations |
| เมื่อเปลี่ยน workflow ให้แก้ README/Mermaid/styled HTML พร้อมกัน | ไม่ได้รับผล ไม่มี workflow/business behavior เปลี่ยน จึงไม่แก้ diagrams |
| Generated contracts แก้ผ่าน source/generator เมื่อได้รับผล | ผ่าน generator จริง ไม่มี output เปลี่ยน และไม่แก้ generated files ด้วยมือ |
| ไม่เปลี่ยน lock protocol/replay semantics/finance business rules | ผ่าน unchanged SQL/args/locks และ full regression matrix |

## ข้อจำกัดและ owner checklist

- Raw cause อยู่ภายใน error สำหรับ Go inspection Consumer ต้อง serialize safe Summary เท่านั้น Unwrap ลึก/กว้างเกิน 64 nodes อาจไม่พบ cause ที่อยู่นอก budget
- Server-only `57014` แยก statement timeout จาก operator cancellation ไม่ได้โดยไม่อ่าน driver text จึงรายงาน `query_canceled` ตามหลักฐาน
- PostgreSQL fault matrix ตรวจตัวแทนของ failure stages ไม่ได้ induce ทุก operation ใน registry แยกกัน ไม่สร้าง explicit replay rollback failure ขึ้นมาเพื่ออ้างเป็น PostgreSQL evidence
- Local validation ครั้งแรกไม่ได้รัน Frontend lint/tests/build, browser/HTTPS Preview, full infrastructure `check`, Linux/race หรือ production deployment ผลรอบแก้ CI แยกไว้ด้านบน Scope ไม่แก้ Frontend/API contracts หรือ infrastructure
- Independent reviews ใช้ agent แยกจากผู้เขียน แต่ใช้ `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS.md จึงไม่มี model diversity
- วันที่ใน trail บางแถวแรกใช้ Thai calendar formatting หรือ approximate timestamp มี append-only correction แล้ว ผล tests อ้างอิง machine JSON timestamps และ committed tests

- [ ] เจ้าของตรวจ safe operation/category กับ request ID และ worker failure/retry evidence
- [ ] เจ้าของยืนยัน public behavior, replay/rollback และ limitations ก่อนปิด PAR-209
- [ ] เจ้าของตรวจรับผลรวมของ PAR-201 แยกจาก Task นี้
