# FT-19A Category lifecycle Backend/API validation

งาน [PAR-239](https://linear.app/parinyadagon/issue/PAR-239) ส่ง Backend/API ของ CAT-01–12 ตาม [PRD](prd-thai.md) และ middleware refactor ใน [PR #67](https://github.com/parinyadagon/finance-tracker/pull/67) ตามคำสั่งล่าสุดให้ push/ส่งตรวจและหยุดก่อน merge Owner acceptance ยังรอ Category UI อยู่ B ผลรวมอยู่ C และ Budget reference interaction รอ FT-21–22 ไม่มี Budget fixture/table ที่อ้างว่าใช้งานจริง

## การแก้ CI manifest drift

[CI run 42240890141](https://github.com/parinyadagon/finance-tracker/actions/runs/42240890141) ไม่ผ่านบน Ubuntu ที่ `changed: contracts-manifest.json` หลัง commit `aee95a1` แยก `routeForLog` โดยไม่ได้ regenerate manifest ตรวจบน Windows ด้วย `node tools/contracts.mjs check` ได้ failure เดียวกันและพบว่า inputs 144 รายการต่างเฉพาะ hash ของ `server.go` ซึ่งยังตรง commit `0ce488c` ก่อน refactor

`sourceFingerprint` รวม Go dependencies ของ schema generator ผ่าน `go list -deps` จึงครอบคลุม `httpapi/server.go` แม้ DTO ไม่เปลี่ยน และ normalize CRLF เป็น LF ก่อน hash แล้ว การแก้ใช้ `bash infra/app.sh generate-contracts` ตามเดิม ได้ 107 artifacts โดยเปลี่ยนเพียง input hash หนึ่งรายการ ส่วนอีก 106 artifacts คง bytes เดิม ไม่แก้ generator, drift guard หรือ CI workflow ตรวจซ้ำด้วย `node tools/contracts.mjs check` ผ่าน exit 0 และ inputs ทั้ง 144 รายการตรง source ปัจจุบัน

รัน `corepack pnpm exec vitest run --config vitest.runtime.config.mts test/contracts-generation.test.ts` จาก Frontend ผ่าน 14/14 รวม deterministic generation, metadata-only drift และ check ที่ไม่แก้ tracked outputs โดยใช้ tests เดิม ไม่เพิ่ม test ที่คัดลอก hash ของ generated file

ผล CI ของ head ล่าสุดและหลักฐานก่อน/หลังให้ยึด [PR #67](https://github.com/parinyadagon/finance-tracker/pull/67) และ Resources ของ [PAR-239](https://linear.app/parinyadagon/issue/PAR-239) Workflow ปัจจุบันตั้ง `FINANCE_CI_PAUSE_RUNTIME_TESTS=true` จึงต้องแยก runtime tests ที่พักไว้จาก checks/builds ที่รันจริง ผล CI สีเขียวไม่แทน full-stack runtime proof หรือ owner acceptance ผล FT-19A ด้านล่างเป็นรอบ local ก่อน middleware refactor ส่วน refactor มีผล related HTTP tests และ equivalence แยกใน issue

## Contract และขอบเขต

[Backend README](../../apps/backend/README.md#category-lifecycle-และ-management-reads-ft-19a) ระบุ endpoints, request/response/conflict fields, supported appearance, version/no-op/repeated Delete และ unknown outcome ส่วน [workflow](workflows/06-category-lifecycle/README.md), [database](../database/database-design.md) และ [architecture](../architecture/backend-architecture.md) ระบุ state/transaction/lock boundaries

การเขียนใหม่ใช้สี 14 ค่าและ icon 17 ค่าจาก catalog เดิม โดยไม่บีบ response/conflict หรือ Domain reconstitution ของ appearance ในข้อมูลเก่า Metadata edit เพิ่ม version แม้ค่าเดิม Same-state Archive/Unarchive กับ version ปัจจุบันไม่เขียน row Stale ทุก operation ได้ conflict ก่อน state/protection Delete ซ้ำได้ 404 `first_used_at` เป็น permanent marker และเปลี่ยนได้โดยไม่เพิ่ม lifecycle version จึงต้องตรวจใหม่หลัง lock

Create ต้องเตรียม default categories ผ่าน `/api/onboarding/prepare` ก่อน มิฉะนั้นตอบ 409 `ONBOARDING_REQUIRED` โดยไม่เขียน row เพื่อป้องกัน custom category ยึดชื่อระบบก่อน seed การเตรียมแล้วสร้างหมวดก่อนบัญชีแรกทำได้ตาม ONB-01/04 เมื่อพบหมวดระบบทั้งสอง type แล้ว preparation retry และ first-account completion ไม่ seed ซ้ำ จึงรักษาหมวดทั่วไปที่ rename/delete ระหว่าง Onboarding; Lifecycle writes ไม่ re-seed หมวดทั่วไปที่ผู้ใช้ลบไปแล้ว

Category commands ไม่มี idempotency receipt เมื่อ commit/response ไม่แน่ชัดให้อ่าน detail/management ก่อนผู้ใช้ตัดสินใจ intent ใหม่ การพบชื่อเดิมหลัง Create ไม่พิสูจน์ command identity และ 404 หลัง Delete ไม่บอกว่าใครลบ

## คำสั่งและสถานะผลตรวจ

| คำสั่งจาก repository | ผล |
|---|---|
| `bash infra/app.sh generate-contracts` | ผ่าน exit 0, 107 artifacts รวม DTO/7 schema roots/standalone validators/registry/manifest |
| `go test -count=1 -v -run '^TestCategoryLifecycle' ./internal/ledger/domain ./internal/ledger/application ./internal/ledger/adapter/postgres ./internal/ledger/adapter/http ./internal/ledger/adapter/http/contracts` จาก `apps/backend` พร้อม Dev PostgreSQL env ตาม `infra/app.sh check --database` | ผ่าน exit 0; PostgreSQL ใช้ isolated schemas จริง ไม่มี skip ส่วน final source หลังแก้ preparation ตรวจซ้ำครบใน Ledger suites ด้านล่าง |
| `bash infra/app.sh check --database` | Go/PG/runtime grants, contracts 107 artifacts, lint/typecheck, static 175/175 และ runtime 3433/3433 ผ่าน; คำสั่งจบ exit 1 เฉพาะ Next build ติดต่อ Google Fonts ไม่สำเร็จ |
| `corepack pnpm build` จาก `apps/frontend` | retry ผ่าน exit 0 โดยไม่เปลี่ยน source/env/TLS; มี standalone output |
| `go run ./cmd/archcheck`, `go vet ./...`, `go test -count=1 -v ./internal/ledger/domain ./internal/ledger/application ./internal/ledger/adapter/http ./internal/ledger/adapter/http/contracts ./internal/ledger/adapter/postgres`, API/migrator builds และ `node tools/contracts.mjs check` | final source หลังแก้ PG preparation ผ่าน exit 0 ทุกส่วน รวม Onboarding/Category/financial regressions ไม่มี PostgreSQL skip; manifest เดิมและ Frontend source ไม่เปลี่ยน จึงไม่รัน Frontend suites ซ้ำ |
| `bash infra/app.sh preview` | ผ่าน exit 0; API/Web/PostgreSQL healthy, build จาก final source |
| `bash infra/app.sh cert-export` | ผ่าน exit 0; ใช้ public root CA สำหรับ verified TLS |
| `python apps/backend/test/category_lifecycle_https_check.py --ca infra/.state/caddy-root.crt --report .audit/ft19a/https.json --clone-auth-fixture` | ผ่าน exit 0: 15 checks, 128 verified HTTPS requests/receipts; สอง synthetic users cleanup แล้ว; source/manifest hash ตรง final freeze |
| `bash infra/app.sh smoke --mode preview` | ผ่าน exit 0: verified TLS, Web/Next asset, liveness/readiness 200, routing/error envelope |
| Markdown/relative targets, HTML notes และ `git diff --check` | ผ่าน manual content/diff checks และ relative targets ไม่มีไฟล์หาย |

Full command ไม่ได้ exit 0 ในรอบ font fetch failure ผล component checks และ build retry รายงานแยกตามจริง ไม่มี TLS bypass หรือ font mock ผล local รอบนี้ไม่แทน CI ของ PR #67 ให้ดูผลล่าสุดตามส่วนการแก้ CI ด้านบน

แนบ `par-239-validation-20261106.zip` ใน Resources ของ [PAR-239](https://linear.app/parinyadagon/issue/PAR-239) แล้ว มีหลักฐาน 38 ไฟล์และ `manifest.json` ดาวน์โหลดกลับตรวจ CRC, hashes รายไฟล์ และ SHA-256 ของ archive ตรงกันที่ `fd48aeda59571c8d5464993ab9b9c50ab690a19c84a99650256ede009377df0b` ขนาด 83,263 bytes หลักฐานการรันอยู่ใน ignored local artifacts และ attachment เท่านั้น ไม่มี logs/reports จากแต่ละรอบใน commit

| ไฟล์ภายใน archive | ผลที่รองรับ |
|---|---|
| `focused-category-final.log`, `affected-ledger-after-onboarding.log`, `focused-schema-final.log`, `focused-validator-final.log` | final Category/Onboarding/financial regressions, concurrency/fault/rollback, strict requests และ legacy responses |
| `preparation-regression-before.log`, `preparation-regression-after.log` | reproduction ก่อนแก้และผลหลังแก้การคืนหมวดทั่วไปโดย preparation retry/first-account completion |
| `full-check-database-final.log`, `frontend-build-retry.log`, `generate-contracts-final.log` | แยก full command exit 1 จาก font fetch, build retry exit 0 และ component checks/drift ที่ผ่านจริง |
| `preview.log`, `https.json`, `https.log`, `smoke-preview.log` | Preview/TLS/API/PostgreSQL proof ของผู้ implement และ smoke |
| `lead-focused.log`, `lead-https.json`, `lead-https.log`, `lead-verification.json` | lead รัน focused suite และ actual HTTPS ซ้ำหลังผู้ implement ส่งมอบ ทั้งสองคำสั่ง exit 0, 128 receipts/15 checks, cleanup สำเร็จและ source/manifest ตรงกัน |
| `source-freeze.json`, `source-binding-final.json`, `reviews/`, `review-index.json`, `decisions.tsv`, `owner-decisions.tsv` | source binding และ independent source/comment/trail reviews; ทุก reviewer ใช้ `gpt-6.1-sol` โมเดลเดียวกันตาม AGENTS.md |

Independent reviews ไม่พบ material finding ที่ยังไม่แก้ โดยแยก source review, execution evidence และ owner acceptance รอบ diagnostic แรกถูกเขียนทับและไม่มี original raw log ใน archive มีบันทึกข้อจำกัดตามจริง ไม่สร้าง raw log ย้อนหลัง

## Mapping ราย Test case และ CAT

ชื่อย่อด้านล่างคือ source tests ใน [Domain](../../apps/backend/internal/ledger/domain/category_lifecycle_test.go), [application](../../apps/backend/internal/ledger/application/category_lifecycle_test.go), [PostgreSQL lifecycle](../../apps/backend/internal/ledger/adapter/postgres/category_lifecycle_repository_integration_test.go), [PostgreSQL races/history](../../apps/backend/internal/ledger/adapter/postgres/category_lifecycle_races_integration_test.go), [HTTP](../../apps/backend/internal/ledger/adapter/http/category_lifecycle_handler_test.go), [schema](../../apps/backend/internal/ledger/adapter/http/contracts/category_lifecycle_schema_test.go) และ [standalone validators](../../apps/frontend/test/managed-category-contract.test.ts) มี prefix `TestCategoryLifecycle` ยกเว้น Vitest

| TC | CAT และหลักฐานที่ตรวจ | สถานะ |
|---|---|---|
| A01 | CAT-01–03: MetadataNormalizationProtectionAndLists สร้างทั้งสอง type/version 1; existing transaction reference validators ตรวจ type ข้ามกัน | ผ่าน focused และ final Ledger regressions |
| A02 | CAT-12: trim/NFC/casefold/blank/50–51 codepoints, NameAndVersionRaces; ต่าง type และ owner ใน HTTPS | ผ่าน PostgreSQL/HTTP และ actual HTTPS |
| A03 | CAT-02: catalog sets เดิม, application/HTTP validation, SchemaRequestAdmissionAndLegacyResponses และ Vitest reject invalid request enums | ผ่าน Go และ standalone/full Frontend suites |
| A04 | CAT-02: identical/archived edit เพิ่ม version, recovery; PermanentUsageAndRetainedReferenceFallback แก้ used metadata; strict HTTP ปฏิเสธ immutable/unknown fields | final focused ผ่าน |
| A05 | CAT-07/11: Domain exact canonical system name, both types protection/customization, preparation retry; FreshOwnerCannotHijackSystemOtherBeforePreparation ตรวจ zero-write ก่อน prepare, สร้างก่อนบัญชีแรกหลัง prepare; PreparationRetryPreservesCustomizationBeforeFirstAccount ตรวจ delete/rename ไม่ถูกสร้างกลับหลัง prepare retry และ Complete; ป้องกันเฉพาะ system flag | ผ่าน PostgreSQL/HTTP และ actual HTTPS |
| A06 | CAT-04/09: unused/used Archive, collision rollback/rename/Unarchive, same-state no-op | ผ่าน PostgreSQL/HTTP และ actual HTTPS |
| A07 | CAT-04/06: UnusedArchivedDelete ตรวจ active/archived eligibility, retained soft-delete fallback, move/soft-delete/physical DELETE แล้ว permanent marker ยังห้ามลบ | focused ผ่าน |
| A08 | CON-01–05: stale Edit/Archive/Unarchive/Delete snapshot, version exhaustion, metadata increment, no-op ordering, repeat Delete 404 | ผ่าน PostgreSQL/HTTP และ actual HTTPS |
| A09 | ownership/auth/CSRF/strict JSON/missing target, safe diagnostics และ owner-only management/conflict | ผ่าน PostgreSQL/HTTP และ actual HTTPS |
| A10 | CAT-12: Create/Create, Create/Edit, Create/Unarchive, rename-swap refusal, same-version lifecycle race จบภายใน timeout ไม่มี lost update | actual PostgreSQL ผ่าน; ไม่อ้างว่าเคย reproduce baseline deadlock |
| A11 | CAT-04/06: FinancialAdmissionRaceMatrix ครบ 16 schedules: income/expense × first-use/reference-move × Archive/Delete × winner ทั้งสองลำดับ; ใช้ channels หลัง actual SQL locks และตรวจ PostgreSQL waiter ก่อน release; ทั้งสอง winner ตรวจ target state/version/marker, unrelated categories/markers, exact transaction payload/version/owner/reference และ Create claim/result พร้อม derived balance -900/-1100; rejected writer คง Account/Transaction/claim snapshot เดิม | actual PostgreSQL ผ่าน |
| A12 | CAT-05/08/10: used archive, historical edit retains old category, reference move/active admission และ Delete/Undo; existing regression ตรวจ active preferences, detail/list/filter labels และ Transfer/Adjustment ไม่มี category | ผ่าน final Ledger regressions และ actual HTTPS |
| A13 | RollbackAtWriteResponseAndActualCommit ครบ 15 cases: Create/Edit/Archive/Unarchive/Delete × post-write/pre-response/actual deferred COMMIT failure โดยต้องพบ SQLSTATE P0001 และ sentinel ตรง boundary; เปรียบเทียบ full Category/Account/Transaction rows ไม่ใช่ mock SQL; HTTPS deliberate body-discard → latest detail/SQL read | ผ่าน PostgreSQL fault และ actual HTTPS body-discard/read |
| A14 | schema roots/generated inventory/drift/legacy response compatibility, runtime grants narrow UPDATE/DELETE และ denied immutable/table-wide UPDATE/DDL/TRUNCATE; request schemas ปฏิเสธ additional properties โดยไม่ปิด response compatibility | ผ่าน Go/standalone/drift/runtime grants และ final affected checks |

HTTPS ใช้หนึ่ง real Sign Up และ guarded password-hash copy ไปยัง synthetic foreign user แล้ว Login จริงทั้งสอง identity โดยไม่ reset rate-limit counters Snapshot ของ Account/Transaction/claims คงเดิมข้าม used Archive/Unarchive พร้อม persisted payload/version/owner/reference และ literal derived balance 1100/1000 ก่อน cleanup สอง users สำเร็จ

Fault wrapper หลัง write และก่อน transaction callback คืนค่าเป็น failure ก่อน COMMIT; ไม่มี post-write database reread ที่ต้องสร้างเพื่อส่ง representation จาก aggregate ส่วน deferred trigger เกิดที่ PostgreSQL COMMIT จริงและ rollback ถูกตรวจจาก persisted rows ผลนี้ไม่พิสูจน์ว่า commit error ทุกแบบ rollback ได้ ภาวะ response-body loss จะรายงานแยกจาก injected DB fault และไม่อ้างว่าเป็นการตัด network wire

## เกณฑ์ตรวจรับและสิ่งที่ยังรอ

| AC | ผลทางเทคนิค/สถานะ |
|---|---|
| 1 | API/DTO/read/error/unknown-outcome contract และ CAT/TC mapping มี source ที่ตรวจได้; แยก UI/C/Budget |
| 2 | lifecycle/protection/normalization/usage/history มี actual Domain/application/HTTP/PostgreSQL tests; final Ledger regressions และ actual HTTPS ผ่าน |
| 3 | concurrency/rollback ผ่าน focused PostgreSQL; generated validators/runtime grants/drift ผ่าน; native build retry ผ่านหลัง transient font fetch failure |
| 4 | Backend/database/architecture/workflow/index ปรับตาม implementation; manual validation/link/diff checks ผ่าน |
| 5 | ส่งตรวจใน [PR #67](https://github.com/parinyadagon/finance-tracker/pull/67) จาก branch `codex/ft19a-category-lifecycle` พร้อม verified attachments ข้อมูล commits, CI และสถานะส่งตรวจให้ยึดบันทึกล่าสุดใน [PAR-239](https://linear.app/parinyadagon/issue/PAR-239) หยุดก่อน merge และ owner acceptance ยังรอ |

Owner acceptance ไม่ถูกแทนด้วย agent/CI และไม่ติ๊กเกณฑ์รวม parent/B/C ไม่เปลี่ยนเป็น Done หรือ merge จากผลชุดนี้
