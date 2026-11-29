# Backend

[FT-19C validation](../../docs/product/ft-19c-validation.md) บันทึก focused PostgreSQL, full local checks/Linux race และผลรวม C-owned HTTPS/browser/API/SQL ที่ตรวจจริง โดยแยก Budget runtime, remote CI และ owner acceptance ที่ยังรอ

FT-19A เพิ่ม Category lifecycle Backend/API และ management reads แล้ว รายละเอียด contract และขอบเขตหลักฐานอยู่ใน [FT-19A validation](../../docs/product/ft-19a-validation.md) ส่วน Category UI, ผลรวม B/C และ Budget ยังไม่อยู่ในงานนี้

## Category lifecycle และ management reads (FT-19A)

[CategoryLifecycleService](internal/ledger/application/category_lifecycle.go) ใช้ transaction/store เฉพาะ Category และ [Domain Category](internal/ledger/domain/category.go) ถือ metadata/state transitions, system protection, version bounds และ permanent usage guard [PostgreSQL adapter](internal/ledger/adapter/postgres/category_lifecycle_repository.go) ใช้ READ COMMITTED, owner/type name-admission advisory lock ก่อน Category row lock สำหรับ Create/Edit/Unarchive รวม default preparation โดยไม่ล็อก Account หรือ Transaction หลัง Category

| Method | Path | Request และ success |
|---|---|---|
| POST | `/api/categories` | `{type,name,color,icon}` → 201 `{category}` |
| GET | `/api/categories/management` | 200 `{categories:[]}` ทั้ง income/expense และ active/archived ของ owner |
| GET | `/api/categories/:id` | 200 `{category}` |
| PATCH | `/api/categories/:id` | `{version,name,color,icon}` → 200 `{category}` ทั้ง active/archived |
| POST | `/api/categories/:id/archive` | `{version}` → 200 `{category}` |
| POST | `/api/categories/:id/unarchive` | `{version}` → 200 `{category}` |
| DELETE | `/api/categories/:id` | `{version}` → 204 |

Managed Category มี `id,type,name,color,icon,version,archived,systemDefault,hasBeenUsed` ไม่มี owner หรือ timestamps ส่วน 409 `RESOURCE_CONFLICT` มี `currentVersion,currentCategory` เพิ่มจาก public error envelope การเขียนใหม่รับสี 14 ค่าและ icon 17 ค่าใน [catalog](internal/ledger/application/default_category_catalog.go) ส่วน response/conflict และ reconstitution อ่าน appearance เดิมได้ Request JSON ปฏิเสธ unknown fields และไม่รับการเปลี่ยน type/system flag/usage marker

Edit เพิ่ม version แม้ metadata เหมือนเดิม Archive/Unarchive ที่ state เดิมกับ version ปัจจุบันคืนค่าเดิมโดยไม่ UPDATE แต่ stale ทุกคำสั่งได้ 409 ก่อนตรวจ state/protection Delete ซ้ำได้ 404 เมื่อไม่พบ หมวดระบบ `อื่น ๆ` ทั้งสอง type คงชื่อ canonical แบบ exact หลัง trim/NFC และห้าม Archive/Delete แต่แก้ appearance ได้ การใช้ครั้งแรกอาจเปลี่ยน `hasBeenUsed` โดยไม่เพิ่ม lifecycle version

Create ต้องเตรียม default categories ผ่าน `/api/onboarding/prepare` ก่อน มิฉะนั้นตอบ 409 `ONBOARDING_REQUIRED` โดยไม่เขียน row เพื่อป้องกัน custom category ยึดชื่อระบบก่อน seed การเตรียมแล้วสร้างหมวดก่อนบัญชีแรกทำได้ตาม ONB-01/04 เมื่อพบหมวดระบบทั้งสอง type แล้ว preparation retry และ first-account completion ไม่ seed ซ้ำ จึงรักษาหมวดทั่วไปที่ rename/delete ระหว่าง Onboarding; Lifecycle writes ไม่ re-seed หมวดทั่วไปที่ผู้ใช้ลบไปแล้ว

ไม่มี category idempotency receipt หาก commit/response ไม่แน่ชัดให้ GET detail/management ก่อนตัดสินใจ intent ใหม่ ห้าม retry mutation อัตโนมัติ ชื่อที่ตรงหลัง Create ไม่พิสูจน์ command identity และ 404 หลัง Delete บอกเพียงว่าไม่มี resource แล้ว Picker routes เดิม `/api/categories/income` และ `/api/categories/expense` คง active-only shape

Runtime categories มี SELECT/INSERT/DELETE และ UPDATE เฉพาะ `name,name_normalized,color,icon,archived_at,version,updated_at,first_used_at` โดย immutable columns, table-wide UPDATE, DDL และ TRUNCATE ยังถูกปฏิเสธ ไม่มี schema migration ใหม่


FT-18A เพิ่ม Account lifecycle Backend และ management reads แล้ว รายละเอียด contract และข้อจำกัดของ FT-18B/C อยู่ใน [FT-18A validation](../../docs/product/ft-18a-validation.md) โดยไม่มี schema migration ใหม่

## Account lifecycle และ management reads (FT-18A)

[AccountLifecycleService](internal/ledger/application/account_lifecycle.go) ใช้ `AccountLifecycleStore`/`AccountLifecycleTransaction` แยกจาก Onboarding และ active account edit เดิม [FinancialAccount](internal/ledger/domain/account.go) ถือ versioned transitions และ permanent usage guard ส่วน application ตรวจ last-active และยอดที่ยืนยัน [PostgreSQL adapter](internal/ledger/adapter/postgres/account_lifecycle_repository.go) ใช้ owner advisory fence เดียวกับ Create/Onboarding ก่อนค้น target รวม active IDs ล่าสุด แล้วล็อกเรียง ID จากน้อยไปมาก โดยไม่ล็อก Auth rows

| Endpoint | Request | Success |
|---|---|---|
| `GET /api/accounts/management` | Session owner | `200 {asOf,accounts:[ManagedAccountResponse]}` รวม active และ archived |
| `POST /api/accounts/:id/archive` | `{version,acknowledgedBalanceMinor}` | `200 {asOf,account}` |
| `POST /api/accounts/:id/unarchive` | `{version}` | `200 {asOf,account}` |
| `PATCH /api/accounts/:id/archived-metadata` | `{version,name,type}` | `200 {asOf,account}` ของบัญชี archived |
| `DELETE /api/accounts/:id` | `{version}` | `204` เมื่อไม่เคยใช้ ไม่มี retained reference และไม่ลบ active สุดท้าย |

`ManagedAccountResponse` มีแปด fields เดิมของ `AccountSummaryResponse` และ `archived` boolean จาก `archived_at` โดย balance เป็น signed int64 decimal string ที่ derive จาก ledger ไม่มี mutable `current_balance` ส่วน `GET /api/accounts` และ DTO เดิมยังคืน active เท่านั้นและมีแปด fields เท่าเดิม ตัวเลือกสร้างรายการใหม่, Reconciliation, form preferences และ Onboarding gate คง active-only

FT-18B กำหนด `tstype:",extends"` บน embedded summary เพื่อให้ generated TypeScript เป็น flat representation เดียวกับ JSON และ generated validator โดยมี [compile/runtime contract fixture](../frontend/test/managed-account-contract.test.ts) ป้องกัน regression

Archive ต้องส่ง `acknowledgedBalanceMinor` เป็น signed decimal string ภายใน int64 รวมศูนย์และค่าติดลบ เมื่อได้ locks ครบ transaction `READ COMMITTED` อ่าน decision `asOf` จาก statement ใหม่ แล้วคำนวณยอดที่ cutoff นั้น หลังเขียนอ่าน response ด้วย cutoff เดิม จึงไม่รวม future transaction ที่เริ่มมีผลระหว่าง decision กับ response ต่างจาก management list ที่ใช้ read-only `REPEATABLE READ`, อ่าน cutoff ก่อน แล้วอ่านทุกบัญชีใน MVCC snapshot เดียว รวมกรณียังไม่มีบัญชี

ตรวจ stale version ก่อน state/no-op และ acknowledgment เสมอ `409 RESOURCE_CONFLICT` คืน `{code,message,fieldErrors,requestId,currentVersion,reason,asOf,currentAccount}` โดย `reason` เป็น `version_changed` หรือ `balance_changed` กรณี balance เปลี่ยนจากธุรกรรมหรือเวลาผ่านอาจมี `currentVersion` เท่าเดิม และไม่มี write ต้องให้ผู้ใช้ตรวจยอดและยืนยันใหม่ ไม่ refresh version หรือยอดแล้ว resubmit อัตโนมัติ และไม่ถือ locks ระหว่างรอผู้ใช้

Archive ที่ archived อยู่แล้ว หรือ Unarchive ที่ active อยู่แล้วและ version ปัจจุบัน คืน `200` snapshot โดยไม่เขียน ไม่เพิ่ม version หรือ `updated_at` แม้ version เต็ม `MaxInt32` ส่วน stale intent ยัง `409` และ transition ที่ต้องเพิ่ม version เมื่อเต็มคืน `422` ที่ `version: ["invalid"]` Delete ที่หายไปแล้วคืน `404` ไม่ถือเป็น receipt ของคำสั่งเดิม เมื่อ outcome ไม่แน่ชัดให้ใช้ management read ตรวจ state ล่าสุดก่อนตัดสินใจใหม่ ไม่มี command receipt/token store

Unarchive ชื่อชน active หลัง trim/NFC/case fold คืน `422 name: ["duplicate"]` และ rollback ผู้ใช้แก้ `name`/`type` ผ่าน archived-metadata ด้วย version ล่าสุด แล้วส่ง Unarchive ใหม่ได้ Metadata endpoint ไม่รับ opening/date/status/owner fields และรักษา `first_used_at` ส่วน active PATCH เดิมยังคืน `404` สำหรับ archived account

Missing/foreign target คืน `404` เหมือนกัน Last-active คืน `422 accountId: ["last_active"]` และ used account หรือ retained reference ทุก state คืน `422 accountId: ["used"]` สำหรับ Delete โดย permanent `first_used_at` ยังป้องกันหลังย้าย, soft-delete และ physical cleanup การเปลี่ยน lifecycle ไม่แตะ transactions หรือ opening/date และ historical edits รวม Transfer role swaps, Delete/Undo ทั้งสี่ประเภท และ Adjustment reason-only ยังใช้ original archived references ตามเดิม

[HTTP DTO](internal/ledger/adapter/http/account_lifecycle_dto.go), [build-only overlays](internal/ledger/adapter/http/contracts/account_lifecycle_schema.go) และ [catalog](cmd/contractschema/registry.go) เพิ่ม managed-account, managed-account-snapshot, managed-accounts และ managed-account-conflict roots ใช้ `bash infra/app.sh generate-contracts` สร้าง tygo, JSON Schema, standalone validators, registry และ manifest จริง ไม่มี UI integration ของ FT-18B ในงานนี้

Provisioning หลัง `up` ให้ runtime `DELETE` บน `accounts` เพิ่มจาก SELECT/INSERT/UPDATE โดยไม่เพิ่ม DDL/TRUNCATE สิทธิ์เดิมของตารางอื่นคงเดิม [HTTPS proof driver](test/account_lifecycle_https_check.py) ใช้ verified Caddy CA และตรวจ Compose owner ก่อนสร้าง unique `par236_` fixtures ลบเฉพาะ fixtures ของรอบนั้นหลังจบ ไม่ reset rate-limit counters รายละเอียดผลรันและสิ่งที่ยังไม่ได้รันอยู่ใน validation document

แนวทางชื่อไฟล์ production, tests และ shared helpers ใน `internal` อยู่ใน [Backend internal conventions](../../docs/architecture/backend-internal-conventions.md) การจัดไฟล์คง Go packages และ public API เดิม

PAR-131 เพิ่ม Transfer create API และการแก้ข้าม Income/Expense/Transfer ใน Backend แล้ว หนึ่ง Transfer เก็บเป็นหนึ่ง transaction row และใช้ Delete/Undo เดิมกับทั้งสองบัญชี รายละเอียด API อยู่ใน [Transfer และ conversion](#transfer-และ-conversion-par-131) ส่วนการตรวจรับ UI และผลรวมยังรอ validation ของงานนี้

PAR-225 เพิ่ม build-only Auth/Platform overlays ใน [catalog](cmd/contractschema/registry.go) เดิม ไม่เปลี่ยน DTO wire fields หรือเพิ่ม schema dependencies เข้า production API ดู [inventory และ compatibility](../../docs/architecture/auth-platform-response-validation.md).

PAR-223 เพิ่ม build-only Transaction overlays อีกเก้า roots และ nested DTO nullability ใน renderer โดยไม่เปลี่ยน HTTP wire fields หรือ SQL ดู [inventory และ compatibility](../../docs/architecture/transaction-response-validation.md).

PAR-221 เพิ่ม [build-only endpoint overlay](internal/ledger/adapter/http/contracts/transaction_detail_schema.go), [platform schema renderer](internal/platform/contractschema/renderer.go) และ [CLI catalog](cmd/contractschema/registry.go) เพื่อ generate JSON Schema จาก actual Go DTO โดยไม่เพิ่ม schema hooks/dependencies ใน production HTTP package Wire fields และ tygo outputs เดิมคงเดิม ดู [pipeline/compatibility/status](../../docs/architecture/schema-generation-pilot.md) และ [DEC-0010 accepted](../../docs/decisions/0010-generated-schema-compatibility-pilot.md)

PAR-224 เพิ่ม [AccountSummary overlay](internal/ledger/adapter/http/contracts/account_summary_schema.go) ใน catalog เดิม โดย derive shape จาก `AccountSummaryResponse` และรักษา response acceptance ของ Frontend เดิม แยกจาก Detail constraints ไม่เปลี่ยน Go DTO, API, request validation, SQL หรือ balance calculation ดู [ขอบเขตและผลตรวจ migration](../../docs/product/account-schema-validation.md)

FIX-07 เชื่อม Ledger/PostgreSQL, Platform Idempotency และ cleanup worker กับ safe diagnostics โดยเก็บ cause ภายในและแสดงเฉพาะ fixed operation/category ดู [ผล checks, fault/retry evidence และ owner checklist](../../docs/product/fix-07-validation.md)

FIX-05 แยก lifecycle SQL ของ Delete/Undo จาก detail query โดยคง owner scope, token lookup และ transaction locks ดู [ผล validation และ owner checklist](../../docs/product/fix-05-validation.md)

FT-14 เพิ่ม Delete/Undo สำหรับ Transaction ทั้งสี่ประเภทที่จัดเก็บอยู่ และ cleanup worker ใน Go API แล้ว ดู [ผล validation และข้อจำกัด](../../docs/product/ft-14-validation.md) ซึ่งแยกจาก owner acceptance

ผลตรวจรวมโครงสร้าง Ledger/Auth, JSON decoding และ Transaction route logging ของ BE-R01–R04 อยู่ใน [Backend refactor validation](../../docs/product/backend-refactor-validation.md) พร้อม checklist เจ้าของของ PAR-200/PAR-195

Go API ของ Finance Tracker ปัจจุบันมี Backend Foundation, Auth lifecycle ตั้งแต่ Public Sign Up ถึง Change Password และ Ledger foundation/application/persistence/HTTP สำหรับ Onboarding, การสร้างบัญชีการเงินหลายบัญชี และการแก้บัญชีพร้อม version conflict: configuration, PostgreSQL connection pool ผ่าน SQLx/pgx, embedded Goose migrations, schema-aware JSON health endpoints, CSRF bootstrap/request protection, PostgreSQL rate-limit guard, atomic session mutation, generated TypeScript contracts, request ID, structured logging, panic recovery และ graceful shutdown พร้อม Air สำหรับ Dev และ Docker image สำหรับ Preview

Health endpoints เชื่อมกับ [Frontend](../frontend/README.md) ผ่านหน้า `/system-status` แล้ว Auth boundary มี CSRF bootstrap, cookie policy, Origin/Fetch Metadata guard, safe error envelope, Public Sign Up, Login ด้วย email/username, session rotation/expiry, Logout และ Change Password ที่เปลี่ยน hash พร้อมยกเลิกทุก session แบบ atomic Frontend มี Settings สำหรับดู profile แบบ read-only และเรียก Change Password แล้ว Ledger มี Onboarding HTTP API สำหรับเตรียม default categories แบบ idempotent, สร้างบัญชีแรกแบบ atomic/concurrency-safe, เพิ่มบัญชีหลัง Onboarding, อ่าน active accounts และแก้บัญชีแบบ optimistic concurrency; Frontend ใช้ generated Ledger contract ในฟอร์ม Onboarding, account gate, Dashboard เริ่มต้น และหน้าดู/เพิ่ม/แก้หลายบัญชีที่ `/settings/accounts` แล้ว FT-10A–C มี Transaction/Idempotency schema, Income Domain/application/PostgreSQL capability, authenticated Income HTTP API และ read views ขั้นต่ำสำหรับหมวดรายรับ รายการล่าสุด และ derived account balance แล้ว FT-10D เพิ่ม UI สำหรับสร้าง Income และอ่านรายการล่าสุด; FT-11A เพิ่ม Expense Domain/application/PostgreSQL/HTTP และ generated contracts พร้อมอ่านหมวดรายจ่าย ส่วน `budgets`, mutable `current_balance`, API สำหรับ Budget/Report เต็มรูปแบบยังไม่มี ผลตรวจ full-stack และสิ่งที่รอตรวจรับ FT-09 อยู่ใน [บันทึก validation](../../docs/product/ft-09-validation.md) ส่วน [PRD](../../docs/product/prd-thai.md) เป็น source of truth ของ requirements และ business rules

## โครงสร้างที่มีอยู่

FT-12A เพิ่ม Transaction list Backend/API สำหรับค้นหา/กรอง/เรียง/แบ่งหน้า และตัวเลือกกรองรวม archived references พร้อม generated contracts แล้ว รายละเอียดอยู่ใน [Transaction list API](#transaction-list-api-และ-filter-options-ft-12a) และ [ผล validation](../../docs/product/ft-12a-validation.md) ส่วน UI/URL state และตรวจรับรวมอยู่ FT-12B/FT-12C

| ตำแหน่ง | หน้าที่ |
|---|---|
| [cmd/api](cmd/api/main.go) | Composition root: อ่าน configuration, ประกอบ dependencies และจัดการ HTTP server กับการปิด process |
| [cmd/migrate](cmd/migrate/main.go) | CLI แบบ forward-only สำหรับ `migrate up` และ `migrate status` |
| [cmd/smoke](cmd/smoke/main.go) | โปรแกรมตรวจ HTTPS ผ่าน Caddy โดยตรวจ root CA, hostname, Web/assets, health responses และ routing |
| [migrations](migrations/embed.go) | SQL migrations ที่ embed ใน migrator; versions 1–3 เป็น Auth persistence, version 4 เพิ่ม `accounts`/`categories`, version 5 เพิ่ม `transactions`, version 6 เพิ่ม `idempotency_records` และ version 7 ปรับ indexes สำหรับ Transaction list และ version 8 เพิ่ม owner-scoped Undo lookup index |
| [internal/auth/application](internal/auth/application/) | Use cases, policies และ output ports ของ Sign Up, Login, session lookup, Logout, Change Password และ rate limiting โดย hash raw token/key ก่อนออกจาก application boundary |
| [internal/auth/adapter/password](internal/auth/adapter/password/) | Argon2id hash/verify และ bounded concurrency/cancellation โดย implement password ports ของ application |
| [internal/auth/adapter/http](internal/auth/adapter/http/) | Auth HTTP routes/DTOs, request validation และ session/CSRF cookie handling |
| [internal/auth/adapter/postgres](internal/auth/adapter/postgres/) | PostgreSQL adapters สำหรับ session, registration, login, logout, password change, rate limiting และ Auth schema readiness |
| [internal/ledger/domain](internal/ledger/domain/) | Domain types/invariants ขั้นต่ำของ Financial Account, Category, signed Opening Balance, normalized names, date-only value object และ Income/Expense/Transfer Transaction/AmountMinor/TransactionNote ที่ตรวจ ownership, active references และเวลา Asia/Bangkok โดยรับ server clock จาก caller |
| [internal/ledger/application](internal/ledger/application/) | Default category catalog, Onboarding/เพิ่ม/แก้บัญชี use cases, transaction ports, Income/Expense use cases ที่ใช้ orchestration ร่วมเพื่อประสาน atomic claim/locking/replay/rollback และ read-view ports สำหรับหมวด/รายการล่าสุด/บัญชี |
| [internal/ledger/adapter/http](internal/ledger/adapter/http/) | Authenticated Onboarding/account/Income/Expense/Transfer/read routes, strict JSON decoding, decimal-string DTOs และ safe error mapping รวม idempotency/version conflict |
| [internal/ledger/adapter/postgres](internal/ledger/adapter/postgres/) | Ledger schema readiness, repositories สำหรับ default categories/บัญชี/create Income/Expense/Transfer และ owner-scoped read views ที่ derive balance จาก Opening Balance กับ non-deleted Transactions |
| [internal/platform/config](internal/platform/config/config_loader.go) | อ่านและตรวจ environment configuration |
| [internal/platform/health](internal/platform/health/readiness_checker.go) | ประสาน PostgreSQL ping และรวม migration/Auth/Ledger/Platform idempotency schema checks ภายใน timeout เดียว |
| [internal/platform/httpapi](internal/platform/httpapi/server.go) | Echo routes, error responses และ middleware; transport DTO อยู่ใน [platform_dto.go](internal/platform/httpapi/platform_dto.go) |
| [internal/platform/idempotency](internal/platform/idempotency/schema_readiness_checker.go) | Schema readiness, transaction-bound Store port และ PostgreSQL adapter สำหรับ atomic claim/fresh replay read/finalize metadata |
| [internal/platform/migrations](internal/platform/migrations/runner.go) | ประกอบ Goose provider, advisory session lock และ least-privilege runtime grants |
| [internal/platform/postgres](internal/platform/postgres/connection_pool.go) | สร้าง SQLx connection pool ผ่าน pgx stdlib โดยไม่บังคับต่อฐานข้อมูลตอน startup |
| [tools](tools/go.mod) | Go module แยกสำหรับเครื่องมือพัฒนา: Air และ tygo |
| [.air.toml](.air.toml) | กติกาการ watch source และ compile/restart API ใน Dev |
| [Dockerfile](Dockerfile) | Build Go binary และสร้าง runtime image ที่ใช้ผู้ใช้ non-root |

ชื่อโฟลเดอร์คือ `apps/backend` แต่ Go module ยังคงเป็น `finance-tracker/apps/api` ตาม [go.mod](go.mod) ส่วน entrypoint คือ `cmd/api`, binary คือ `api` (`api.exe` บน Windows) และ URL ใช้ `/api/*` การเปลี่ยนชื่อโฟลเดอร์ไม่ได้เปลี่ยนชื่อเหล่านี้

## Ledger Onboarding และ Accounts application

`internal/ledger/application` ยังคงเป็น Go package เดียว แยกบริการตาม use case:

- [OnboardingService](internal/ledger/application/onboarding_service.go) รับ `AccountUnitOfWork` ผ่าน `NewOnboardingService` สำหรับ `PrepareDefaultCategories` และ `CreateFirstAccount`
- [AccountService](internal/ledger/application/account_service.go) รับ `AccountUnitOfWork` และ `AccountReader` ผ่าน `NewAccountService` สำหรับ `CreateAccount`, `UpdateAccount` และ `ListActiveAccounts`
- [ReadService](internal/ledger/application/read_views_service.go) คง constructor และ reader เดิม โดยแยก [category methods](internal/ledger/application/category_list_service.go) กับ [recent transactions](internal/ledger/application/transaction_recent_service.go) ไว้ตามหน้าที่
- [TransactionEditService](internal/ledger/application/transaction_edit_service.go) คงทั้ง `UpdateTransaction` และ [ReadTransaction](internal/ledger/application/transaction_detail_service.go) บน service เดิม โดยใช้ [reference ID ordering](internal/ledger/application/transaction_reference_ids.go) และ [transaction snapshot helpers](internal/ledger/application/transaction_snapshot.go) ร่วมกับ Transfer/Delete/Undo ตามเดิม; [transaction field validation](internal/ledger/application/transaction_validation.go) รวม pure validation/normalization และ field-error constructor ที่ใช้ร่วม ส่วน Edit version และ Transfer owner/idempotency-key validation อยู่ใน service ของแต่ละ use case
- [Account ports](internal/ledger/application/account_ports.go) กำหนด `AccountTransaction`/`AccountUnitOfWork`/`AccountReader`; owner-lock helper ร่วมอยู่ใน [account lock](internal/ledger/application/owner_lock_workflow.go) โดยรักษาลำดับ transaction เดิม; [account types](internal/ledger/application/account_types.go) คง inputs/results และ alias `CreateAccountInput = CreateFirstAccountInput`
- [Shared errors](internal/ledger/application/errors.go), [owner validation](internal/ledger/application/owner_validation.go), [account draft validation](internal/ledger/application/account_validation.go) และ [canonicalUUID](internal/ledger/application/uuid_validation.go) อยู่แยกจาก service implementation; owner validation ของ Accounts และ Transaction ยังใช้กฎเดิมของแต่ละ use case

HTTP ใช้ [RegisterOnboarding/OnboardingUseCase](internal/ledger/adapter/http/onboarding_handler.go) และ [RegisterAccounts/AccountUseCase](internal/ledger/adapter/http/account_handler.go) แยกกัน โดยแชร์ [session lookup](internal/ledger/adapter/http/session_owner_resolver.go), [JSON decoding](internal/ledger/adapter/http/json_decoder.go) และ [UUID path pattern](internal/ledger/adapter/http/uuid_path_validation.go) ภายใน Ledger adapter; URL, DTOs, error mapping และ body limit คงเดิม `tygo.yaml` exclude ไฟล์ implementation เหล่านี้เพื่อ generate เฉพาะ transport contracts

Ledger application ใช้รูปแบบเดียวกันทุก capability: outbound interfaces อยู่ใน `*_ports.go` ส่วน service orchestration และ helpers อยู่ในไฟล์ implementation ทั้งหมดยังคง package `application` เดิม ไม่เปลี่ยนชื่อ interfaces, method signatures หรือ composition root

[RegisterReadViews](internal/ledger/adapter/http/read_views_handler.go) และ [RegisterTransactionEdit](internal/ledger/adapter/http/transaction_edit_handler.go) คง route signatures และลำดับเดิม โดยส่ง dependencies ให้ private factories ที่คืน handler closures เดิม ส่วน [Transaction mapping](internal/ledger/adapter/http/transaction_mapping.go) รวม summary/detail และ public error mapping ที่ list, edit และ Delete/Undo ใช้ร่วมกัน

| Ports file | Interfaces |
|---|---|
| [account_ports.go](internal/ledger/application/account_ports.go) | `AccountTransaction`, `AccountUnitOfWork`, `AccountReader` |
| [income_create_ports.go](internal/ledger/application/income_create_ports.go) | `IncomeTransaction`, `IncomeUnitOfWork` |
| [expense_create_ports.go](internal/ledger/application/expense_create_ports.go) | `ExpenseTransaction`, `ExpenseUnitOfWork` |
| [transfer_create_ports.go](internal/ledger/application/transfer_create_ports.go) | `TransferTransaction`, `TransferUnitOfWork` |
| [income_expense_create_ports.go](internal/ledger/application/income_expense_create_ports.go) | private `categorizedTransaction` ที่ Income/Expense ใช้ร่วมกัน |
| [transaction_detail_ports.go](internal/ledger/application/transaction_detail_ports.go) | `TransactionDetailReader` |
| [transaction_edit_ports.go](internal/ledger/application/transaction_edit_ports.go) | `TransactionEditTransaction`, `TransactionEditUnitOfWork` |
| [transaction_delete_undo_ports.go](internal/ledger/application/transaction_delete_undo_ports.go) | `TransactionLifecycleTransaction`, `TransactionLifecycleUnitOfWork`, `UndoTokenGenerator` |
| [transaction_cleanup_ports.go](internal/ledger/application/transaction_cleanup_ports.go) | `TransactionCleanupStore` |
| [transaction_list_ports.go](internal/ledger/application/transaction_list_ports.go) | `TransactionListReader` |
| [read_views_ports.go](internal/ledger/application/read_views_ports.go) | `TransactionReader` |
| [transaction_form_preferences_ports.go](internal/ledger/application/transaction_form_preferences_ports.go) | `FormPreferencesReader` |

`tygo.yaml` generate จาก adapter HTTP packages เท่านั้น จึงไม่ต้องเพิ่ม excludes สำหรับไฟล์ application ports เหล่านี้ Generated Auth/Ledger/Platform transport contracts คงเดิม

PostgreSQL ใช้ concrete [Repository และ ledgerTransaction](internal/ledger/adapter/postgres/repository.go) เดียวเชื่อมหลาย ports: [Account UoW](internal/ledger/adapter/postgres/account_unit_of_work.go), [account insert/existence](internal/ledger/adapter/postgres/account_create_repository.go), [account reads/row mapping](internal/ledger/adapter/postgres/account_read_repository.go) และ [Onboarding owner lock/category preparation](internal/ledger/adapter/postgres/onboarding_repository.go) การแยกไฟล์ไม่เปลี่ยน SQL, isolation level, advisory-lock key, lock order หรือ Income/Expense replay behavior

Read views แยก [category queries](internal/ledger/adapter/postgres/category_list_repository.go), [recent transactions](internal/ledger/adapter/postgres/transaction_recent_repository.go) และ [shared transaction row](internal/ledger/adapter/postgres/transaction_row.go) ส่วน Edit แยก [UoW](internal/ledger/adapter/postgres/transaction_edit_unit_of_work.go), [update SQL](internal/ledger/adapter/postgres/transaction_edit_repository.go) และ [detail queries](internal/ledger/adapter/postgres/transaction_detail_repository.go) โดยคง receivers และ signatures เดิม

[Account mutation](internal/ledger/adapter/postgres/account_edit_repository.go) ใช้ [account locks](internal/ledger/adapter/postgres/account_lock.go) ร่วมกับ transaction use cases ส่วน [category locks](internal/ledger/adapter/postgres/category_lock.go), [reference usage markers](internal/ledger/adapter/postgres/transaction_reference_usage_repository.go), [balance range query](internal/ledger/adapter/postgres/account_balance_range_repository.go) และ [nullable time mapping](internal/ledger/adapter/postgres/time_mapping.go) อยู่ตามหน้าที่เดิม [Delete/Undo](internal/ledger/adapter/postgres/transaction_delete_undo_repository.go) ยังคง UoW และ lifecycle SQL ของตน ส่วน [expired cleanup](internal/ledger/adapter/postgres/transaction_cleanup_repository.go) ใช้ statement เดิมบน DB pool

## Edit Income/Expense Backend/API (FT-13A)

FT-13A เพิ่มอ่านรายละเอียดและแก้ Income/Expense แล้วใน Backend; หน้าจอแก้ไขและการตรวจรับรวมอยู่ FT-13B/FT-13C ผล TDG/checks และข้อจำกัดอยู่ใน [FT-13A validation](../../docs/product/ft-13a-validation.md)

- `GET /api/transactions/:id` อ่าน non-deleted transaction ของ session owner คืน fields เดียวกับ Transaction summary พร้อม `sourceAccountArchived`, `destinationAccountArchived`, `categoryArchived` และ `version`; รวม labels ของ archived references Path UUID ที่ไม่ถูกต้อง รายการที่ไม่มี/ลบแล้วหรือของผู้ใช้อื่นคืน `404 NOT_FOUND` อ่าน Adjustment ได้ แต่ห้ามแก้หรือแปลงเข้าออก Adjustment
- `PATCH /api/transactions/:id` แทน editable fields ทั้งชุด รับ `type` เป็น `income`/`expense`/`transfer`, `sourceAccountId` สำหรับ Expense หรือ `destinationAccountId` สำหรับ Income (อีกด้านต้องว่าง/ไม่ส่ง) และ `categoryId` ที่เป็น UUID; Transfer ต้องมีบัญชีทั้งสอง ID ที่ต่างกัน และต้องไม่ส่ง `categoryId` หรือส่ง null เท่านั้น รวม digit-only decimal-string `amountMinor`, optional `note`, RFC3339 `occurredAt` และ `version` ที่อ่านล่าสุด เมื่อไม่ส่ง note/ส่งค่าว่างจะล้างหมายเหตุ Success คืน detail ที่อัปเดตแล้วด้วย HTTP 200 และคง ID เดิม เพิ่ม version หนึ่งครั้ง
- Routes ใช้ session lookup เดิม; PATCH ใช้ CSRF/Origin/Fetch Metadata protection, strict JSON และ body limit 16 KiB เช่นเดียวกับ Ledger mutations ไม่มี client owner field และไม่ใช้ creation `Idempotency-Key`; UI ต้องอ่านข้อมูลล่าสุดก่อนตัดสินใจ retry เมื่อผล mutation ไม่แน่นอน
- `409 RESOURCE_CONFLICT` คืน error envelope เดิมพร้อม `currentVersion` และ `currentTransaction` (detail ล่าสุดที่ owner มีสิทธิ์อ่าน); validation คืน 422 พร้อม public field errors และ failure ไม่มี partial write อ่าน owner-scoped latest representation หลังล็อก transaction row ก่อนส่ง conflict
- Application เปิด `READ COMMITTED`, อ่าน references เดิมเพื่อวางแผนเท่านั้น → ล็อก union บัญชีเดิม/ใหม่ตาม ID → ล็อก Category references ตาม ID → fresh read/lock Transaction → ตรวจ version/account set และ Domain rules → conditional update → ตรวจยอดทุก instant ของทุกบัญชีที่ได้รับผล รวม archived/future instants → ตั้ง usage markers ของ references ใหม่ → อ่าน detail → commit หากรายการเปลี่ยนระหว่างรอ lock ให้ rollback และคืน conflict โดยไม่เพิ่ม lock ผิดลำดับ
- Archived account/category เดิมคงได้ รวมการสลับบทบาทบัญชีเดิมทั้งสองของ Transfer แต่ห้ามเปลี่ยนไปใช้ archived reference ใหม่ การย้าย references ไม่ล้าง `first_used_at` เดิม และ creation replay metadata คงเดิม; ไม่มี mutable balance/budget usage ใหม่
- Schema คง migration 7 ไม่เพิ่ม migration/dependency; migrator เพิ่ม runtime column-level UPDATE grant เฉพาะ `type`, `amount_minor`, source/destination account, category, note, occurrence, version และ updated timestamp ไม่เปิด UPDATE owner/ID/creation/Undo state หรือ DELETE ต้องรัน migrator ตาม lifecycle ก่อนเปิด API revision นี้แม้ schema migrations เป็น no-op
- Generated `UpdateTransactionRequest`, `TransactionDetailResponse` และ `TransactionConflictResponse` อยู่ใน [Ledger contracts](../frontend/lib/api/generated/ledger.ts); detail extends summary โดย JSON เป็น fields ระดับบนตาม contract test ไม่ใช่ object summary ซ้อน

Adjustment mutation และ Budget/Reports ยังไม่รวมใน API นี้ ดู [PRD](../../docs/product/prd-thai.md) และ [Edit workflow](../../docs/product/workflows/09-edit-transaction/README.md) ส่วน Delete/Undo ที่มี implementation แล้วอยู่ในหัวข้อ FT-14 ด้านล่าง

## Transfer และ conversion (PAR-131)

[TransferService](internal/ledger/application/transfer_create_service.go), [PostgreSQL adapter](internal/ledger/adapter/postgres/transfer_create_repository.go) และ [HTTP adapter](internal/ledger/adapter/http/transfer_create_handler.go) ประกอบใน `cmd/api` แล้ว ใช้ schema และ grants เดิมโดยไม่เพิ่ม migration

- `POST /api/transactions/transfer` รับ `sourceAccountId`, `destinationAccountId`, digit-only decimal-string `amountMinor`, optional `note`, RFC3339 `occurredAt` และ `Idempotency-Key` ตอบ `201 {id, version: 1}` ทั้ง create และ replay ไม่มี category หรือ fee เพิ่มอัตโนมัติ
- ทั้งสองบัญชีต้อง active และเป็นของ session owner มี ID ต่างกัน เวลาเกิดรายการต้องไม่ก่อน Tracking Start Date ของทั้งสองบัญชี และไม่เกิน server clock ห้านาที Amount/note ใช้กฎเดิม ยอดติดลบยัง valid เมื่ออยู่ใน signed `int64` range
- Canonical input normalize UUID, NFC note และ UTC instant ก่อน hash โดยใช้ operation `create_transfer` แยกจาก Income/Expense ซึ่งคง canonical bytes เดิม จอง claim ก่อนล็อกบัญชีตาม ID จากน้อยไปมาก แล้ว insert หนึ่ง row ตรวจยอดสะสมทุก instant ของทั้งสองฝั่ง รวม future instants ตั้ง usage markers ทั้งสองบัญชี และ finalize replay metadata ใน transaction เดียว
- Replay คืน ID/version จาก create เดิมแม้รายการถูกแก้หรือลบแล้ว โดยไม่ตรวจ active references ซ้ำ Key เดิมกับ canonical payload ต่างคืน `409 IDEMPOTENCY_CONFLICT` Failure ระหว่าง insert, marker, finalize หรือ commit rollback ทั้ง row, claim และ markers
- PATCH แปลงข้าม Income/Expense/Transfer ได้หกทิศทางผ่าน `TransactionReferences` และ Domain `Edit` เดียว คง ID เพิ่ม version หนึ่งครั้ง และเขียน unused account/category เป็น SQL NULL Transfer detail คืน category เป็น null และมีทั้งสองบัญชี
- `GET /api/transactions/form-preferences?type=transfer` คืน source ล่าสุดใน `lastAccountId` และ `categoryIds: []` ใช้ filters active/owner/non-deleted กับลำดับ `created_at, id` เดิม Destination เป็นการเลือกใหม่ของผู้ใช้ ไม่มี preference storage เพิ่ม
- DTO/schema/validator สร้างจาก Go contracts ด้วย `bash infra/app.sh generate-contracts` โดยเพิ่ม `TransferResponse` ที่ตรวจ UUID/version และ refinement ของ Transfer detail ไม่เปลี่ยน acceptance ของ summary หรือ timestamp เดิม

## Income application capability

[IncomeService](internal/ledger/application/income_create_service.go) รับ authenticated User ID, idempotency key และ command ที่มี destination account/category IDs, `AmountMinor` แบบ `int64`, optional note และ `OccurredAt` แบบ `time.Time` โดย [Income HTTP adapter](internal/ledger/adapter/http/income_create_handler.go) แปลง `amountMinor` decimal string และ RFC3339 instant ก่อนส่ง command; [Go DTOs](internal/ledger/adapter/http/transaction_dto.go) ใช้ generate TypeScript contracts สำหรับ FT-10D

- Validate/normalize UUIDs, Unicode NFC note และ UTC instant แล้ว hash canonical payload ก่อนเปิด transaction
- [Ledger adapter](internal/ledger/adapter/postgres/income_create_repository.go) เปิด `READ COMMITTED` อย่าง explicit; application จอง key ผ่าน [Platform adapter](internal/platform/idempotency/postgres_store_adapter.go) ก่อนล็อก Account ด้วย protocol เดียวกับ account edit และล็อก income Category
- ตรวจ Domain กับ state ล่าสุดหลังได้ locks และอ่าน server clock จาก injected function หลัง lock; insert Income, ตั้ง `first_used_at` เฉพาะครั้งแรก และ finalize replay metadata ใน transaction เดียว
- Replay ใช้ hash และ metadata ที่ commit แล้วด้วย SELECT statement ใหม่ โดยไม่อ่าน/ล็อก business references; hash ต่างคืน `ErrIdempotencyConflict` และปิด read-only transaction ด้วย rollback
- Result ประกอบด้วย Transaction ID/version และคืน success หลัง commit เท่านั้น; failure รวม commit failure คืน result ว่างและ rollback claim/Transaction/markers พร้อมกัน SQL errors ไม่เปิดเผย driver details และไม่มีการ log key/token

## Income HTTP และ read views ขั้นต่ำ (FT-10C)

- `POST /api/transactions/income` รับ `destinationAccountId`, `categoryId`, `amountMinor` เป็น digit-only decimal string ในช่วง VAL-02, optional `note` และ `occurredAt` เป็น RFC3339 instant พร้อม `Idempotency-Key` ตาม VAL-06; success และ replay ตอบ `201 {"id":"…","version":1}` โดย replay ไม่ตรวจ business references ซ้ำ
- Key เดิม payload ต่างตอบ `409 IDEMPOTENCY_CONFLICT`; validation ตอบ `422 VALIDATION_ERROR` พร้อม fieldErrors เฉพาะ public fields การอ้างบัญชี/หมวดที่ไม่มี archived หรือเป็นของผู้อื่นตอบ validation รูปแบบเดียวกันโดยไม่เปิดเผย owner; malformed/unknown-field/trailing/non-object JSON ตอบ `400 BAD_REQUEST` และ body เกิน 16 KiB ตอบ `413 REQUEST_TOO_LARGE`
- `GET /api/categories/income` คืน array ของ active income categories เฉพาะ session owner มี `id`, `name`, `color`, `icon`, `version`; หมวด expense และ archived ไม่อยู่ในตัวเลือก
- `GET /api/transactions/recent` คืน non-deleted Transactions ของ owner ไม่เกิน 20 รายการ เรียง `occurred_at DESC, id DESC`; มี Transaction ID/version, decimal-string amount, source/destination account IDs/names, category ID/name, nullable note และ UTC RFC3339 instant Archived reference labels ยังอ่านได้; list API เต็มอยู่ FT-12A ด้านล่าง ส่วน UI อยู่ FT-12B และ Dashboard รายเดือนเต็มอยู่ FT-20
- Account list/update/409 snapshot คืน `hasBeenUsed` จาก `first_used_at` เพื่อให้ UI ล็อก Opening Balance/Tracking Start Date ได้ และ `balanceMinor` จาก Opening Balance กับ non-deleted Transactions ตามสูตร PRD ถึงเวลา PostgreSQL statement ปัจจุบัน โดยตรวจ tracking date ตาม Asia/Bangkok ใน statement snapshot เดียว ไม่มี mutable balance และไม่เปลี่ยน Opening Balance เป็น Income
- Income ตรวจยอดสะสมทุก instant หลัง insert ภายใน transaction เดียวขณะถือ Account lock ก่อนเขียน usage markers/replay result โดยใช้ PostgreSQL `numeric`, รวมรายการเวลาเดียวกันเป็นผลเดียว และรวมเวลาล่วงหน้าที่รับได้ด้วย; หากยอดใดเกิน signed `int64` จะตอบ `422 VALIDATION_ERROR` พร้อม `fieldErrors.amountMinor: ["invalid"]` และ rollback Transaction, usage markers กับ idempotency claim ทั้งหมด ยอดติดลบภายในขอบเขตยัง valid และ query failure คืน safe server error
- Account update/409 อ่าน snapshot ใน transaction หลัง Account lock; query failure rollback การแก้บัญชีด้วย ยอดรวมใช้ PostgreSQL `numeric` ระหว่าง sum ก่อนแปลงผลเป็น signed `int64`; ข้อมูลที่ถูกเขียนนอก Income/Expense use cases แล้วมียอดเกินขอบเขตยังคืน safe server error โดยไม่ wrap หรือ truncate ค่า

Routes ทั้งหมดใช้ session lookup เดิม; POST ใช้ CSRF/Origin/Fetch Metadata protection ไม่มี transport field สำหรับเลือก owner จาก client Generated recent-view nullable fields เป็น `string | null` และ account conflict transport ฝั่ง Frontend รักษา `hasBeenUsed` ไว้แล้ว FT-10D เพิ่มฟอร์ม Income/network retry และใช้ flag ล็อก input ใน UI ตาม [Frontend README](../frontend/README.md#income-form-และ-network-retry-ft-10d); หลักฐานตรวจรับรวมและ checklist ที่ยังรอเจ้าของอยู่ใน [FT-10E validation](../../docs/product/ft-10-validation.md)

## Expense Backend/API และ generated contracts (FT-11A)

[ExpenseService](internal/ledger/application/expense_create_service.go) รับ authenticated User ID กับ `CreateExpenseInput` ที่ใช้บัญชีต้นทาง หมวด Expense และจำนวนเงินบวก โดยใช้ [creation orchestration](internal/ledger/application/income_expense_create_workflow.go), Domain validation และ [PostgreSQL transaction insert](internal/ledger/adapter/postgres/transaction_insert_repository.go) ร่วมกับ Income; canonical JSON ของ Income คงเดิมเพื่อให้ committed records replay ได้

- `POST /api/transactions/expense` รับ `sourceAccountId`, `categoryId`, `amountMinor` แบบ digit-only decimal string, optional `note` และ RFC3339 `occurredAt` พร้อม `Idempotency-Key`; success/replay ตอบ `201 {"id":"…","version":1}`
- Scope ใช้ `user_id + create_expense + key` แยกจาก `create_income`; จอง claim → Account lock → Expense Category lock → ตรวจ state/clock ล่าสุด → insert → ตรวจยอดสะสมทุก instant → usage markers → replay metadata ภายใน `READ COMMITTED` transaction เดียว ตอบ success หลัง commit เท่านั้น Replay อ่านผลเดิมโดยไม่ล็อก references
- `GET /api/categories/expense` คืน active Expense categories ของ session owner มี `id/name/color/icon/version` เรียง `name_normalized,id`; ไม่มีหมวด Income, archived หรือหมวดของผู้อื่น และตอบ `[]` เมื่อไม่มีตัวเลือก
- ใช้ session/CSRF/Origin/Fetch Metadata, strict JSON, body limit และ safe errors เช่นเดียวกับ Income; reference ที่ไม่มี archived หรือเป็นของผู้อื่นคืน `422 VALIDATION_ERROR` ที่ `sourceAccountId` หรือ `categoryId`; key เดิม payload ต่างคืน `409 IDEMPOTENCY_CONFLICT`
- รายการล่าสุดแสดง Expense พร้อม source account/category labels และ destination เป็น null; account list/update/conflict derive ยอดด้วยเครื่องหมายลบของ Expense ยอดติดลบยังบันทึกได้เมื่อไม่เกิน signed `int64`; underflow/overflow คืน validation ที่ `amountMinor` และ rollback Transaction/markers/claim
- [Go DTOs](internal/ledger/adapter/http/transaction_dto.go) generate `CreateExpenseRequest`, `ExpenseResponse`, `ExpenseCategoryResponse` ใน [ledger.ts](../frontend/lib/api/generated/ledger.ts) โดย schema อยู่ที่ migration version 6 เดิม ไม่มี mutable balance

หลักฐาน TDG, tests และข้อจำกัดอยู่ใน [FT-11A validation](../../docs/product/ft-11a-validation.md) ส่วน Expense UI/Mobile อยู่ FT-11B และการตรวจรับ FT-11 รวมอยู่ FT-11C

## เริ่มใช้งานและตรวจโค้ด

`bash infra/app.sh check` เรียก [archcheck](cmd/archcheck/main.go) ก่อน `go vet` และ tests ตรวจ import ของ Go source ทุกไฟล์ใต้ `cmd`, `internal` และ `migrations` รวม tests กับไฟล์ที่ build tags ไม่ได้เลือก ใช้ parser จาก Go standard library และไม่เพิ่ม dependencies รันเฉพาะกฎได้ด้วย `go run ./cmd/archcheck` จาก `apps/backend`

Checker บังคับ Domain/Application/Adapter/Platform boundaries และปฏิเสธ source layout ที่ไม่รู้จัก Domain ใช้ pure-package allowlist; Application ใช้ Platform idempotency เฉพาะ `Store`, `Request`, `Record`, `ValidKey` โดยห้าม implementation symbols มีข้อยกเว้น integration composition แบบระบุไฟล์และ import ใน checker เท่านั้น [tests ของ checker](cmd/archcheck/main_test.go) ตรวจทั้งกฎที่ต้องผ่านและต้องปฏิเสธ รายขอบเขตและสิ่งที่ static analysis พิสูจน์ไม่ได้อยู่ใน [Backend Architecture](../../docs/architecture/backend-architecture.md#static-analysis-ที่มี-implementation)

ทำตาม [ขั้นตอนเริ่มใช้งานบน Windows](../../infra/README.md#เริ่มใช้งานบน-windows) สำหรับ prerequisites, Dev, Preview และคำสั่ง checks ส่วน [ผลตรวจและ GitHub Actions](../../infra/README.md#ผลตรวจและ-github-actions) ระบุขอบเขต validation ที่ยืนยันแล้ว คู่มือเดียวกันรวม HTTPS, certificate, การหยุดระบบ และ troubleshooting

## Dependencies และ tools

ถ้าคุ้นกับ Node.js ให้มอง [go.mod](go.mod) หลักเป็นส่วนที่ประกาศ dependencies ของ API เช่น Echo, SQLx, pgx และ Goose ส่วน [tools/go.mod](tools/go.mod) มีหน้าที่คล้าย **devDependencies** สำหรับ Air, tygo และ deprecated API checks ที่ใช้ Staticcheck `v0.8.1`

โปรเจกต์แยกส่วนนี้เป็นสอง modules จึงมี `go.mod` และ `go.sum` ของแต่ละชุด โดย `go.sum` เก็บ checksum สำหรับตรวจ dependencies ที่ดาวน์โหลด การแยก `tools` ช่วยให้ dependencies ของ Air อยู่ต่างหากจาก module ของ API และ Dockerfile ไม่คัดลอก module นี้เข้า build

ไม่ต้องติดตั้ง Air หรือ tygo แบบ global เอง คำสั่งกลางเรียก binary จาก tools module ที่ตรึงเวอร์ชันไว้ Go จะดาวน์โหลด dependency เมื่อยังไม่มีใน cache การใช้งานครั้งแรกจึงต้องมีอินเทอร์เน็ตและอาจใช้เวลา รวมถึงการดาวน์โหลด Go toolchain ตามเวอร์ชันใน module เมื่อจำเป็น

`check` เรียก [deprecatedcheck](tools/cmd/deprecatedcheck/main.go) ผ่าน tools module ก่อน vet/tests ใช้ upstream `SA1019` กับ `DEPR1001` สำหรับ `go/ast.Ident.Obj`, `File.Scope`, `File.Unresolved` ที่ upstream ยังไม่รายงาน กฎเสริมตรวจ field identity ผ่าน `go/types` จึงไม่ปฏิเสธ field `Obj` ของ type อื่น `DEPR1002` ใช้ upstream deprecation facts ตรวจ APIs/packages ใน module `finance-tracker/apps/api` ที่ upstream ข้ามเพราะ import path ไม่มีจุด รวม same-package uses และ generic methods/fields เปิด `-show-ignored -fail=all` เพื่อให้ findings ที่ source สั่ง ignore ยังทำให้ gate ไม่ผ่าน [CLI tests](tools/cmd/deprecatedcheck/main_test.go) อยู่ใน tools module และรันแยกจาก API tests ขอบเขตและข้อจำกัดอยู่ใน [Backend Architecture](../../docs/architecture/backend-architecture.md#static-analysis-ที่มี-implementation)

สร้าง TypeScript contracts ใหม่ด้วย `bash infra/app.sh generate-contracts` จาก repository root Generated file ห้ามแก้ด้วยมือ และ `check` จะ generate ซ้ำพร้อมตรวจ hash เพื่อจับ contract drift

## HTTP endpoints และ configuration

| Endpoint | พฤติกรรม |
|---|---|
| `GET /api/health/live` | ตอบ `200 {"status":"ok"}` โดยไม่เรียกฐานข้อมูล |
| `GET /api/health/ready` | Ping PostgreSQL แล้วตรวจ migration version 6 กับ required columns ของ Auth/Ledger/Platform idempotency ภายใน timeout 1 วินาที; ตอบ `200 {"status":"ok"}` หรือ `503 SERVICE_NOT_READY` |
| `GET /api/auth/csrf` | คืน random token 32 bytes ใน JSON และ CSRF cookie ที่ JavaScript อ่านได้; ใช้ cookie เดิมเมื่อ token ยังมีรูปแบบถูกต้องและไม่เรียกฐานข้อมูล |
| `GET /api/auth/session` | Hash session cookie ด้วย SHA-256 แล้วตรวจ PostgreSQL ทุกครั้ง; session ที่ valid ตอบเฉพาะ `username`/`email`, ส่วน missing/invalid/expired/revoked ตอบ `401 UNAUTHENTICATED` |
| `GET /api/auth/sign-up` | ตอบสถานะเปิดรับสมัครเป็น `{"enabled": boolean}` โดยไม่จอง rate limit |
| `POST /api/auth/sign-up` | รับเฉพาะ `username`, `email`, `password`; ตรวจ CSRF/Origin/session/rate limit แล้วสร้างบัญชีและ session cookie อายุ 30 วัน |
| `POST /api/auth/login` | รับเฉพาะ `identifier`, `password`; ตรวจ rate limit แยก IP/account, verify Argon2id แบบไม่เปิดเผย account existence, rotate session แล้วตอบ identity กับ cookie ใหม่ |
| `POST /api/auth/logout` | ยกเลิก session ปัจจุบันและบันทึก security event แบบ atomic แล้วตอบ `204`; missing/invalid token เป็น idempotent response โดยไม่เปิดเผย token state |
| `POST /api/auth/change-password` | รับเฉพาะ `password` จาก authenticated session; เปลี่ยน Argon2id hash, ยกเลิกทุก session และบันทึก security event แบบ atomic แล้วตอบ `204` พร้อมล้าง session/CSRF cookies |
| `POST /api/onboarding/prepare` | เตรียม default categories ของ session owner แบบ idempotent; ไม่รับ business body และตอบ `204` |
| `POST /api/onboarding/complete` | รับ `name`, `type`, `openingBalanceMinor` แบบ signed decimal string และ `trackingStartDate`; สร้างบัญชีแรกแล้วตอบ `201` เป็น account summary; บัญชีที่มีอยู่แล้วตอบ `409 ONBOARDING_ALREADY_COMPLETED` |
| `GET /api/accounts` | คืน array ของ active account summaries เฉพาะ session owner; ก่อน Onboarding ตอบ `[]` |
| `POST /api/accounts` | รับ fields แบบเดียวกับบัญชีแรกเพื่อเพิ่มบัญชีหลัง Onboarding; ตอบ `201` พร้อม account summary และตอบ `409 ONBOARDING_REQUIRED` หากยังไม่มีบัญชีแรก |
| `PATCH /api/accounts/:id` | รับ `name`, `type`, `openingBalanceMinor`, `trackingStartDate` และ `version`; แก้ active account ของ session owner แล้วตอบ `200` พร้อม version ใหม่, stale version ตอบ `409 RESOURCE_CONFLICT` พร้อม `currentVersion` และ `currentAccount` ล่าสุด |
| `POST /api/transactions/income` | สร้าง Income/replay ด้วย Idempotency-Key แล้วตอบ `201` พร้อม ID/version; payload conflict ตอบ `409 IDEMPOTENCY_CONFLICT` |
| `GET /api/categories/income` | คืน active income categories ของ session owner สำหรับฟอร์ม Income |
| `POST /api/transactions/expense` | สร้าง Expense/replay ด้วย Idempotency-Key แล้วตอบ `201` พร้อม ID/version; payload conflict ตอบ `409 IDEMPOTENCY_CONFLICT` |
| `GET /api/categories/expense` | คืน active expense categories ของ session owner สำหรับ FT-11B |
| `GET /api/transactions/recent` | คืนรายการล่าสุดไม่เกิน 20 รายการของ session owner พร้อม labels/amount/time/version; ไม่รวม soft-deleted |
| `GET /api/transactions` | ค้นหา/กรอง/เรียง/แบ่งหน้า non-deleted Transactions ของ session owner พร้อม total และ labels |
| `GET /api/transactions/filter-options` | คืนบัญชีและหมวดของ session owner รวม archived สำหรับตัวกรองประวัติ |
| `GET /api/transactions/:id` | อ่าน non-deleted transaction detail/version/archived markers ของ owner; missing/foreign คืน 404 |
| `PATCH /api/transactions/:id` | แทน fields ของ Income/Expense แบบ atomic; success คืน detail, stale version คืน 409 พร้อม currentVersion/currentTransaction |

Ledger routes ใช้ session ที่ตรวจ PostgreSQL ทุกครั้ง; POST/PATCH ใช้ CSRF, Origin และ Fetch Metadata guard เดิม Mutation จำกัด body 16 KiB และปฏิเสธ unknown fields, trailing JSON และ payload ที่ไม่ใช่ object เดียว Response ไม่คืน `userId`; `openingBalanceMinor`/`balanceMinor` เป็น decimal strings, `trackingStartDate` เป็น `YYYY-MM-DD` และมี `version` การแก้บัญชีล็อก target row และตรวจ version/`first_used_at` ใน transaction เดียว; บัญชีที่เคยถูกใช้แก้ยอดตั้งต้นหรือวันที่เริ่มติดตามไม่ได้ (`422 VALIDATION_ERROR`), ส่วนบัญชีของผู้อื่นหรือ archived ได้ safe `404`

เมื่อ `APP_ACCESS_MODE=maintenance` ทุก API route นอกจาก `/api/health/live` และ `/api/health/ready` ตอบ `503 SERVICE_MAINTENANCE` โดยใช้ error envelope เดิม และ Sign Up ถูกบังคับปิดแม้ `AUTH_SIGNUP_ENABLED=true` เพื่อไม่ให้ maintenance mode เปิดรับผู้ใช้โดย configuration ขัดกัน

Login verify Argon2id นอก transaction แล้ว `Authenticate` ล็อกแถว user ด้วย `FOR NO KEY UPDATE` และเทียบ password hash ปัจจุบันกับ snapshot ที่ verify ผ่านก่อน rotate หรือสร้าง session หาก hash เปลี่ยนแล้วต้อง rollback และใช้ generic Login failure พร้อม progressive delay, failure event และ reservation finalization เดิม Login ที่สำเร็จยัง revoke presented session token ได้แม้เป็นของผู้ใช้อื่น

Change Password ตรวจรหัสผ่านใหม่ 12–128 Unicode code points โดยไม่ trim และไม่รับ current/confirm password หลัง validation ผ่าน Application ตรวจ active session ผ่าน `PasswordChangeStore.CheckActiveSession` โดยไม่ lock หรือ touch `last_seen_at` และไม่เรียก hasher สำหรับ token ปลอม ถูก revoke หรือหมดอายุ Precheck ไม่ใช่ authorization สุดท้าย Hashing ยังอยู่นอก transaction Repository อ่าน session owner เพื่อเลือก user ที่ต้องล็อก แล้วล็อก user ด้วย protocol เดียวกับ Login ก่อนล็อก session ที่ใช้ร้องขอ ตรวจ ownership และ active session ด้วย statement ใหม่หลังได้ทั้งสอง locks เพื่อใช้ snapshot และเวลาหลังรอ ก่อนอัปเดต `password_hash`, ลบทุก session ของผู้ใช้ และเขียน `password_change/success` ใน transaction เดียว Session ที่หายหรือหมดอายุระหว่างรอใช้ failure event และ `ErrUnauthenticated` โดยไม่เปลี่ยนรหัสผ่าน Failure events ที่บันทึกได้ใช้ metadata ว่างและไม่เก็บ password, hash หรือ session token ขอบเขต MVP ไม่มี password reset/recovery endpoint, token table หรือ CLI

Configuration ที่ผิดรูปแบบทำให้เริ่มระบบไม่สำเร็จ แต่หาก configuration ถูกต้องและฐานข้อมูลติดต่อไม่ได้ process ยังทำงาน หาก PostgreSQL ติดต่อได้แต่ migration version 7 หรือ Auth/Ledger/Platform idempotency columns ที่ต้องใช้หาย readiness ยังตอบ `503` และจะฟื้นเมื่อ schema พร้อม

| Environment | การใช้งาน |
|---|---|
| `APP_ENV` | ต้องเป็น `development`, `preview` หรือ `production`; สองค่าหลังบังคับ secure cookies และ HTTPS trusted origins |
| `APP_ACCESS_MODE` | `live` หรือ `maintenance`; ค่าเริ่มต้น `live` เพื่อรองรับ Dev/Preview และ production release เดิม ส่วน production delivery ระบุค่าอย่าง explicit |
| `TRUSTED_ORIGINS` | รายการ HTTP(S) origins คั่นด้วย comma โดยห้ามมี credentials/path/query/fragment; นอก Development ต้องเป็น HTTPS ทั้งหมด |
| `HTTP_ADDR` | ที่อยู่ HTTP listener; ค่าเริ่มต้น `127.0.0.1:8080` สำหรับ Dev ส่วน Preview กำหนด `0.0.0.0:8080` ภายใน container |
| `DATABASE_URL` | ต้องเป็น PostgreSQL URL ที่มี host, user และ database; Bash entrypoint/Compose จัดให้ |
| `AUTH_RATE_LIMIT_HMAC_SECRET` | lowercase hexadecimal 64 ตัวอักษรสำหรับ HMAC-SHA-256 ของ rate-limit keys; บังคับตั้งแต่ API startup และต้องแยกต่อ environment |
| `AUTH_SIGNUP_ENABLED` | เปิด/ปิด Public Sign Up; ค่าเริ่มต้น `true` และรับเฉพาะ `true`/`false` |
| `AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS` | จำนวนครั้งต่อ canonical client IP ภายใน window; ค่าเริ่มต้น `5` และต้องเป็นจำนวนเต็มบวก |
| `AUTH_SIGNUP_RATE_LIMIT_WINDOW` | Go duration ของหน้าต่าง Sign Up; ค่าเริ่มต้น `1h` และต้องมากกว่าศูนย์ |
| `AUTH_LOGIN_IP_RATE_LIMIT_ATTEMPTS` / `AUTH_LOGIN_IP_RATE_LIMIT_WINDOW` | Login limit ต่อ canonical IP; ค่าเริ่มต้น `20` ครั้งต่อ `15m` |
| `AUTH_LOGIN_ACCOUNT_RATE_LIMIT_ATTEMPTS` / `AUTH_LOGIN_ACCOUNT_RATE_LIMIT_WINDOW` | Login limit ต่อบัญชี; ค่าเริ่มต้น `5` ครั้งต่อ `15m` |
| `AUTH_LOGIN_DELAY_BASE` / `AUTH_LOGIN_DELAY_MAX` | progressive failure delay; ค่าเริ่มต้น `250ms` และ `2s`; ทั้งคู่ต้องมากกว่าศูนย์และ max ต้องไม่น้อยกว่า base |
| `MIGRATION_DATABASE_URL` | PostgreSQL URL ของ migrator; ใช้เฉพาะ `cmd/migrate` และไม่ส่งเข้า API runtime |
| `DATABASE_RUNTIME_ROLE` | ชื่อ role ตัวพิมพ์เล็กที่ migrator จะ grant สิทธิ์ DML/SELECT ที่จำเป็น |
| `TEST_DATABASE_URL` | ใช้เฉพาะ PostgreSQL integration test; `check --database` ตั้งให้จาก credentials ของ Dev |
| `TEST_MIGRATION_DATABASE_URL` / `TEST_DATABASE_RUNTIME_ROLE` | ใช้สร้าง isolated schemas และตรวจ migration/grants ใน integration tests |

ค่าจริงและการตรวจรูปแบบอยู่ใน [config_loader.go](internal/platform/config/config_loader.go) โดย readiness timeout 1 วินาทีและ shutdown timeout 10 วินาทีเป็นค่าที่กำหนดในโค้ด ไม่ใช่ environment options

Migration CLI เปิดเฉพาะคำสั่ง forward-only ต่อไปนี้ โดย SQL ถูก embed ใน binary และ `up` ใช้ PostgreSQL advisory session lock เพื่อ serialize concurrent runners:

```text
migrate up
migrate status
```

ไม่มี `down`; การเปลี่ยน schema หลังเผยแพร่ต้องเพิ่ม version ใหม่ Migrator ถือ DDL ส่วน API runtime ได้ `USAGE` และสิทธิ์รายตารางเท่าที่แต่ละ capability ต้องใช้ โดย `accounts` ได้ `SELECT, INSERT, UPDATE, DELETE`; `categories` ได้ `SELECT, INSERT, DELETE` และ column-level `UPDATE (name, name_normalized, color, icon, archived_at, version, updated_at, first_used_at)` สำหรับ lifecycle/usage marker ใน FT-19A; `transactions` ได้ `SELECT, INSERT` และ column-level `UPDATE` เฉพาะ editable fields ตาม [FT-13A](#edit-incomeexpense-backendapi-ft-13a); `idempotency_records` ได้ `SELECT, INSERT, UPDATE` สำหรับ claim/replay metadata Account/Category/Transaction มี `DELETE` ตาม lifecycle/cleanup ส่วนทุกตารางข้างต้นไม่มี DDL หรือ TRUNCATE Connection string และ driver error ไม่ถูกพิมพ์จาก CLI

API responses มี `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` และ `X-Request-ID` ที่ server สร้างใหม่ต่อ request ทั้ง success และ errors ดู DTO และ middleware ใน [server.go](internal/platform/httpapi/server.go) Unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) ต้องส่ง trusted `Origin`, `Sec-Fetch-Site` ต้องเป็น `same-origin` เมื่อ browser ส่ง header นี้ และ CSRF cookie ต้องตรงกับ `X-CSRF-Token` โดยตรวจแบบ constant time ส่วน Sign Up, Login และ Change Password รับ request body สูงสุด 16 KiB และตอบ `413 REQUEST_TOO_LARGE` ก่อนเรียก use case เมื่อเกินขนาด

Auth mutations ทั้งสาม endpoints ใช้ [JSON helper](internal/auth/adapter/http/json_decoder.go) ภายใน Auth HTTP package หลังผ่าน middleware/endpoint guards เดิม Helper อ่าน body ผ่าน limit ให้ครบก่อน parse, รับเฉพาะ JSON object เดียว และปฏิเสธ unknown fields, malformed/empty JSON กับ trailing values ด้วย `400 BAD_REQUEST`; top-level `null`, array และ scalar ไม่ถึง use case Body เกิน 16 KiB รวม trailing whitespace/JSON คืน `413 REQUEST_TOO_LARGE` ส่วน object ที่ decode ได้ยังใช้ business validation ของ use case ตามเดิม

Development HTTP ใช้ cookie ชื่อ `finance_csrf` และ `finance_session` โดยไม่มี `Secure`; HTTPS request และ Preview/Production ใช้ `__Host-finance_csrf` และ `__Host-finance_session` พร้อม `Secure`, `SameSite=Strict`, `Path=/` และไม่มี `Domain` Session cookie ใช้ `HttpOnly` แต่ CSRF cookie ไม่ใช้เพราะ browser transport ต้องอ่าน token

Auth application เก็บ credential normalization/validation และ [password ports](internal/auth/application/password_ports.go); [Argon2id adapter](internal/auth/adapter/password/argon2_password_adapter.go) เป็นเจ้าของ encoded hash parsing, secure salt และ slot ที่ hash/verify ใช้ร่วมกัน Composition root สร้าง adapter แล้ว inject ให้ Sign Up/Login/Change Password ส่วน [session token helpers](internal/auth/application/session_token.go) สร้าง raw token จาก secure random 32 bytes และ hash ก่อนส่งออกไป persistence

Auth application ใช้ convention เดียวกับ Ledger: outbound interfaces อยู่ใน `*_ports.go` ตาม capability ส่วน types, service orchestration, errors และ policies อยู่ในไฟล์ implementation ทั้งหมดยังคง Go package `application` เดิม ไม่เปลี่ยนชื่อ interfaces, method signatures, constructors หรือ wiring

| Ports file | Interfaces |
|---|---|
| [password_ports.go](internal/auth/application/password_ports.go) | `PasswordHasher`, `PasswordVerifier` |
| [signup_persistence_ports.go](internal/auth/application/signup_persistence_ports.go) | `RegistrationStore` |
| [signup_ports.go](internal/auth/application/signup_ports.go) | `SignUpRateLimiter` |
| [login_ports.go](internal/auth/application/login_ports.go) | `LoginStore`, `LoginRateLimiter` |
| [logout_ports.go](internal/auth/application/logout_ports.go) | `LogoutStore` |
| [session_lookup_ports.go](internal/auth/application/session_lookup_ports.go) | `SessionRepository` |
| [password_change_ports.go](internal/auth/application/password_change_ports.go) | `PasswordChangeStore` |
| [rate_limit_ports.go](internal/auth/application/rate_limit_ports.go) | `RateLimitReservationStore` |

`SignUpRateLimiter` และ `LoginRateLimiter` ยังแยกตาม consuming use case; `LoginStore.Authenticate` ยังคงคืน persisted expiry หลัง commit ตาม contract เดิม `tygo.yaml` generate จาก adapter HTTP packages จึงไม่ต้องเพิ่ม application file excludes และ generated transport contracts คงเดิม

[Session policy](internal/auth/application/session_policy.go) กำหนดค่า absolute lifetime 30 วัน, idle timeout 7 วัน และ touch interval 15 นาทีร่วมกัน PostgreSQL ใช้ database clock และ calendar-day intervals ตามเดิม Sign Up/Login อ่าน `expires_at` ด้วย `RETURNING` แล้วส่งผ่าน internal result หลัง commit เท่านั้น HTTP ใช้ค่านี้เป็น cookie expiry โดยไม่เพิ่ม field ใน Auth response หรือคำนวณ 30 วันใหม่จาก process clock

Session lookup ตรวจ `expires_at`, absolute lifetime 30 วัน และ idle timeout 7 วันด้วย PostgreSQL `statement_timestamp()` แล้วอัปเดต `last_seen_at` เฉพาะเมื่อค่าเดิมเก่าตั้งแต่ 15 นาที Invalid session ล้างทั้ง session/CSRF cookies เพื่อหมุน auth boundary; missing cookie ไม่ส่ง clear cookie ซ้ำ และ database/`5xx` failure ไม่ล้าง cookie

Rate-limit guard รับ canonical IP/account key แล้วสร้าง HMAC-SHA-256 ที่แยก namespace ตาม `signup_ip`, `login_ip` และ `login_account` PostgreSQL serialize การจองต่อ `scope + key_hash`, บันทึกเฉพาะ request ที่ผ่านเป็น `pending` และคืน `RetryAfter` จาก database clock เมื่อเต็มโดยไม่เพิ่ม rejected row Login นับ `pending`/`failure` และใช้ค่า `20` ครั้งต่อ IP กับ `5` ครั้งต่อบัญชีภายใน `15m`; identifier ที่พบบัญชีใช้ User ID เดียวกันทั้ง email/username ส่วน identifier ที่ไม่พบใช้ normalized fallback ก่อน HMAC Sign Up นับ `pending`/`success`/`failure` และใช้ค่า `5` ครั้งต่อ `1h` โดยปริยาย Login failure หน่วง `250ms`, `500ms`, `1s` แล้วสูงสุด `2s` Development ใช้ `RemoteAddr`; Preview/Production เชื่อถือ `X-Forwarded-For` ค่าเดียวที่ Caddy overwrite จาก peer address Argon2id คงค่า `m=65536,t=3,p=2` และจำกัดงาน hash/verify พร้อมกันหนึ่งงานต่อ API process เพื่อไม่ให้เกิน memory budget ของ production container

ตัวอย่าง readiness failure:

```json
{
  "code": "SERVICE_NOT_READY",
  "message": "Service Unavailable",
  "fieldErrors": {},
  "requestId": "server-generated-id"
}
```

Error responses ใช้ข้อความทั่วไปโดยไม่เปิดเผย credentials, connection string หรือ raw driver errors Error code ที่รองรับรวม `SIGNUP_DISABLED`, `ALREADY_AUTHENTICATED`, `VALIDATION_ERROR`, `RATE_LIMITED`, `BAD_REQUEST`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `SERVICE_NOT_READY` และ `INTERNAL_ERROR` ส่วน request protection ใช้ `REQUEST_ORIGIN_INVALID` หรือ `CSRF_INVALID` หาก API process หยุดสนิท Caddy อาจตอบ proxy error ซึ่งเป็น infrastructure response

JSON log `http_request` คง `requestId`, route template จาก allowlist เดิม, `status` และ `durationMs` Success และ business errors คง fields เดิม ส่วน internal failure และ readiness failure เพิ่ม group `diagnostic` ที่มีเฉพาะ `operation` กับ `category` จาก [Platform diagnostics](internal/platform/diagnostics/diagnostics.go) เช่น `auth.current_session_query` กับ `timeout` หรือ `http.panic` กับ `panic` ไม่บันทึก raw URL, query, headers, driver strings, connection string หรือ panic payload และไม่เพิ่ม diagnostic ใน public response

Auth/Ledger PostgreSQL, Platform Idempotency และ Platform health/PostgreSQL/migrations เก็บ cause ภายใน safe error เพื่อให้ `errors.Is/As` ตรวจ cancellation/deadline และ typed driver errors ได้ ข้อความ `Error()`, `fmt` และ `slog` ของ wrapper ใช้ค่าคงที่เท่านั้น `Inspect` เดิน unwrap สูงสุด 64 nodes และคืน safe summary ที่ไม่ถือ cause; operation ที่ไม่รู้จักใช้ `unknown` Categories ที่ใช้คือ `internal`, `configuration`, `database`, `database_connection`, `deadlock`, `lock_unavailable`, `query_canceled`, `canceled`, `timeout` และ `panic` ไม่มี SQLSTATE field ใน logs PostgreSQL `57014` เพียงอย่างเดียวใช้ `query_canceled` โดยไม่เดาจาก driver text API startup ใช้ summary ใน `api_stopped` และ migration CLI เพิ่ม JSON diagnostic `migration_failed` บน stderr โดยคง safe reason, stdout และ exit status เดิม

Public status/code/field errors, cookie behavior, committed responses และ precedence ของ Auth security-event failure คงเดิม เมื่อ recording ล้มเหลวต้องคืน infrastructure failure 500 ต่อไป Auth application ไม่ import diagnostics; Ledger/idempotency/workers อยู่นอกขอบเขต FIX-06 ผลตรวจ HTTP/PostgreSQL และ checklist เจ้าของอยู่ใน [FIX-06 validation](../../docs/product/fix-06-validation.md) เมื่อได้รับ interrupt/SIGTERM API จะหยุดรับ request ใหม่และรอ request ที่กำลังทำงานไม่เกิน shutdown timeout

GET/PATCH Transaction detail/edit ที่ router match ใช้ route template `/api/transactions/:id` ทั้ง success และ errors รวมการปฏิเสธจาก request protection/session guards โดยไม่บันทึก Transaction ID จริง, request body หรือข้อมูลการเงิน Requests ที่ไม่ match route หรือ matched template ที่ไม่อยู่ใน logging allowlist ยังคงใช้ `unmatched`

## เอกสารที่เกี่ยวข้อง

- [AGENTS.md ที่ root](../../AGENTS.md): กติกาสำหรับ coding agents ทั้ง repository
- [Backend Architecture](../../docs/architecture/backend-architecture.md): แนวทางสถาปัตยกรรมและขอบเขต modules สำหรับการพัฒนาต่อ
- [PRD](../../docs/product/prd-thai.md) และ [Domain Glossary](../../docs/product/domain-glossary.md): requirements, business rules และคำศัพท์กลาง
- [Documentation Index](../../docs/README.md): สารบัญเอกสารของโครงการ

## Transaction list API และ filter options (FT-12A)

[Application service/read port](internal/ledger/application/transaction_list_service.go), [PostgreSQL adapter](internal/ledger/adapter/postgres/transaction_list_repository.go) และ [HTTP adapter](internal/ledger/adapter/http/transaction_list_handler.go) ประกอบใน `cmd/api` โดยไม่ขยาย recent API เดิม ทั้งสอง GET ใช้ session lookup เดิม ไม่มี query/body สำหรับเลือก owner และตอบ `Cache-Control: no-store` พร้อม request ID

`GET /api/transactions` รับ query fields ต่อไปนี้ ใช้ร่วมกันได้:

| Field | ความหมายและขอบเขต |
|---|---|
| `search` | Substring ใน note แบบ literal ไม่แยกตัวพิมพ์เล็กใหญ่, normalize Unicode NFC โดยไม่ trim; ไม่เกิน 500 Unicode code points, ห้าม invalid UTF-8/NUL; `%`, `_` และ `\` เป็นอักขระปกติ |
| `from`, `to` | Optional `YYYY-MM-DD` ปี 0001–9999 ตาม Asia/Bangkok; รวมทั้งวันต้นและวันท้ายด้วยช่วง `[from midnight, day after to midnight)`; `to` ต้องไม่ก่อน `from`; ระบุด้านเดียวได้ |
| `type` | `income`, `expense`, `transfer`, `adjustment`; ว่าง/ไม่ระบุหมายถึงทุกประเภท |
| `accountId` | Optional canonical UUID; ตรงกับต้นทาง **หรือ** ปลายทาง จึงรองรับ Transfer/Adjustment; uppercase UUID normalize เป็น lowercase |
| `categoryId` | Optional canonical UUID; ตรงกับ category ของรายการ |
| `sort` | `newest` (default), `oldest`, `amount-desc`, `amount-asc`; ว่างใช้ default |
| `page` | Positive decimal integer 1–2147483647, default 1 |
| `pageSize` | Positive decimal integer 1–100, default 20 |

Empty string fields หมายถึงไม่กรอง/default แต่ `page`/`pageSize` ที่ส่งเป็นค่าว่างหรือ 0 ไม่ valid; unknown/repeated fields และ malformed URL encoding ตอบ `422 VALIDATION_ERROR` โดย unknown/malformed query ใช้ `fieldErrors.query` ไม่ echo raw keys/values การอ้าง UUID ที่มีรูปแบบถูกต้องแต่ไม่พบหรือเป็นของผู้อื่นให้ผลลัพธ์ว่างเหมือนกัน ไม่เปิดเผย owner; ตัวเลือกกรองคืนเฉพาะข้อมูลของ session owner

Response คือ `{ items, total, page, pageSize, hasNextPage }`; `total` เป็น decimal string เพื่อคงจำนวนที่เกิน JavaScript safe integer ส่วน `page`/`pageSize` เป็น numbers และ `hasNextPage` เป็น boolean `items` ใช้ [TransactionSummaryResponse](internal/ledger/adapter/http/transaction_dto.go) เดิมรวม ID/version, amount decimal string, UTC RFC3339Nano instant, nullable account/category labels และ note หน้าว่างยังคืน `items: []` กับ total ที่ถูกต้อง; เกินหน้าสุดท้ายไม่ย้อนหน้าโดย API

ลำดับที่ครบทุก tie คือ `occurred_at DESC, id DESC` สำหรับ newest และกลับทั้งคู่สำหรับ oldest; amount-desc ใช้ `amount_minor DESC, occurred_at DESC, id DESC` และ amount-asc กลับทั้งสามคอลัมน์ จำนวนเงินใช้ magnitude ที่เก็บใน schema เดิม; Adjustment แยกทิศทางบวก/ลบด้วย destination/source account ส่วน Transfer คงทั้งต้นทางและปลายทางใน representation

List ใช้ read-only `REPEATABLE READ` transaction ให้ count และ page/labels เห็น snapshot เดียวกัน ไม่มี `FOR UPDATE`, usage marker, version หรือ idempotency writes; query/commit failure ไม่คืน partial results แต่ละ request อ่าน snapshot ใหม่ ดังนั้น offset pages ข้าม requests อาจเลื่อนเมื่อมีการเพิ่ม/แก้/ลบรายการระหว่างนั้น ไม่อ้าง snapshot ต่อเนื่องข้ามหน้า List ตัด `deleted_at IS NOT NULL` แม้อยู่ใน Undo window และยัง join labels ของ archived references

`GET /api/transactions/filter-options` ไม่รับ query fields คืน `{ accounts: [{id,name,type,archived}], categories: [{id,name,type,archived}] }` รวม active/archived ของ owner เรียง `name_normalized, id` และคืน arrays ว่างเมื่อไม่มีข้อมูล อ่านทั้งสองชุดใน read-only snapshot เดียว การใช้ archived options ในประวัติไม่เปลี่ยนกฎ active-only ของฟอร์มสร้างรายการ

[Migration 7](migrations/00007_transaction_list_indexes.sql) ปรับ timeline index ให้มี `id DESC` และเพิ่ม amount/type indexes จาก query-plan evidence โดยไม่เปลี่ยน business columns/constraints หรือ runtime grants Readiness ต้องผ่าน migration 7 ก่อนใช้ revision นี้ Generated contracts สร้างจาก Go DTO ผ่านคำสั่งเดิม; list UI/URL state, edit/delete/Undo, Transfer/Adjustment create และ production deployment ยังอยู่นอก FT-12A

## Form preferences สำหรับ Income/Expense (FT-11B)

`GET /api/transactions/form-preferences?type=income|expense|transfer` ใช้ session owner และคืน `lastAccountId` แบบ nullable กับ `categoryIds` ที่เรียงแล้วจาก generated contract ไม่มี preference mutation หรือ browser storage:

- บัญชีล่าสุดแยกตามประเภท อ่านจากรายการที่บันทึกล่าสุด (`created_at DESC, id DESC`) โดยเลือกเฉพาะบัญชี active และรายการ non-deleted; backdated occurrence ไม่เปลี่ยนความหมายของลำดับการบันทึก หากไม่มีประวัติที่ใช้ได้คืน null
- หมวด active เรียงตามจำนวนรายการ non-deleted ของประเภทนั้นจากประวัติทั้งหมด (ไม่จำกัด recent 20) มากไปน้อย; จำนวนเท่ากันใช้ `name_normalized, id` ไม่มี time window หรือคะแนนเพิ่มเติม
- Transfer ใช้ source account ล่าสุดเพียงด้านเดียว และคืน `categoryIds: []` ส่วน destination ไม่ใช้ preference
- PostgreSQL อ่านบัญชีและลำดับหมวดใน statement snapshot เดียว ทุก query แยก owner; failure คืน safe server error และ type อื่นถูกปฏิเสธ ไม่มี migration หรือ mutable balance เพิ่ม

นี่เป็น selection hints สำหรับ TXN-15–16; API สร้างรายการยังตรวจ references/ownership ใหม่ตามเดิม การตรวจรับ UI และระบบรวมบันทึกแยกจาก backend read tests

## Delete/Undo และ cleanup — FT-14

| API | Request | Success |
|---|---|---|
| `DELETE /api/transactions/:id` | `{version}` | `200 {undoToken, undoExpiresAt, serverTime}` |
| `POST /api/transactions/undo` | `{undoToken}` | `200 TransactionDetailResponse` |

ทั้งสอง route ใช้ session/CSRF/Origin guard เดิม Delete ยืนยัน version ของรายการที่บันทึกอยู่; ไม่พบ/ต่าง owner/ถูกลบแล้วตอบ 404 และ stale version ตอบ 409 พร้อม latest representation ตาม contract เดิม Token เป็น canonical unpadded base64url ของ random 32 bytes เก็บเฉพาะ SHA-256 hash ในฐานข้อมูล Malformed token ตอบ 422 ส่วน token รูปแบบถูกต้องที่ไม่สามารถใช้ได้ตอบ `410 UNDO_EXPIRED` เหมือนกันทุกกรณี

[Lifecycle service](internal/ledger/application/transaction_delete_undo_service.go) ใช้ READ COMMITTED, ล็อกบัญชีที่เกี่ยวข้องตามลำดับ ID และอ่าน Transaction ใหม่พร้อม row lock ก่อน mutation ใช้ database clock หลัง locks; Delete เพิ่ม version และกำหนดช่วง Undo 10 วินาที Restore ตรวจ deadline ซ้ำใน SQL และเพิ่ม version โดยคง ID/reference/usage markers ทั้งสอง mutation ตรวจ derived balance ให้อยู่ใน bigint range และ rollback เมื่อ write/commit ล้มเหลว

`serverTime` เป็น UTC RFC3339Nano อ้างอิง PostgreSQL clock ที่อ่านหลังตรวจ balance ภายใน transaction และชดเชยเวลาถึง commit สำเร็จด้วย monotonic elapsed time ไม่มี database read หลัง commit หากการอ่าน clock ล้มเหลวจะ rollback และไม่คืน token เป็น additive API field; Backend ต้องพร้อมก่อน client ใหม่ที่ต้องใช้ field นี้ โดยไม่เพิ่ม migration หรือเปลี่ยนช่วง Undo

[Token adapter](internal/ledger/adapter/token/undo_token_generator.go) และ [worker](internal/ledger/adapter/worker/transaction_cleanup_worker.go) ประกอบที่ `cmd/api` Worker ทำรอบแรกเมื่อเริ่ม process จากนั้นทุกหนึ่งนาที ครั้งละไม่เกิน 500 รายการ ใช้ `FOR UPDATE SKIP LOCKED` และตรวจ expiry ซ้ำก่อน DELETE แต่ละรอบมี timeout 5 วินาทีและ retry ในรอบถัดไปเมื่อผิดพลาด Shutdown cancel/join worker ก่อนปิด pool Log เก็บเฉพาะจำนวน/ระยะเวลา/สถานะ ไม่มี token หรือ SQL error detail

Migration 8 เพิ่ม partial lookup index `(user_id, undo_token_hash) WHERE deleted_at IS NOT NULL` Migrator ให้ runtime UPDATE เฉพาะ lifecycle columns เพิ่มจาก edit columns เดิม และ DELETE บน `transactions`; ตารางอื่นรักษาสิทธิ์เดิม ผล checks และ owner checklist อยู่ใน [FT-14 validation](../../docs/product/ft-14-validation.md)

## Reconciliation และเหตุผล Adjustment (FT-17A)

`POST /api/accounts/:id/reconciliations` ใช้ authenticated owner, Origin/CSRF และ `Idempotency-Key` เดิม โดย scope เป็น `user_id + reconcile_account + key` รับ strict JSON ดังนี้:

```json
{"actualBalanceMinor":"980000","occurredAt":"2026-10-24T08:00:00Z","reason":"ตรวจนับเงินสด"}
```

`actualBalanceMinor` รับ signed decimal integer string ในช่วง `int64` รวมศูนย์และค่าติดลบ ใช้ syntax `-?[0-9]+` โดยไม่รับ plus, whitespace, decimal หรือ exponent Leading zeros และ negative zero normalize เป็นจำนวนเต็มก่อน hash เหตุผล trim/NFC และบังคับ 1–500 Unicode code points ขอบเขตเงินและเวลาอ้าง [PRD](../../docs/product/prd-thai.md#92-สูตร-balance)

Response ทุกยอดอ้างถึง `occurredAt` เดียวกัน ไม่ใช่ current balance:

```json
{"status":"created","accountId":"10000000-0000-4000-8000-000000000001","occurredAt":"2026-10-24T08:00:00Z","calculatedBalanceMinor":"1000000","actualBalanceMinor":"980000","differenceMinor":"-20000","adjustment":{"id":"30000000-0000-4000-8000-000000000001","version":1}}
```

Created ตอบ 201 ส่วน no-op ตอบ 200 พร้อม `status: "no-op"`, `differenceMinor: "0"`, `adjustment: null` และ calculated/actual เท่ากัน Retry คืน HTTP status และ snapshot เดิม รวมหลังแก้เหตุผล, Delete, Undo, purge หรือ archive บัญชี ไม่อ่านธุรกรรมเพื่อสร้าง replay ใหม่ Metadata ภายใน Ledger ไม่เก็บ reason และ Platform ใช้ `ResourceID *string` โดย nil เป็น SQL NULL No-op finalize metadata ที่ไม่ว่างแล้ว commit โดยไม่สร้าง Transaction หรือ usage marker การ finalize ซ้ำตรวจทั้ง `resource_id IS NULL` และ `response_metadata = '{}'`

เฉพาะ endpoint ใหม่นี้ normalize `occurredAt` เป็น UTC แล้ว truncate เศษต่ำกว่า microsecond **ก่อน** hash, latest-clock validation, balance cutoff และ insert ตาม precision ของ PostgreSQL เช่น `.123456999` กับ `.123456000` หมายถึง instant เดียวกัน กฎ server+5 นาทีตรวจ instant ที่ normalize แล้ว API เดิมรักษา timestamp semantics เดิม

[Reconciliation service](internal/ledger/application/reconciliation_service.go) ใช้ explicit READ COMMITTED, atomic claim, account lock, database `clock_timestamp()` หลัง lock แล้วออก [balance(T) SELECT](internal/ledger/adapter/postgres/reconciliation_repository.go) เป็น statement ใหม่ เปิดโอกาสให้เห็น mutation ที่ commit ระหว่างรอ lock จากนั้นสร้าง Adjustment หนึ่งรายการเมื่อ delta ไม่ศูนย์ ตรวจทุก instant รวม future rows และตั้ง first-used marker ให้บัญชีที่ได้รับผล การล้มเหลวทุกขั้นรวม commit rollback ทั้ง row, marker และ claim

`PATCH /api/transactions/:id/adjustment-reason` รับเฉพาะ `{"reason":"แก้เหตุผล","version":1}` ตอบ `TransactionDetailResponse` 200 หรือ `TransactionConflictResponse` 409 พร้อม current version/latest representation ใช้ TransactionEdit UoW เดิม, retained account locks และ narrow UPDATE เฉพาะ note/version/updated_at ไม่เปลี่ยน amount, sign, account, category, type หรือ occurrence Full PATCH เดิมยังห้าม Adjustment และ conversion เข้า/ออก Adjustment

Validation ตอบ 422 `VALIDATION_ERROR` พร้อม allowlisted accountId/actualBalanceMinor/occurredAt/reason/version/idempotencyKey; missing, foreign หรือ archived reconciliation account ได้ safe accountId error ส่วน reason edit ที่ missing/foreign/deleted ได้ 404 Delta หรือ all-instant overflow ใช้ actualBalanceMinor โดยไม่ echo ค่าข้อมูล Key payload mismatch ตอบ 409 `IDEMPOTENCY_CONFLICT` Logs ใช้เฉพาะ route templates ใหม่และ safe diagnostics ตาม conventions เดิม

Go DTO roots `ReconciliationCreatedResponse`, `ReconciliationNoOpResponse` และ `TransactionConflictResponse` generate TypeScript, JSON Schema และ standalone validators ผ่าน pipeline เดิม ผล A อยู่ที่ [FT-17A validation](../../docs/product/ft-17a-validation.md). C เพิ่ม [native writer-first/failure-retry tests](internal/ledger/adapter/postgres/reconciliation_full_stack_integration_test.go), [54-case catalog](test/ft17-acceptance-catalog.json) และ [runner/compiler](test/ft17_acceptance_check.mjs) โดยไม่เปลี่ยน production API. คำสั่ง ผลตรวจจริง proof classes และ owner acceptance อยู่ใน [FT-17 Full-stack validation](../../docs/product/ft-17-validation.md)
