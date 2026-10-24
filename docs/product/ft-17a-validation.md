# FT-17A validation

FT-17A เพิ่ม Backend/API สำหรับ Reconciliation และ reason-only Adjustment ตาม [PAR-233](https://linear.app/parinyadagon/issue/PAR-233) โดยไม่เพิ่ม reconciliation aggregate/table หรือ mutable balance ส่วน Reconciliation UI และการตรวจรับรวมยังอยู่ PAR-234/PAR-235 และ parent PAR-132 ยังเปิดอยู่

## ขอบเขตที่มี implementation

- [Domain](../../apps/backend/internal/ledger/domain/reconciliation.go) แยก signed balance, exact bounded difference และ required normalized reason จาก positive transaction magnitude
- [Application](../../apps/backend/internal/ledger/application/reconciliation_service.go) สร้าง immutable created/no-op snapshot และ replay จาก Ledger metadata หลัง claim conflict ก่อน account lock
- [PostgreSQL](../../apps/backend/internal/ledger/adapter/postgres/reconciliation_repository.go) ใช้ explicit READ COMMITTED, account lock ร่วมกับ writers เดิม, database clock หลัง lock และ balance(T) SELECT ใหม่ No-op commit NULL resource โดยไม่สร้าง row/usage marker ส่วน created ตรวจทุก instant รวม accepted future rows
- [Reason-only edit](../../apps/backend/internal/ledger/application/adjustment_reason_service.go) ใช้ Edit UoW เดิมและ narrow SQL เฉพาะ note/version/updated_at พร้อม conflict representation ไม่เปลี่ยนผลการเงิน
- [HTTP contract](../../apps/backend/README.md#reconciliation-และเหตุผล-adjustment-ft-17a) มี concrete Go DTO roots สำหรับ created/no-op/conflict และ generated TypeScript/schema/standalone validators เท่านั้น ไม่มี Frontend UI หรือ production logic ใหม่

D1 ที่เจ้าของยืนยันรองรับ actual signed int64 รวมศูนย์และติดลบ ส่วน nonzero difference magnitude ไม่เกิน `99999999999999` PRD ปรับตามคำยืนยันหลัง provisional core และก่อน generation รอบแรก D2 กำหนดใน accepted implementation sketch ก่อนเริ่ม core แล้วจึงบันทึก Backend README พร้อม source ใหม่

เฉพาะ reconciliation endpoint normalize UTC microseconds ก่อน hash, cutoff, insert และ latest-clock validation ตาม precision ของ PostgreSQL ต้นฉบับ `.123456999` กับ `.123456000` จึงเป็น instant เดียวกัน รวม boundary server+5 นาที API เดิมคง semantics เดิม Reconciliation ไม่ตรึงยอดย้อนหลัง และไม่มี automatic supersession เมื่อ Delete → Reconcile ใหม่ → Undo ของเก่า

## ผลตรวจ

| Check | ผลและหลักฐาน |
|---|---|
| Focused Go domain/application/PostgreSQL/HTTP | ผ่าน 72 test/subtest events, ไม่ผ่าน 0, skip 0; targeted HTTP รอบท้ายผ่านอีก 5 events หลังเพิ่ม recent/Undo expiry/missing-record assertions |
| Generated contracts | ผ่าน generation 74 artifacts; Go DTO/schema roots และ manifest มาจาก pipeline เดิม |
| Generated standalone variant checks | ผ่าน 85 assertions รับ created/no-op/conflict และปฏิเสธค่าที่เกิน signed int64 และ status/difference/adjustment/version/missing field variants ที่ไม่ถูกต้อง |
| `bash infra/app.sh check --database` | ผ่าน exit 0 บน final source รวม Go tests 22 packages, generated drift 74 artifacts, lint/types, static 175/175, runtime 3329/3329 และ Next.js production/standalone build; 7 packages ไม่มี test files จึงไม่ใช้เป็นหลักฐานของ test scenario |
| Official Preview, smoke และ actual HTTPS driver บน frozen source | ผ่าน exit 0 บน clean feature commit `6d4eba1bbf21be8472e7689b100a576a26d98506`; verified TLS/web/assets/liveness/readiness/routing/error envelope และ 10 scenarios/54 HTTPS requests รวม discarded-body recovery, independent money oracle และ guarded cleanup |
| Remote baseline | fetch `origin/main` แล้วตรงกับ base `2b0c2cdac24d5d1ddc42682d7922f40924aa91bd` |
| เอกสาร/links/diff และ independent review | Markdown 325 links และ HTML 10 links ผ่าน ไม่มี missing target; preliminary same-model source review แก้ signed-int64 schema gap แล้ว bound fix ผ่าน differential 5345 และ root boundary 44 assertions ตาม 7 pinned content hashes; final evidence audit และ root verification ผ่านตามรายละเอียดส่งตรวจด้านล่าง |

Frontend source นอก generated output เปลี่ยนเฉพาะ expected endpoint inventory ของ `test/contracts-generation.test.ts` เพื่อเพิ่ม 3 roots ใหม่ตาม scope exception ที่ coordinator ยืนยัน ไม่มี Frontend UI หรือ production logic เปลี่ยน

Full checks บน Windows ตรวจ production Bash syntax แต่ไม่ได้รัน Linux production behavior integration tests ที่ workflow แยกไป CI ไม่มี production deployment หรือ browser UI validation ใน FT-17A และ agent/CI ไม่แทน owner acceptance

Fixtures เดิมใน `cmd/api/ledger_diagnostics_driver_test.go` และ PostgreSQL `diagnostics_integration_test.go` เปลี่ยน Complete metadata จากว่างเป็น nonempty object เพื่อให้ RowsAffected/driver-cause assertions เดิมยังถึง SQL path หลังเพิ่ม finalized-metadata guard มี regression แยกที่ปฏิเสธ empty/nonobject metadata และ finalize NULL resource ซ้ำ

## หลักฐานราย Test case

ชื่อ tests ด้านล่างอยู่ใน [Domain tests](../../apps/backend/internal/ledger/domain/reconciliation_test.go), [Application tests](../../apps/backend/internal/ledger/application/reconciliation_service_test.go), [PostgreSQL tests](../../apps/backend/internal/ledger/adapter/postgres/reconciliation_repository_integration_test.go) และ [HTTP tests ที่ใช้ PostgreSQL จริง](../../apps/backend/internal/ledger/adapter/postgres/reconciliation_http_integration_test.go) รายละเอียด logs อยู่ใน archive ที่แนบ PAR-233 ตามรายละเอียดส่งตรวจด้านล่าง เก็บต้นฉบับเป็น ignored local artifacts และไม่ commit ลง repository

| Test case | หลักฐานและขอบเขต |
|---|---|
| A-T01–02 | CreatesBothSignsAndFinalizesNoOp ตรวจ sign, magnitude, category null, balance, marker และ finalized NULL resource |
| A-T03–04 | TimestampPrecisionAndHistoryFormula รวม opening/Income/Expense/Transfer/Adjustment, <= T, deleted/tracking filter และยอดปัจจุบันที่ต่างจาก T; HTTP owner isolation |
| A-T05 | DifferenceExactSignedRange, SignedBoundsAndFutureOverflow และ HTTP strict validation ครอบคลุม int64 extremes, zero/negative, malformed money, checked delta และ transaction cap |
| A-T06 | AdjustmentReasonNormalizationAndLength และ HTTP reason validation ใช้ trim/NFC, Unicode 500/501 และ safe fields |
| A-T07–08 | Domain tracking/Bangkok/+5m boundaries, CanonicalMicrosecondClockAndHash, latest archived/tracking after wait และ ClockIsReadAfterWaitingForAccountLock ใช้ pg_locks/database-clock barrier |
| A-T09–10 | ConcurrentKeysAndRollbackTakeover, UserOperationScopesAndNoOpRollback และ HTTP key/security validation; frozen-source live report พิสูจน์ discarded-body recovery แยกจาก sequential replay |
| A-T11–12 | NoOpReplayAfterLedgerChange และ HTTPCreatedRowsReasonConflictReadDeleteUndoPurgeReplay คืน original metadata หลัง reason edit/Delete/Undo/purge/archive |
| A-T13 | Claim rollback takeover, PendingMetadataGuardAndEmptyMetadata และ no-op committed NULL/finalize-once assertions |
| A-T14 | FreshBalanceAfterAccountLock ใช้ pg_locks ยืนยันการรอ ก่อน blocker commit Income แล้วได้ calculated balance ใหม่ |
| A-T15 | ConcurrentWriterMatrix มี account waiters สองรายและ serial outcome สำหรับ create/edit/account move/Transfer/Delete/Undo/other-key reconcile ตรวจบัญชีปลายทางของ move/Transfer ด้วย |
| A-T16 | ExplicitIsolationAndNoOpFinalizationGuard ตั้ง default SERIALIZABLE แล้วพิสูจน์ READ COMMITTED; AllStagesRollback/no-op deferred commit และ HTTP deferred-commit 500 ไม่คืน success |
| A-T17 | SignedBoundsAndFutureOverflow ตรวจ all-instant range หลัง backdated insertion รวม accepted future rows; negative balances valid |
| A-T18 | Reason-only edit เพิ่ม version คง immutable fields, stale conflict/current representation, forbidden fields/type conversion และ foreign/deleted/missing behavior |
| A-T19 | HTTP-created positive/negative rows ผ่าน Delete/Undo/expiry/purge/replay และ first-used marker ไม่หาย; lifecycle เดิมอยู่ใน full regression |
| A-T20 | HTTP detail/list/type filter/preferences คง Adjustment/sign/reason และไม่ใช้เป็น income preference; Budget/Reports/monthly aggregate ยังไม่มี implementation จึงไม่ได้ตรวจในงานนี้ |
| A-T21 | Strict JSON/body/key/session/CSRF/Origin, request ID/no-store, safe field allowlist/route log และ deferred-commit error ที่ไม่มี private values |
| A-T22 | Source variant checker ใช้ generated validators จริง 85 assertions รวม exact signed-int64 bounds; full drift/regression ผ่านตามตาราง |

## ทำซ้ำ actual HTTPS proof

ใช้ Preview ของ checkout ที่เป็นเจ้าของ infrastructure ตาม [Local Development](../../infra/README.md) และ source driver ที่ใช้ standard Python library โดยไม่ติดตั้ง package เพิ่ม:

```text
bash infra/app.sh preview
bash infra/app.sh cert-export
bash infra/app.sh smoke --mode preview
python apps/backend/test/reconciliation_https_check.py --clone-auth-fixture --report .audit/par233-owner/https-oracle-frozen.json
node apps/backend/test/reconciliation_contract_check.mjs
```

Driver ยืนยัน TLS ด้วย public Caddy CA และเชื่อม local Preview เท่านั้น สร้างหนึ่ง synthetic owner ผ่าน Sign Up API แล้ว clone เฉพาะ Argon2 hash ของ owner ที่เพิ่งสร้างในรอบเดียวกันไปยัง synthetic foreign identity ที่มี exact username/email guard เพื่อไม่ reset หรือเพิ่ม rate-limit configuration ทั้งคู่ผ่าน real Login/session/CSRF ก่อน ownership checks Driver ใช้ integer expected-balance map แยกจาก response formula และทิ้ง response body หลังอ่าน 201 headers ก่อน recover ด้วย key เดิม พร้อมตรวจว่ามี Adjustment หนึ่งรายการ

Final report pin feature commit ข้างต้น, clean-tree flag และ SHA-256 ของ generated contracts manifest. Commit เอกสาร validation ที่ตามมาคง production/generated content เดิม Report รายงานชื่อ scenario/จำนวน request โดยไม่บันทึก cookies/passwords/keys/tokens ส่วน cleanup ลบเฉพาะ identities ของรอบนั้นตาม guard โดยไม่ reset counters, volumes หรือข้อมูลผู้ใช้อื่น

## สถานะส่งตรวจ

- [x] D1 ได้รับคำยืนยันและ D2 contract กำหนดก่อนเริ่ม implementation ที่พึ่ง contract
- [x] Source/tests รองรับ created/no-op, immutable replay, balance(T) และ reason-only edit
- [x] Focused PostgreSQL พิสูจน์ fresh-after-lock, concurrency, serial outcomes และ rollback โดยไม่มี integration skip
- [x] Final full checks, rebuilt Preview/smoke และ frozen-source HTTPS report ผ่านครบ
- [x] Independent source review, signed-bound fix review และ evidence audit ผ่าน; root ตรวจ Go 72 events, validators 85 assertions และ verified Preview smoke ซ้ำโดยไม่มี fail/skip
- [x] หลักฐาน redact แล้วแนบ [PAR-233](https://linear.app/parinyadagon/issue/PAR-233) และดาวน์โหลดกลับตรวจ bytes/hash/entries ได้จริง

Resource **FT-17A validation and actual HTTPS evidence** ใน PAR-233 คือ archive `par-233-validation-20261024.zip` จำนวน 54 files, 103,230 bytes. SHA-256 `01d5a2d72372200103752047a3b4ceff8ed18170fc6779e4bb8cae6f1d631079`. Upload และ download HTTP 200; bytes ตรงกัน ตรวจ 53 entry hashes และ JSON/JSONL 19 files ผ่าน ไม่มี secret/private path ที่ตรวจพบตาม scan และ negative controls

- `owner/acceptance-map.json` เชื่อม A-T01–A-T22 กับ source tests; `owner/focused-final-go.json` และ `owner/http-final-go.json` รองรับ Backend/PostgreSQL/HTTP
- `owner/check-database-final-green.log` และ `owner/contracts-variants.json` เป็นผล aggregate/validators สุดท้าย; failed logs เก่าเก็บเป็นประวัติ ไม่ใช้แทน final green
- `owner/https-oracle-frozen.json`, `owner/content-manifest.json` และ `owner/api-image-frozen.txt` ผูก actual HTTPS กับ feature commit/image/source content
- `review-correctness/report.md`, `review-bound-fix/report.md`, `review-evidence/report.md` และ `root-verification/summary.json` แยก source review, P2 fix, evidence audit และ root rerun; reviewers แยกจากผู้เขียนแต่ใช้ gpt-6.1-sol high โมเดลเดียวกันตาม AGENTS

Archive เป็น snapshot ก่อน upload; ผล upload/download verification และสถานะ PR/Linear หลังจากนั้นบันทึกใน PAR-233. Owner acceptance ผลรวมของ PAR-132 ยังรอ FT-17B/FT-17C และการยืนยันจากเจ้าของ ห้ามติ๊กหรือปิด parent จากผล A เพียงงานเดียว. รอบนี้ส่งตรวจและหยุดก่อน merge ตามคำสั่งเจ้าของ
