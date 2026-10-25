# FT-18A Account lifecycle Backend validation

งาน [PAR-236](https://linear.app/parinyadagon/issue/PAR-236) บน branch `codex/ft18a-account-lifecycle` เพิ่ม Archive, Unarchive, Delete, archived metadata และ management reads ฝั่ง Backend ตาม [PRD](prd-thai.md), [workflow](workflows/05-account-lifecycle/README.md) และ [API contract](../../apps/backend/README.md#account-lifecycle-และ-management-reads-ft-18a) ไม่มี schema migration ใหม่ ไม่มี UI lifecycle ของ FT-18B และไม่ใช่การตรวจรับผลรวม FT-18C

## ขอบเขตและผลตรวจ local

ผลตรวจวันที่ 25 ตุลาคม 2026 ใช้ PostgreSQL Dev ที่แยก runtime/migrator roles และ isolated schema ต่อ fixture โดยไม่ล้างข้อมูลผู้ใช้ หลักฐานที่คัดและ redact แล้วอยู่ใน Resources ของ [PAR-236](https://linear.app/parinyadagon/issue/PAR-236) ชื่อ `par-236-validation-20261025.zip` ดาวน์โหลดกลับและตรวจ SHA-256 กับ manifest ครบ 62 entries แล้ว ใช้ issue นี้ดู PR, commit, สถานะส่งตรวจ และ final audit ล่าสุด เอกสารนี้ไม่ใช้ local artifact path หรือ signed URL เป็นลิงก์หลักฐาน

| Check | ผลที่รันแล้ว |
|---|---|
| `go test -count=1 -json ./internal/ledger/domain ./internal/ledger/application ./internal/ledger/adapter/http/...` จาก Backend | ผ่าน 4 packages, 146 top-level tests, 524 test/subtest entries ไม่มี fail/skip |
| `go test -count=1 -json -run 'TestAccountLifecycle\|TestMigrations' ./internal/ledger/adapter/postgres ./internal/platform/migrations` พร้อม TEST database environment ตาม infra | ผ่าน 64 lifecycle test/subtest entries และ migration/grants 1 entry รวม 65 ไม่มี fail/skip |
| `go vet ./internal/ledger/... ./internal/platform/migrations ./internal/platform/httpapi` และ `go run ./cmd/archcheck` | ผ่านทั้งคู่ |
| `bash infra/app.sh generate-contracts` จาก Git Bash | ผ่านจริง 86 artifacts verified รวม managed roots ทั้งสี่ |
| `node apps/backend/test/account_lifecycle_contract_check.mjs` | ผ่าน 74 assertions บน generated standalone validators รวม legacy AccountSummary compatibility |
| Python syntax และ `account_lifecycle_https_check.py --help` | ผ่าน การอ่าน help ไม่ได้ส่ง HTTPS requests |
| `bash infra/app.sh check --database` จาก Git Bash | ผ่าน exit 0 รวม Backend formatting/vet/unit/real PostgreSQL/build, drift 86 artifacts, Frontend lint/typecheck, static 175 tests, runtime 3,389 tests ใน 109 files และ Next.js production/standalone build |
| `bash infra/app.sh preview`, `cert-export` และ `smoke --mode preview` | ผ่าน exit 0 พร้อม verified TLS, assets, liveness/readiness, routing และ error envelope |
| Actual HTTPS driver | ผ่าน 19 checks จาก 78 requests พร้อม genuine sessions, CSRF, literal balances, archived history, conflict/recovery และ guarded synthetic cleanup |
| Independent correctness/security และ comment review | ผ่าน ไม่มี P0/P1/P2; แก้ narration comment หนึ่งจุด ใช้ reviewers แยกจากผู้ implement แต่เป็นโมเดล gpt-6.1-sol เดียวกันตาม AGENTS.md |
| Remote CI, Linux/race suite และ physical browser/Safari | ไม่ใช้เป็นหลักฐานผ่านของรอบ local นี้ ดูสถานะ CI จริงที่ PR; งานนี้ตรวจ Backend API ไม่ใช่ UI acceptance |
| FT-18B UI, FT-18C ผลรวมและ owner acceptance | ยังรอ ไม่ใช้ผล agent/CI แทนเจ้าของตรวจรับ |

รอบ PostgreSQL แรกพบ fixtures ที่ตั้ง soft-delete metadata ไม่ครบ Undo constraint และการอ่าน monitoring state ข้าม role ที่ไม่มีสิทธิ์ รอบถัดมาพบ test expectations ของ existing Income/Expense not-found กับ JSON decoder ที่ไม่ตรงระบบเดิม แก้ tests ให้ใช้ valid state และ existing contract โดยไม่เพิ่ม DB monitoring grants หรือเปลี่ยน shared JSON decoder รอบสุดท้ายผ่านครบตามตารางและเก็บ logs ของรอบที่ไม่ผ่าน ส่วน validator check รอบแรกมี expectation เกิน existing JavaScript Date.parse policy จึงตัดข้อนั้นก่อนรันผ่าน

Full check สองรอบแรกไม่ผ่านเพราะ expected inventory ของ generated roots ใน Go และ Frontend ยังขาด managed roots สี่ตัว แก้ทั้งสอง consumer แล้วรัน full check ผ่านครบ ไม่เปลี่ยน timeout หรือข้าม failing suite รอบ HTTPS แรกไม่ผ่านเพราะ driver คาดว่า archived-reference markers ต้องคงเดิม แก้ให้ตรวจ ledger fields คงเดิมและ markers เปลี่ยนตามบัญชีที่ archive แล้วรันจริงผ่าน เก็บผลไม่ผ่านไว้ใน archive ด้วย

ไฟล์หลักฐานใน archive ได้แก่ `runs/ft18a-pg-final-complete-rerun.log` สำหรับ 65 PostgreSQL entries, `runs/ft18a-unit-final.jsonl` สำหรับ Domain/application/HTTP, `runs/ft18a-full-check-complete.log` และ `.exit.txt` สำหรับ aggregate, `runs/ft18a-https.json` สำหรับ HTTPS receipts/literal balances และ `runs/ft18a-build-binding.json` สำหรับ local source/image binding ส่วน independent reports อยู่ใน `reviews/` แต่ละไฟล์มี hash ใน `manifest.json`

## ผลตาม Test cases ทั้ง 13 กลุ่ม

Tests อยู่ใน [Domain lifecycle](../../apps/backend/internal/ledger/domain/account_lifecycle_test.go), [PostgreSQL lifecycle](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_repository_integration_test.go), [HTTP/PostgreSQL fixture](../../apps/backend/internal/ledger/adapter/postgres/reconciliation_http_integration_test.go), [migration/grants](../../apps/backend/internal/platform/migrations/runner_integration_test.go) และ [schema contract](../../apps/backend/internal/ledger/adapter/http/contracts/account_lifecycle_schema_test.go) โดย expected money เป็น integer literals แยกจาก production calculator

| ข้อ | สิ่งที่ตรวจและหลักฐาน source | ผล local |
|---|---|---|
| 1 | `RoundTripConflictRenameAndPermanentUsage`, Domain transitions ตรวจ Archive/Unarchive, version, opening/date, literal balance และ exact persisted transaction JSON ก่อน/หลัง lifecycle | ผ่าน local |
| 2 | `DeleteOwnershipReferencesOverflow`, RoundTrip และ `ArchivedHistoryAllTypesAndOriginalReferenceSet` ตรวจ virgin delete, retained future/soft-delete refs, moved/purged permanent marker และ archived virgin delete | ผ่าน |
| 3 | RoundTrip ตรวจ used name/type, opening/date guards หลัง Archive/Unarchive และหลัง purge; Domain ตรวจ pure transition preservation | ผ่าน |
| 4 | RoundTrip และ `ConcurrentNameRecovery` ตรวจ normalized active-name collision, archived-name reuse, rollback version และ archived metadata rename ก่อน Unarchive | ผ่าน |
| 5 | `HTTPStrictContractsOwnershipAndRecovery`, `HTTPGlobalCSRFAndOriginGuards`, Domain overflow และ DeleteOwnership ตรวจ missing/foreign, unknown fields, malformed/missing money, CSRF/Origin, stale representation, stale precedence และ max-version no-op | ผ่าน |
| 6 | `LastActiveConcurrent` ตรวจ actor lock barrier สำหรับ Archive/Archive, Archive/Delete, Delete/Delete และ single last-active guards | ผ่าน |
| 7 | `ConcurrentNameRecovery` ใช้ distinct actors และ `pg_blocking_pids` ยืนยัน Unarchive/Unarchive และ Unarchive/Create ชื่อเดียวกันก่อนปล่อย winner commit มีหนึ่ง success/หนึ่ง duplicate โดย loser ไม่เปลี่ยน version | ผ่าน |
| 8 | `LedgerWriterFirstFreshBalance` ครบ Income, Expense, Transfer, edit, move, Delete, Undo, Reconciliation; `FiniteCutoffAfterWaitAndResponseReuse` ตรวจเวลาผ่านและ cutoff response คงเดิม แม้ Account.version เท่าเดิม | ผ่าน |
| 9 | `WinsAgainstLedgerWriters`, `FirstUseDeleteBothOrders`, writer-first matrix และ `FreshMembershipAfterOwnerFence` ใช้ distinct actor waits ตรวจทั้ง lifecycle/ledger ชนะ, new reference rejection, historical mutation success และบัญชี ID ต่ำที่ Unarchive ก่อน waiter ได้ fence ไม่มี timeout/deadlock/partial write | ผ่าน |
| 10 | `RollbackAndReadBeforeRetry` ตรวจ SQL write แล้ว fault, postwrite snapshot fault และ actual deferred-commit trigger failure ใน PostgreSQL ตรวจ state/version/ledger rollback จากนั้นอ่านล่าสุดก่อน retry และ stale intent/no-op ไม่เพิ่ม mutation ซ้ำ | ผ่าน |
| 11 | `ReadSnapshotAndArchivedVirginDelete` และ HTTP ตรวจ owner/empty snapshot, active/archived balances, future/deleted/pre-tracking exclusion, legacy eight-field active-only API; archived history test ตรวจ Income/Expense form preferences ไม่เลือก archived | ผ่าน local |
| 12 | `ArchivedHistoryAllTypesAndOriginalReferenceSet` ตรวจ Income/Expense edit, Transfer original role swap, active move และห้ามกลับไปเลือก archived reference ใหม่ รวม Delete/Undo ทั้งสี่ประเภทและ archived Adjustment reason-only ด้วย literal balance oracle | ผ่าน |
| 13 | `TestMigrationsAndRuntimePrivileges` provision concurrent/repeated Up แล้ว runtime DELETE accounts ได้จริงและ DDL/TRUNCATE ยังถูกปฏิเสธ; generate pipeline, schema test และ standalone 74 assertions ตรวจ contract/error representation โดยคง legacy acceptance | ผ่าน |

ชื่อ tests ที่ย่อในตารางอยู่ภายใต้ prefix `TestAccountLifecycle` ส่วน HTTP request guards ผ่าน middleware และ PostgreSQL effects จริง ไม่มี mock เป็นหลักฐานของ SQL semantics Fault wrappers เรียก repository SQL จริงก่อนคืน error และ deferred commit fault เกิดที่ PostgreSQL COMMIT

## Contract สำหรับ FT-18B

ใช้ [Backend API contract](../../apps/backend/README.md#account-lifecycle-และ-management-reads-ft-18a) เป็น reference ของ fields และ status codes Archive ส่งยอดที่ผู้ใช้ยืนยันทุกครั้งรวมศูนย์ `balance_changed` อาจคืน currentVersion เดิม ต้องแสดง snapshot ล่าสุดให้ผู้ใช้ตัดสินใจใหม่ Unarchive ชื่อชนแก้ได้ผ่าน archived-metadata ที่รับเฉพาะ version/name/type

Stale version ตรวจมาก่อน desired state เสมอ Current-version Archive ที่ archived/Unarchive ที่ active คืน snapshot โดยไม่เขียน แม้ version เต็ม เมื่อ network outcome ไม่แน่ชัดให้อ่าน management ล่าสุดและเก็บ intent เดิมเพื่อให้ผู้ใช้ตัดสินใจ ไม่ auto-resubmit ด้วย version หรือยอดใหม่ Delete ซ้ำหลัง absent เป็น 404 ไม่มี receipt journal

## Driver สำหรับ actual HTTPS

[account_lifecycle_https_check.py](../../apps/backend/test/account_lifecycle_https_check.py) ใช้ Client เดียวกับ reconciliation proof ที่มี verified TLS และ Caddy CA ตรวจ local Compose owner ของ API/database ก่อนทำงานและก่อน cleanup สร้างชื่อ `par236_` แบบสุ่มและตรวจ UUID/username/email ทุกครั้งก่อนลบเฉพาะ synthetic fixtures ของรอบนั้น ตัวเลือก clone ใช้หนึ่ง signup จริงแล้วคัด hash เฉพาะไปยัง foreign synthetic identity และ login จริง ไม่ reset counters หรือปิด rate limiting

Driver บันทึก source commit, clean/dirty flag, hash ของ input sources/contracts, container/image IDs, receipts ที่ไม่มี session/CSRF/password/Undo token และ literal balances/state/versions/history/ownership ไม่อ้างว่า source commit เพียงอย่างเดียวยืนยัน image ที่ build แล้ว Coordinator ต้องจบ `check --database` ก่อนสร้าง Preview เพราะคำสั่ง check อาจ recreate Caddy

```bash
python apps/backend/test/account_lifecycle_https_check.py --ca infra/.state/caddy-root.crt --report .audit/ft18a-https.json --clone-auth-fixture
```

รันคำสั่งนี้กับ Preview ที่ build จาก worktree จริงแล้วผ่าน 78 requests รายงานบันทึกยอดตั้งต้น A=1000/B=200, หลัง Income/Expense/Transfer A=1125/B=450, หลัง Reconciliation และ Archive A=1000/B=450 และหลังแก้ Expense A=950/B=450 การ Delete/Undo ทั้งสี่ประเภทคืนยอดตาม literal oracle ทุกครั้ง

ตรวจ API Docker COPY inputs 321 files ก่อน build และหลัง HTTPS ได้ hash เดียวกัน พร้อมจับคู่ image ID ของ container กับ manifest ใน official Preview build log และตรวจ Compose working directory เป็น worktree นี้ การปรับ driver assertion เกิดเฉพาะ `test/` ซึ่งไม่ได้ COPY เข้า API image จึงเก็บ broader source hash ใหม่ก่อน HTTPS แล้วตรวจซ้ำหลังจบ นี่เป็นหลักฐาน local build binding ไม่ใช่ remote CI attestation

## เกณฑ์ตรวจรับทั้งห้าข้อ

| ข้อ | สถานะปัจจุบัน |
|---|---|
| 1 API/read/lifecycle/ownership/version/uniqueness/last-active/permanent usage | ผ่านทั้ง 13 กลุ่ม, aggregate และ independent review ตามหลักฐานข้างต้น |
| 2 Domain/HTTP/real PostgreSQL/conflict/rollback/concurrency/grants และ independent balances | ผ่าน 524 focused test/subtest entries, 65 real PostgreSQL entries และ 78 HTTPS requests พร้อม literal money oracle |
| 3 Fresh confirmation, archived rename, repeated request และ unknown outcome | ผ่าน contract/source tests และ HTTPS lost-body/latest-read, stale/no-op, balance_changed และ rename/retry จริง |
| 4 Generated output และ implementation docs | ผ่าน regenerate/drift 86 artifacts และ standalone validators 74 assertions เอกสารแยก A ออกจาก B/C ชัดเจน |
| 5 PR/branch/commit/accessible evidence และ In Review | หลักฐาน Resources ดาวน์โหลดกลับและตรวจ hash แล้ว ดู final commit/PR และ checklist ส่ง In Review ที่ PAR-236 โดยไม่ merge หรือปิด parent |
