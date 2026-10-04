# FT-12A — Transaction list Backend/API และ generated contracts

วันที่ตรวจ: 4 ตุลาคม 2026 · งาน: [PAR-189](https://linear.app/parinyadagon/issue/PAR-189) · Parent: [FT-12 / PAR-127](https://linear.app/parinyadagon/issue/PAR-127)

ขอบเขตคือ list/filter-options Backend APIs, application/read ports, PostgreSQL queries/indexes และ Go → TypeScript contracts บน branch `codex/par-189-ft-12a-transaction-list` ไม่รวม list UI/URL state ของ FT-12B หรือ HTTPS/browser/owner acceptance ของ FT-12C

[PRD](prd-thai.md) เป็น source of truth โดยเฉพาะ TXN-11–14, TXN-25, ACC-08, CAT-05 และ business rules ที่เกี่ยวข้อง รายละเอียด query fields, response types และ pagination/snapshot contract อยู่ใน [Backend README](../../apps/backend/README.md#transaction-list-api-และ-filter-options-ft-12a)

## TDG และขอบเขต implementation

- Baseline ก่อนเพิ่ม source: Go unit coverage ผ่านที่ **61.8% statements** จาก `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out`; ไม่ตั้ง PostgreSQL fixtures ใน baseline จึงข้าม integration tests ไม่อ้าง coverage ฝั่ง Frontend ที่ไม่มี provider
- Red → Green จากผล focused tests จริง: application service/types ยังไม่มีจึง compile fail; search/UUID/calendar normalization และ invalid input guards ยังไม่ทำงาน; HTTP registration และ PostgreSQL read port ยังไม่มี; upgrade 6 → 7 ได้ 0 migrations ก่อนเพิ่ม migration; query-plan probes ไม่ใช้ browsing indexes; logging ของ routes ใหม่เป็น `unmatched` ก่อนเพิ่ม whitelist จากนั้นเพิ่ม implementation และตรวจ focused cases ผ่าน
- Refactor แชร์ transaction row → application result และ application result → HTTP summary mappings ระหว่าง recent/list โดยคง recent contract เดิม ไม่เปลี่ยน create Income/Expense protocol
- TDG helper SHA-256 คือ `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ซึ่งไม่ตรง digest ใน skill จึงไม่ execute helper ใช้ tests ติดตาม phases และใช้ atomic Conventional Commit ตาม AGENTS.md แทน red commits ที่ทิ้ง implementation ไม่สมบูรณ์
- `TDG.md` เดิมของเจ้าของอยู่นอก scope ไม่แก้หรือ stage

## สิ่งที่ตรวจจาก tests

- Application: defaults, sort/type/page/pageSize/date/UUID/search validation, Unicode NFC และขอบเขต Asia/Bangkok ก่อนอ่าน data port; missing owner และ read failures
- HTTP: session owner, decimal-string amount/count, UTC time/version/null fields, empty arrays, ambiguous/unknown/malformed queries, safe field errors, request ID/no-store และ route template logs โดยไม่ log note/query/session
- PostgreSQL/runtime grants จริง: ค้นหา/filters ร่วมกัน, sort ทั้งสี่แบบกับ ties, offset pages บนข้อมูลชุดเดิม, empty page ที่ยังมี total, บัญชีต้นทาง/ปลายทางของ Transfer และ Adjustment, ownership, archived labels/options และ soft-deleted ที่ยังอยู่ใน Undo window
- Snapshot concurrency: บล็อก labels SELECT หลัง count แล้ว soft-delete/version change ก่อนปล่อย query ผลแรกยังเป็น snapshot เดียวกันและ request ใหม่เห็น deletion; options snapshot ยังเห็นบัญชี/หมวดก่อน archive ที่ commit ระหว่าง reads ไม่มี business row locks หรือ writes จาก list
- Failures: revoked SELECT สำหรับ page/count/options ไม่คืน partial results และ cancelled context ไม่สำเร็จ; full API composition ใช้ PostgreSQL sessions จริงและปฏิเสธ revoked session ทั้งสอง GET
- Regression: read ไม่เปลี่ยน transactions/version/first-use/idempotency state; recent, Income/Expense, Auth/Accounts และ migration/runtime-grant suites ตรวจร่วมใน checks

## Migration และ query-plan evidence

[Migration 7](../../apps/backend/migrations/00007_transaction_list_indexes.sql) ปรับ timeline index เป็น `occurred_at DESC, id DESC` และเพิ่ม owner-scoped amount/type timeline indexes เฉพาะ non-deleted rows ไม่มี business column/constraint/grant change Readiness ของ revision นี้ต้องมี version 7

| Probe บน fixture 10,000 รายการ | ก่อน migration 7 | หลัง migration 7 |
|---|---|---|
| Owner + amount-desc + limit 20 | Limit → Sort → Seq Scan | Limit → Index Only Scan (`transactions_user_amount_idx`) |
| Owner + Income + newest + limit 20 | Limit → Incremental Sort → Index Scan timeline เดิม | Limit → Index Only Scan (`transactions_user_type_occurred_at_idx`) |

Probes ใช้ `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` กับ projection ของ ID ใน isolated schema และ ANALYZE fixture เป็นหลักฐานเลือก indexes ไม่ใช่ production benchmark หรือผล load test ของ API ที่รวม count/labels Note search ยังเป็น owner-scoped literal substring โดยไม่มี trigram/full-text index Exact total และ deep offset ยังมีต้นทุนตามจำนวนรายการที่ต้องอ่าน

Upgrade test เริ่มที่ version 6 พร้อม transaction/version/note เดิม รัน migration ใหม่หนึ่งครั้งและรันซ้ำ no-op ตรวจข้อมูลเดิมและ index definitions ผ่าน; existing fresh/concurrent migration, upgrade จาก version 4, runtime privileges และ schema-readiness suites ร่วมตรวจด้วย

## ผล checks

| Check | ผล |
|---|---|
| Baseline Go unit coverage ก่อนแก้ | ผ่าน 61.8%; PostgreSQL fixtures ข้าม |
| Focused application/HTTP/PostgreSQL/composition/migration/query-plan tests รอบสุดท้าย | ผ่าน **17 top-level tests / 49 test events** ไม่ fail/skip ในห้า packages ด้วยคำสั่งด้านล่าง; รวม calendar boundary case ที่เพิ่มหลัง full Go check |
| `bash infra/app.sh generate-contracts` ผ่าน Git Bash บน Windows | ผ่าน; เพิ่ม query/page/filter option DTOs ใน generated Ledger contract เท่านั้น |
| `bash infra/app.sh check --database` ผ่าน Git Bash บน Windows | ผ่าน production Bash syntax, Go formatting/vet/unit+PostgreSQL integration/API+migrator builds, generated contract drift, Vitest **354/354 ใน 60 files**, ESLint และ Next.js production TypeScript/standalone build; Dev migration เพิ่ม version 7 โดยไม่ reset volumes |
| Markdown/relative links/diff | ตรวจ headings/tables/code fences และ diff แบบ manual; relative file targets 177 รายการผ่าน, `git diff --check` ผ่าน |

คำสั่ง focused รอบสุดท้ายรันจาก `apps/backend` พร้อม PostgreSQL test environment ที่ชี้ Dev เดิมโดย fixtures แยก schemas:

```powershell
go test -count=1 -json -run '^TestTransaction(List|FilterOptions)' ./internal/ledger/application ./internal/ledger/adapter/http ./internal/ledger/adapter/postgres ./internal/platform/migrations ./cmd/api
```

ผล command/logs รอบรวมอยู่ใน ignored `infra/.state/par189-check.log` และ `infra/.state/par189-focused.jsonl` ส่วนหลักฐาน focused Red/Green อยู่ในแชตงานนี้ ไม่มี credentials/session files ใน commit

## สถานะส่งมอบและข้อจำกัด

API/query/result contract พร้อมส่งต่อ FT-12B ตามผล local checks ข้างต้น ยังไม่ปิด FT-12/parent เพราะ UI และการตรวจรับรวมยังไม่ส่งมอบ รายการข้าม requests ใช้ snapshot ใหม่ จึงอาจเลื่อนตำแหน่ง offset หลัง concurrent mutations; tests ไม่อ้าง snapshot ต่อเนื่องข้ามหน้า

รอบ FT-12A ยังไม่ได้รัน HTTPS Preview rebuild/browser E2E, Safari/อุปกรณ์จริง, Linux/race/GitHub Actions, PR review หรือ production deployment งาน UI อยู่ [FT-12B / PAR-190](https://linear.app/parinyadagon/issue/PAR-190) ส่วน full-stack/owner acceptance อยู่ [FT-12C / PAR-191](https://linear.app/parinyadagon/issue/PAR-191) การแก้ธุรกรรม ลบ/Undo และ Transfer/Adjustment create ยังอยู่ในงานถัดไป
