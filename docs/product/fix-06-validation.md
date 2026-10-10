# FIX-06 Platform/Auth safe diagnostics validation

## ขอบเขตและสถานะ

[PAR-208](https://linear.app/parinyadagon/issue/PAR-208) เพิ่ม internal classification/operation และ consumer ใน HTTP middleware, Auth PostgreSQL และ Platform health/PostgreSQL/migrations โดยอ้างอิง [PRD AUTH-13 และส่วน 13.5–13.6, 16](prd-thai.md), [Backend architecture](../architecture/backend-architecture.md) และ [Backend README](../../apps/backend/README.md)

Implementation ใน branch `codex/par-208-safe-diagnostics` ตรวจบน `main` commit `417a687` ณ 10 ตุลาคม 2026 แล้ว rebase ไป `1472ab6` ซึ่งเพิ่ม FIX-04 เฉพาะ Frontend/docs โดย Backend ไม่เปลี่ยน Full Backend checks กับ PostgreSQL 18.6 และ generated-contract drift ผ่านแล้ว Owner review ยังไม่ยืนยัน และยังไม่ปิด Task หรือ parent PAR-201 ตารางนี้บันทึกหลักฐานที่รันจริง ไม่แทนการตรวจรับของเจ้าของ

## พฤติกรรมที่เพิ่ม

- Error wrapper ใช้ numeric operation จาก registry ปิดและเก็บ cause ภายใน `errors.Is/As` ยังคงตรวจ context/typed driver cause ได้ `Error()`, `fmt` และ `slog` ไม่แสดง cause
- `Inspect` คืน summary ที่มีเฉพาะ safe operation/category ไม่ถือ cause และเดิน single/multi unwrap สูงสุด 64 nodes โดยไม่เรียก raw `Error()` รองรับ cycles, non-comparable errors และ wide joins Operation ที่ไม่รู้จักใช้ `unknown`
- `http_request` เพิ่ม `diagnostic.operation` กับ `diagnostic.category` เมื่อเป็น internal/readiness failure Panic ใช้ marker `http.panic`/`panic` และทิ้ง payload ไม่มี SQLSTATE ใน log Public DTOs, status/code/field errors และ request ID ยังเป็น contract เดิม
- Auth PostgreSQL wrap หลัง business mappings และแยก `RowsAffected` failure ออกจาก count mismatch โดยรักษา SQL, isolation, ownership, transaction/event writes และ error precedence Auth application ไม่เปลี่ยน
- API startup กับ migration CLI ใช้ safe summary Ledger, idempotency และ workers ของ FIX-07 อยู่นอกขอบเขต

## หลักฐานตาม Test cases

| Test case | หลักฐานที่รัน | ผล |
|---|---|---|
| Database timeout/cancellation/connection | `TestFIX06RepositoryPreservesRealPostgresFailures` ใช้ PostgreSQL 18.6, `ACCESS EXCLUSIVE` lock ที่ sessions, canceled context และ pgx connection refused จริง ตรวจ cause ด้วย `errors.Is/As` และ exact operation/category; `TestFIX06HTTPDatabaseContextFailures` ใช้ `newAPIHandler` กับ TCP HTTP จริงสำหรับ timeout/canceled; `TestFIX06HTTPDatabaseConnectionFailure` ตรวจ pgx connection refused ผ่าน readiness/session HTTP | ผ่าน |
| HTTP error/request ID/public contract | `TestFIX06HTTPDiagnosticsOverTCP` และ Auth composition tests ตรวจ header/body/log request ID, status/code/fieldErrors, one request log และ committed 202 ที่ไม่เขียน body ซ้ำ | ผ่าน |
| Panic ที่มี secret | TCP handler panic ด้วย secret marker ตรวจ 500 `INTERNAL_ERROR`, `http.panic`/`panic` และไม่มี payload ใน body/log; panic หลังส่ง 202 คง `accepted` และมี marker เดิม | ผ่าน |
| Driver credentials/token/query details | HTTP tests ใช้ hostile `PgError` และ PostgreSQL trigger `RAISE EXCEPTION` ที่มี secret ใน message/detail/hint; cause formatting tests ตรวจ `Error()`, `%s`, `%v`, `%+v`, `%#v`, `%q` และ slog ไม่มี secret | ผ่าน |
| Auth validation/ownership/rate limit/events | `TestFIX06AuthValidationOwnershipAndRateLimitOverTCP` ตรวจ 401/422/429, password field error, Retry-After, inactive cookie clearing และ event metadata `{}`; `TestFIX06AuthFaultsOverTCPAndPostgres` ตรวจ event-write failure ยัง 500 แทน original 422/401, reservation rollback, signup session/commit rollback และ retry ที่ commit พร้อม event | ผ่าน |
| Success logs/route allowlist | `TestFIX06SuccessfulRouteAllowlistOverTCP` ตรวจทุก 22 allowlisted templates และ registered/unregistered fallback, exact success/public log fields, request ID/status/duration และไม่มี URL/query/identifier markers | ผ่าน |
| Safe classifier/summary | Unit tests ตรวจ malformed SQLSTATE ที่ใช้เป็น category evidence ไม่ถูกเผย, hostile `Error()` ที่ panic, immutable summary หลังเปลี่ยน cause, bounded mixed single/multi unwrap และ unknown numeric operation; network failure ของ HTTP ไม่มี database evidence ยังคงเป็น `internal` | ผ่าน focused/regression |
| Migration/config consumer | `TestFIX06MigrationFailureOutputUsesSafeDiagnostics` เรียก CLI `run` กับ connection refused และ `writeFailure` ตรวจ safe stderr diagnostic; config parse cause มี summary `configuration` และไม่เผย DSN | ผ่าน |

TCP tests ใช้ `httptest.NewServer` และ HTTP client ที่ต่อ listener จริง ผลรอบสุดท้ายใช้ task-owned PostgreSQL `18.6-bookworm` ตาม [Compose](../../infra/compose.yaml) port 55408 และ schema fixture ที่สร้าง/ลบแยกต่อ test Runtime role แยกจาก migration role ไม่มีการแก้ shared container หรือเก็บ credentials ในเอกสาร Ledger route test ตรวจ exact diagnostic สำหรับ 500 และยังตรวจ exact fields เดิมพร้อม privacy assertions สำหรับ success/business errors ไม่เปลี่ยน Ledger production code

## Commands และผล checks

จาก `apps/backend` หลัง inject `TEST_MIGRATION_DATABASE_URL`, `TEST_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE` ตาม [Local Development](../../infra/README.md):

```powershell
go test -count=1 -v -run 'FIX06|TestSafeFailure|TestInspect' ./internal/platform/diagnostics ./internal/platform/httpapi ./internal/auth/adapter/postgres ./cmd/api ./cmd/migrate
```

Focused command ผ่าน ไม่มี fail/skip หลักฐาน local อยู่ใน `.audit/par-208-focused.txt` ผลรอบสุดท้ายใช้ Backend commands ของ `infra/app.sh check` กับ database environment แยกตาม README แทนการเปิด Dev infrastructure ที่มี shared ports อยู่แล้ว

| การตรวจรอบสุดท้าย | ผลและหลักฐาน |
|---|---|
| `gofmt -l cmd internal migrations tools/cmd` | ผ่าน ไม่มีไฟล์ที่ต้องจัดรูปแบบ |
| `go run ./cmd/archcheck` | ผ่าน Auth application, adapter และ Platform boundaries |
| `go -C tools vet ./cmd/deprecatedcheck` และ `go -C tools test -count=1 ./cmd/deprecatedcheck` | ผ่าน |
| Build `deprecatedcheck` แล้วรัน `-checks=SA1019,DEPR1001,DEPR1002 -show-ignored -fail=all` กับ Backend `./...` และ tools `./cmd/...` | ผ่าน |
| `go vet ./...` | ผ่าน |
| `go test -json -count=1 ./...` พร้อม PostgreSQL 18.6/runtime role | ผ่าน 352 top-level tests, 1,122 tests รวม subtests, fail 0, skip 0; `.audit/par-208-backend-tests.jsonl` และ `.audit/par-208-backend-summary.txt` |
| `go build -trimpath -o bin/api.exe ./cmd/api` และ `go build -trimpath -o bin/migrate.exe ./cmd/migrate` | ผ่าน |
| `bash infra/app.sh generate-contracts` ผ่าน Git Bash | ผ่าน SHA256 ของ Platform/Auth/Ledger TypeScript ทั้ง 3 ไฟล์ตรงกับก่อน generate ไม่มี generated diff |
| เปิด TCP listener แล้วใช้ HTTP client รัน probe ซ้ำ | `auth_cancel_cause_preserved=true`, `panic_http_status=500`, `diagnostic_marker_present=true`, `secret_leaked=false`; `.audit/par-208-runtime-probe.txt` |
| เรียก `bin/migrate.exe up` กับ connection refused และ `bin/api.exe` กับ invalid PostgreSQL configuration | ทั้งคู่ exit 1 ตาม failure contract เดิม มี safe operation/category และไม่มี secret markers; `.audit/par-208-cli-probe.txt` |
| อ่าน Markdown, relative links และ `git diff --check` | ผ่าน 166 relative file targets ในเอกสาร 3 ไฟล์ ไม่มี missing target หลัง rebase/index reconciliation |
| Independent correctness และ comment review | reviewer แยกจากผู้ทำ implementation ใช้ `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS.md; ไม่พบ must-fix correctness/security, ลบ comments ที่ซ้ำ code 7 บรรทัด ไม่มี workaround/suppression ที่ต้องแก้ |

รอบทดลองแรกใช้ PostgreSQL 17.11 ที่ไม่ตรง Compose ทำให้ migration test เดิมได้ SQLSTATE `23503` แทน `23001` รัน test เดียวกันบน `main` ที่ไม่แก้ไขก็ล้มเหลว 5/5 รอบ หลังเปลี่ยน fixture เป็น 18.6 ตาม repository baseline ผ่าน 5/5 และ full suite ผ่านโดยไม่แก้ migrations หรือ assertion ของ SQLSTATE หลักฐาน `.audit/par-208-main-postgres17.txt` และ `.audit/par-208-main-postgres18.txt` Full suite รอบแรกบน 18.6 พบ log assertion เก่าของ Ledger ไม่รองรับ field ใหม่ จึงปรับให้ตรวจ diagnostic แบบ exact ไม่ข้าม test ผลผ่านด้านบนเป็นรอบหลังแก้แล้ว

Baseline ก่อนเพิ่ม diagnostics ได้ `auth_cancel_cause_preserved=false`, `diagnostic_marker_present=false` และ `secret_leaked=false` Probe หลังแก้ได้ผลด้านบน ตัวอย่างผลจริง request ID `BG3IYBXEH4VTYW2VMGOQH4N37M` ตรงกันทั้ง header, response และ log:

```json
{"code":"INTERNAL_ERROR","message":"Internal Server Error","fieldErrors":{},"requestId":"BG3IYBXEH4VTYW2VMGOQH4N37M"}
{"time":"2026-10-10T23:49:41.5479504+07:00","level":"INFO","msg":"http_request","requestId":"BG3IYBXEH4VTYW2VMGOQH4N37M","route":"unmatched","status":500,"durationMs":0,"diagnostic":{"operation":"http.panic","category":"panic"}}
```

## เกณฑ์ตรวจรับและวิธีส่งมอบ

| ข้อกำหนดของ PAR-208 | ผลตรวจ |
|---|---|
| ส่งมอบ classification/operation พร้อม HTTP/Auth consumers และ meaningful regression tests | ผ่าน Test cases ทั้ง 6 ข้อและ full Backend suite ด้านบน |
| Implementation, tests, generated output ที่ได้รับผล และ docs ครบ logical change ใน PR เดียว | ผ่าน source/tests/Backend README/validation/index อยู่ใน change เดียว Generated output ไม่เปลี่ยนหลังรัน generator |
| Checks ตาม implementation/infrastructure README พร้อมสถานะและหลักฐาน | ผ่านตามตาราง commands ด้านบน ไม่มี test ถูกข้ามใน full Backend suite |
| Owner review ยืนยันผลและ limitations ก่อนปิด Task/parent | รอเจ้าของยืนยัน ไม่ปิด PAR-208 หรือ PAR-201 จากผลอัตโนมัติ |
| หนึ่ง Task ต่อหนึ่ง PR เข้า main | จัดส่งบน branch นี้เป็น PR เดียว อ้างอิง FIX-06/PAR-208 และหยุดก่อน merge |
| อ่าน source/README และรักษา application/adapter boundaries, ownership, transaction semantics | ผ่าน architecture gate และ PostgreSQL rollback/retry/concurrency regression tests Auth application/SQL ไม่เปลี่ยน |
| Workflow README/Mermaid/styled HTML เปลี่ยนพร้อม behavior | ไม่ได้รับผล ไม่เปลี่ยน workflow/business behavior |
| Generated contracts เปลี่ยนผ่าน source/generator เท่านั้น | ผ่าน generator จริงและไม่มี drift แก้เฉพาะ generator config เพื่อ exclude test file ใหม่ |
| ไม่ dump raw driver/panic/finance/request data และไม่เปลี่ยน API error contract | ผ่าน hostile error/TCP/PostgreSQL tests และ binary probes |

## ข้อจำกัดและ checklist เจ้าของ

- Wrapper เก็บ raw cause ภายในเพื่อให้ตรวจด้วย Go error APIs ได้ Consumer ต้อง serialize safe summary เท่านั้น การเดิน cause เกิน 64 nodes อาจไม่พบเหตุที่อยู่ลึกกว่า budget
- ไม่มีการ log SQLSTATE, panic stack/payload หรือ suppressed original Auth business error หลัง security-event recording ล้มเหลว รักษา recording error precedence เดิม
- HTTP allowlist matrix ใช้ test handlers เพื่อพิสูจน์ logging contract ทุก template ส่วน Auth fault matrix ใช้ `newAPIHandler`, application/adapters และ PostgreSQL จริง
- ไม่ได้รัน browser/UI, production deployment หรือ Linux/race ใน local validation นี้ Frontend และ workflow/business rules ไม่เปลี่ยน GitHub CI เป็นผลแยกจาก local checks และไม่อ้างว่าผ่านก่อนมีผลจริง

- [ ] เจ้าของตรวจว่า request ID ตาม diagnostic ที่จำเป็นได้โดยไม่มีข้อมูลอ่อนไหว
- [ ] เจ้าของยืนยัน public Auth behavior, failure/retry และข้อจำกัดที่บันทึกไว้
- [x] บันทึก full Backend checks, generated-contract drift และ independent review รอบสุดท้าย
- [ ] เจ้าของยืนยันการตรวจรับก่อนปิด PAR-208; PAR-201 รอการตรวจรับผลรวม
