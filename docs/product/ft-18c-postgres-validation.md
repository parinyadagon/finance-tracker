# ผลตรวจ PostgreSQL ช่วง 3 ของ FT-18C

วันที่ 3 พฤศจิกายน 2026 สำหรับ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) และ parent [PAR-133](https://linear.app/parinyadagon/issue/PAR-133) ตาม [แผนตรวจรับ](ft-18c-validation-plan.md) และ [coverage matrix](ft-18c-coverage-matrix.md)

ช่วง 3 เสร็จในขอบเขต focused PostgreSQL tests ของ R1–R4 ผลรวมรอบสุดท้ายผ่าน 126 test/subtest entries จาก 25 top-level tests ไม่มี fail หรือ skip ยังไม่เริ่มช่วง 4 และยังไม่ใช่ผลตรวจรับ full stack หรือ owner acceptance

## Source และขอบเขต

ใช้ branch `codex/ft18c-fresh-validation` ฐาน `7a478bb7b363107ee67533664657548a075b71cb` พร้อม test-only delta ที่ยังไม่ commit จำนวนหกไฟล์ ไม่เปลี่ยน production source, API, migrations, timeout หรือ Frontend การอ้าง base commit เพียงอย่างเดียวไม่ระบุ tested source ครบ จึงแนบสำเนาทั้งหกไฟล์และ SHA-256 รายไฟล์ใน `source-manifest.json` ของ archive ด้านล่าง ยังไม่มี root commit, push หรือ PR

ไฟล์ทั้งหมดอยู่ใน `apps/backend/internal/ledger/adapter/postgres/`:

| ไฟล์ | สิ่งที่เพิ่มและตรวจจริง |
|---|---|
| [account_lifecycle_permanent_usage_integration_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_permanent_usage_integration_test.go) | Permanent usage แยก Income, Expense, Transfer source/destination และ Adjustment บวก/ลบ ตาม applicable live/moved/soft-deleted/purged stages; first_used_at, opening/date/Delete guards, metadata และ virgin/no-op positive controls ใช้ controlled clock ใน test |
| [account_lifecycle_rollback_integration_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_rollback_integration_test.go) | Unarchive และ archived metadata อย่างละ write/snapshot/commit failure; Delete เฉพาะ write/commit รวมแปดกรณี มี SQL write ก่อน fault และ deferred COMMIT trigger จริง ตรวจ exact rollback, read-before-retry และ explicit retry/no-op ไม่สร้าง Delete response-snapshot case ที่ไม่มีใน implementation |
| [account_lifecycle_additional_races_integration_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_additional_races_integration_test.go) | Delete ชนะ Archive, Create ชนะ Unarchive name, Transfer destination ทั้งสองลำดับ, Archive ก่อน historical move, no-op Reconcile ทั้งสองลำดับ และ first-use/Delete provenance เพิ่มเติม ใช้ distinct connections กับ observed lock waits ก่อนปล่อย holder |
| [account_lifecycle_fresh_snapshot_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_fresh_snapshot_test.go) | Helper อ่าน canonical SQL rows ของ accounts/categories/transactions/claims เพื่อเทียบ whole-state และ nonmutation |
| [account_lifecycle_single_asof_integration_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_single_asof_integration_test.go) | Controlled SQL mixed corpus เก้าแถว ครบสี่ประเภท รวม future/deleted/pretracking exclusions; literal balances archived A=-1002 และ active B=98, response AsOf bracket, SQL-at-AsOf crosscheck และ exact nonmutation ไม่อ้างว่า public API ยอมรับ invalid dates ที่ใช้ seed |
| [account_lifecycle_repository_integration_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_repository_integration_test.go) | เพิ่ม 32 บรรทัดใน last-active สามคู่และ name recovery สองคู่เดิม ตรวจ nonwinner whole-state, จำกัด winner changes และ literal balances ใช้ schedules/barriers เดิม |

รวม test ใหม่สิบ top-level tests เพิ่ม 62 test/subtest entries จาก baseline ใช้ literals และ SQL snapshot แยกจาก production balance calculator

## Runtime และวิธีรัน

Root เป็นผู้ควบคุมฐานข้อมูลคนเดียว เปิดเฉพาะ Dev PostgreSQL container เดิมหลังตรวจ container/image/volume identity ใช้ `finance_dev` ผ่าน runtime/migrator roles และ helper เดิมสร้าง isolated `ft08b_*` schemas พร้อม migrations แล้ว cleanup แต่ละ test Configuration อ่านจาก ignored environment ของ checkout เดิมโดยไม่พิมพ์ credentials

API/Web/Caddy และ Preview DB หยุดอยู่ตลอดช่วงนี้ Compose ownership ยังคง checkout เดิม การส่งมอบ ownership ก่อน fresh lifecycle commands เป็นงานช่วง 5 ตาม [runtime baseline ช่วง 2](ft-18c-runtime-baseline.md) ผล Preview 2,509 แถวในเอกสารนั้นเป็นประวัติคนละฐานข้อมูลกับ Dev 566 แถวที่ตรวจครั้งนี้

คำสั่งรอบสุดท้ายจาก `apps/backend` โดยตั้ง database URLs สำหรับ test ไว้ใน environment:

```powershell
go test -count=1 -json -timeout 5m -run '^TestAccountLifecycle' ./internal/ledger/adapter/postgres
go vet ./internal/ledger/adapter/postgres
```

| รอบใน archive | ผ่าน entries | Top-level | Fail / skip |
|---|---:|---:|---|
| baseline-lifecycle | 64 | 15 | 0 / 0 |
| fresh-permanent-first | 32 | 2 | 0 / 0 |
| fresh-rollback-first | 9 | 1 | 0 / 0 |
| fresh-races-first | 20 | 6 | 0 / 0 |
| mixed-and-existing-races | 8 | 3 | 0 / 0 |
| lifecycle-final | **126** | **25** | **0 / 0** |

รอบต่าง ๆ มี tests ซ้ำกัน ไม่บวกจำนวนผ่านข้ามรอบ ผลส่งมอบคือ `lifecycle-final` บน source ทั้งหกไฟล์ที่แนบ

- `gofmt -l` ทั้งหกไฟล์ไม่มี output; `go vet` exit 0 และ `git diff --check` ผ่าน
- Dev public tables เก้าตาราง รวม 566 แถว มี count และ canonical row hashes ก่อน/หลังตรงกันทั้งหมด ไม่มี isolated schema เหลือ
- SHA-256 source ทั้งหกไฟล์หลังรันตรง manifest ไม่มีการแก้ test source หลังรอบสุดท้าย
- มี existing in-process HTTP/PG ownership, strict contract และ CSRF/origin tests ในกลุ่มที่รัน เป็นคนละชั้นกับ actual HTTPS/genuine-session/browser

## Review และข้อจำกัด

Independent reviewer แยกจากผู้เขียน ใช้ `gpt-6.1-sol` เหมือนกันตาม AGENTS.md พบช่องว่าง mixed single-AsOf corpus กับ whole-state assertions ของ race เดิม จึง HOLD ก่อน ผู้เขียนเติมทั้งสองจุดแล้ว reviewer อ่าน source/manifest ใหม่และให้ GO สำหรับช่วง 3 ส่วน comment review ให้ PASS โดยไม่มี findings ทั้งสองเป็น static/evidence review ไม่ใช่การรันฐานข้อมูลซ้ำโดย reviewer

รันบน Windows amd64, Go 1.27.1, `CGO_ENABLED=0` ไม่ได้รัน race detector, Linux, full backend/frontend/contracts/drift/grants/readiness regression, `check --database`, actual HTTPS, browser หรือ CI ในช่วงนี้ ไม่มี owner acceptance และไม่เริ่มช่วง 4–6

`run-notes.txt` เปิดเผย orchestration issues สองรายการ: การแสดง multiline JSON metadata ใน PowerShell และ chained invocation ที่ยังไม่เริ่ม races เพราะ working directory เปลี่ยน ได้ตรวจ snapshot ด้วย Raw JSON และแก้ runner ให้คืน root directory ก่อนรัน races แยกแล้วผ่าน ไม่มี Go test failure หรือ skip ในหกรอบที่รายงาน ไม่ใช้ auto-retry ซ่อน failure

## หลักฐานที่ส่งมอบ

Resources ของ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) มี attachment **FT-18C phase 3 focused PostgreSQL verification**, ไฟล์ `par-238-phase3-postgres-20261103.zip` จำนวน 31 ไฟล์ รวม manifest ซึ่งตรวจ 30 entries ดาวน์โหลดกลับแล้ว SHA-256 และขนาดทุก entry ตรงกัน

```text
ZIP SHA-256: 17ea73955da1164da80c1577bb3cb501786b054b5bd2229194b60bf045deb90e
Attachment ID: 5821552b-f126-44e0-a43e-8b00a5c14306
```

| หลักฐานใน archive | รองรับผล |
|---|---|
| `runs/*-summary.json` และ `runs/*.jsonl` | ผลผ่าน/ไม่ผ่าน/ข้ามและ test names ของหกรอบ |
| `source/` และ `source-manifest.json` | Tested source หกไฟล์พร้อม hashes |
| `public-before-hashes.json`, `public-after-hashes.json` | Count/hash รายตารางโดยไม่ส่ง raw financial rows |
| `schemas-before.json`, `schemas-after.json`, `final-preservation.json` | Schema cleanup, source preservation, gofmt และ vet |
| `summary.json`, `independent-review.txt`, `run-notes.txt`, `README.txt`, `manifest.json` | ขอบเขต ข้อจำกัด review และการตรวจ package |

เก็บ runtime evidence ใน ignored local artifacts และแนบ archive ที่ redact แล้ว ไม่ commit logs/reports หรือใช้ signed download URL เป็นลิงก์ถาวร งานถัดไปคือช่วง 4 browser proof ตามแผน โดยยังไม่ดำเนินการในรอบนี้
