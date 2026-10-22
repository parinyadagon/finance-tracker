# FIX-05 — Lifecycle SQL validation

วันที่ตรวจ 10 ตุลาคม 2026 บน branch `codex/par-207-explicit-lifecycle-query` จาก `origin/main` ที่ `7775d7f` สำหรับ [PAR-207 / FIX-05](https://linear.app/parinyadagon/issue/PAR-207/fix-05-แยก-sql-deleteundo-ออกจาก-textual-replacement) ใต้ [PAR-201](https://linear.app/parinyadagon/issue/PAR-201)

## ผลลัพธ์และขอบเขต

PostgreSQL adapter ประกาศ lifecycle SELECT และ owner-scoped joins เอง แทนการแก้ `transactionDetailQuery` ด้วย `strings.Replace` ส่วน `ReadLifecycle`, `FindUndo`, scanning, `FOR UPDATE OF t`, application orchestration และ conditional mutation SQL คงเดิม ไม่มี query framework, port, DTO, migration หรือ dependency ใหม่

อ้างอิง [PRD](prd-thai.md) กลุ่ม TXN-25–28 และ CON-01–08, [Delete/Undo workflow](workflows/10-delete-undo/README.md), [Backend Architecture](../architecture/backend-architecture.md), [Backend README](../../apps/backend/README.md) และ [Local Development](../../infra/README.md)

## Test cases และหลักฐาน

ใช้ PostgreSQL Dev จริงกับ schema แยกที่ fixture สร้างและลบหลังจบ HTTP integration เรียก Echo handler, application service และ PostgreSQL adapter จริงผ่าน `httptest` โดย session lookup เป็น test double ไม่ใช่การรัน browser หรือ production deployment

| ข้อ | Scenario | ผล | หลักฐานที่รันซ้ำได้ |
|---|---|---|---|
| 1 | Active/deleted snapshots มี version, deleted_at, expiry และ hash ครบ | ผ่าน | `TestTransactionLifecycleSnapshotPreservesDetailAndState` ตรวจ Income, Expense, Transfer และ Adjustment รวม archived flags, nullable references และ restored state เทียบ persisted SQL state |
| 2 | Delete/Undo คืน contract และเปลี่ยนยอดแบบ atomic | ผ่าน | `TestTransactionLifecycleHTTPIntegrationConflictUndoOwnershipAndCleanup`, `TestTransactionLifecycleFinancialEffectsAndIsolation`, balance-range และ write/commit rollback tests |
| 3 | Token ของคนอื่นหรือไม่พบ Undo ไม่เปิดเผยข้อมูล | ผ่าน | Snapshot tests ตรวจ owner/hash isolation; HTTP integration ตรวจ `410 UNDO_EXPIRED`, allowlisted envelope และไม่มี token หรือ transaction ID ใน error |
| 4 | Expiry ก่อนและหลัง cleanup มี semantics เดิม | ผ่าน | HTTP integration ใช้ cleanup จริง; `TestTransactionLifecycleConcurrentUndoAndExpiredCleanup` และ fresh-expiry/cleanup-lock test |
| 5 | Concurrent edit/delete/Undo รักษา references, ordered locks และ conflict | ผ่าน | `TestTransactionLifecycleSnapshotRowLock` ใช้ concurrent UPDATE และ `pg_locks`; moved-reference, concurrent Undo และ edit concurrency tests เดิม |
| 6 | เปลี่ยน detail SQL formatting/projection แล้ว lifecycle predicates ไม่เปลี่ยน | ผ่าน | [Mutation verifier](../../apps/backend/tools/lifecycle-query-independence.mjs) เปลี่ยนเป็น `t.version AS version` และ `t.id = $2` แล้วรัน snapshot tests พร้อมคืน source เดิมใน `finally` |

Characterization tests ใหม่ผ่านกับ production source เดิมก่อน refactor เมื่อใช้ mutation verifier กับ source เดิม ทั้งสี่ transaction types ล้มเหลวด้วย `transaction not found` ใน deleted snapshot จึงยืนยันว่าการทดสอบจับ coupling เดิมได้ ไม่ใช่เพียงตรวจ compilation

ไฟล์ tests อยู่ใน [snapshot integration](../../apps/backend/internal/ledger/adapter/postgres/transaction_delete_undo_repository_snapshot_integration_test.go), [HTTP integration](../../apps/backend/internal/ledger/adapter/postgres/transaction_lifecycle_http_integration_test.go), [lifecycle integration เดิม](../../apps/backend/internal/ledger/adapter/postgres/transaction_lifecycle_integration_test.go) และ [edit integration](../../apps/backend/internal/ledger/adapter/postgres/transaction_edit_repository_integration_test.go)

## คำสั่งตรวจและผล

กำหนด `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE` ตาม Local Development ให้ PostgreSQL ที่ provision แล้ว ห้ามแนบค่าจริงใน logs จาก `apps/backend` รันดังนี้

```powershell
go test -count=1 -json ./...
node tools/lifecycle-query-independence.mjs
go run ./cmd/archcheck
go vet ./...
go build -trimpath -o bin/api.exe ./cmd/api
go build -trimpath -o bin/migrate.exe ./cmd/migrate
```

จาก repository root ใช้ Git Bash รัน `bash infra/app.sh generate-contracts` แล้วตรวจ `git diff --exit-code -- apps/frontend/lib/api/generated` ส่วน Go formatting และ deprecated API checks ใช้คำสั่งใน `checks()` ของ `infra/app.sh` โดยตรง

| Check | ผล |
|---|---|
| Backend tests รวม PostgreSQL | ผ่าน `go test -count=1 -json ./...` มี 341 top-level tests และ 1,066 test/subtest pass events, 0 failed tests, 0 skipped tests, 0 failed packages; 5 packages ไม่มี test files ไม่ใช่ integration tests ที่ถูกข้าม |
| Detail SQL mutation หลัง refactor | ผ่าน snapshot tests 2 top-level และ 4 transaction-type subtests รวม 6 pass events ไม่มี test skip และ source ถูกคืนครบ |
| Go formatting, architecture, deprecated API gate และ vet | ผ่าน รวม tools wrapper vet/tests และกฎ SA1019, DEPR1001, DEPR1002 ของ Backend และ tools |
| API และ migrator builds | ผ่าน build ทั้งสอง binary ด้วย `-trimpath` |
| Generated Platform/Auth/Ledger contracts | ผ่าน generate-contracts และไม่มี drift |
| Independent correctness และ comments review | ผ่าน ผู้ตรวจเป็น agent แยกจากผู้เขียน ใช้ `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS; รัน tests ใหม่กับ PostgreSQL ผ่าน 3 top-level และ 4 subtests ไม่มี skip รวม archcheck fixtures/gate และ diff check; ไม่มี actionable findings, comment deletions, restored comments, suppression flags หรือข้อจำกัดที่ยังไม่ encode |
| Frontend build/browser/HTTPS Preview, production deploy และ Linux race detector | ยังไม่ได้รันในรอบนี้ งานแก้เฉพาะ PostgreSQL query; ไม่ใช้ผลเก่าแทนผลใหม่ |

Raw logs อยู่ใน ignored `.audit/` ของ worktree เช่น `par-207-baseline.jsonl`, `par-207-mutation-before.log`, `par-207-mutation-after.log` และ `par-207-final-backend.jsonl` ไม่ commit credentials, raw token หรือ database contents

รอบแรก architecture gate ไม่ผ่านเพราะไฟล์ HTTP integration ใหม่ยังไม่มี exact composition-test import exception จึงเพิ่มเฉพาะคู่ไฟล์/HTTP import นี้ตาม convention เดิม พร้อม tests ที่ยืนยันว่า production sibling และ test file อื่นยังถูกปฏิเสธ แล้วรัน archcheck fixtures/gate ซ้ำผ่าน ไม่เปิดข้อยกเว้นให้ production adapters

## เกณฑ์ตรวจรับ

| ข้อใน issue | ผลและหลักฐาน |
|---|---|
| ส่งมอบผลลัพธ์พร้อม behavior/regression tests | ผ่านทั้งหก scenarios ตามหลักฐานด้านบน |
| Implementation, tests, generated output ที่ได้รับผล และ docs อยู่ใน logical change เดียว | รวม implementation, tests, mutation verifier และเอกสารใน logical change เดียวบน branch FIX-05; generated contracts ไม่ได้รับผลและตรวจ drift แล้ว |
| ผ่าน checks ที่ตรงขอบเขตและแยกผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รัน | ผ่าน ตามตาราง checks |
| Owner review ยืนยันผลและ limitations ก่อนปิด Task; parent รอ acceptance ผลรวม | ยังรอเจ้าของ ไม่ถือ independent agent review เป็น owner acceptance และไม่ปิด Task หรือ parent |

## วิธีส่งมอบและขอบเขต

| ข้อใน issue | ผลและหลักฐาน |
|---|---|
| หนึ่ง PR สำหรับ FIX-05 | ส่งด้วย branch `codex/par-207-explicit-lifecycle-query` เป็นหนึ่ง PR เข้า `main` และหยุดก่อน merge |
| อ่าน source/README และใช้ checks ที่ repository รองรับ | อ่าน FIX-05, parent PAR-201, FT-14 และ comments แล้ว ทั้งสาม issues ไม่มี comments ณ เวลาตรวจ; คำสั่งอ้าง `infra/app.sh` และ fixtures จริง |
| รักษา application/adapter boundaries, ownership และ transaction semantics | ไม่มีการเปลี่ยน application, ports, DTOs หรือ migrations; tests ตรวจ owner scope, row/account locks, conflict, rollback และผลต่อยอด |
| ปรับ workflow README/Mermaid/styled HTML เมื่อพฤติกรรมเปลี่ยน | ไม่เกี่ยวข้อง เพราะ public workflow ไม่เปลี่ยน ตรวจความสอดคล้องกับ PRD/workflow แล้ว |
| Generated contracts แก้ผ่าน source/generator เมื่อได้รับผล | ไม่มี DTO change; รัน generator เดิมแล้วไม่มี drift ไม่แก้ generated files ด้วยมือ |
| ไม่เปลี่ยน Undo duration, token contract หรือ balance invariants | คง Undo 10 วินาที, hash-only persistence, public error contract และ balance-range checks เดิม |
| ข้อความ backlog และ audit เก่าไม่ใช่ผลตรวจรับ implementation | ผลในเอกสารนี้เป็นการรันกับ worktree FIX-05; owner acceptance แยกไว้ด้านบน |

ไม่มี production deployment ในงานนี้ และการเปิด PR ไม่ถือว่าปิด issue หรืออนุมัติ merge
