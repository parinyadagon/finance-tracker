# Backend internal conventions, revision 2

เอกสารนี้เป็น reference ของ convention ที่ใช้อยู่ใน `apps/backend/internal/` ครอบคลุม production files, tests และ shared helpers หลังจัด responsibility แล้ว รายละเอียดกติกาอยู่ที่เอกสารนี้ ส่วน [Backend README](../../apps/backend/README.md) อธิบาย implementation และ [Backend Architecture](backend-architecture.md) กำหนด boundaries กับทิศทาง dependencies

## รูปแบบชื่อ

ชื่อไฟล์ Go ใช้ lowercase snake_case โดย application entrypoints และ adapters ใช้รูปแบบ `<capability>[_operation]_<role>.go` เครื่องหมาย `[...]` หมายถึงส่วนที่มีหรือไม่มีก็ได้ ไม่ใช่ส่วนหนึ่งของชื่อไฟล์

- `capability` คือกลุ่มงานที่ระบบให้บริการ เช่น `account`, `transaction` หรือ `login`
- `operation` ระบุงานย่อยเมื่อจำเป็น เช่น `transaction_edit`, `transaction_detail` หรือ `income_create`
- `role` ระบุหน้าที่ของ declarations เช่น `service`, `ports`, `handler` หรือ `repository`

ใช้ subject หลักเป็นเอกพจน์ เช่น `account` และ `transaction` โดยคงชื่อกลุ่มงานเดิมที่ใช้อยู่ เช่น `read_views` ใช้คำว่า `edit` สำหรับชื่อไฟล์แก้ Account และ Transaction ส่วน `password_change`, `session_lookup`, `signup`, `login` และ `logout` คงศัพท์ของ capability เดิม

ชื่อไฟล์บอกกลุ่มความรับผิดชอบภายใน package จึงไม่กำหนดให้มีหนึ่งไฟล์ต่อ type หรือเพิ่ม service type เพื่อให้ตรงกับชื่อไฟล์ การใช้ role suffix เป็น convention ของโปรเจกต์ ส่วน Hexagonal Architecture กำหนด boundaries และทิศทาง dependencies ตามเอกสาร architecture

## Production files

| หน้าที่ | รูปแบบ | ตัวอย่างที่มีอยู่ |
|---|---|---|
| Domain model หรือ invariant | ชื่อโมเดล เพิ่ม operation เมื่อแยก invariant | `account.go`, `transaction.go`, `transaction_edit.go`, `transaction_delete_undo.go` |
| Application use case | `<capability>[_operation]_service.go` | `account_service.go`, `login_service.go`, `transaction_edit_service.go` |
| Application outbound contracts | `<capability>[_operation]_ports.go` | `account_ports.go`, `login_ports.go`, `transaction_detail_ports.go` |
| Private orchestration ที่ใช้ร่วมกัน | `<purpose>_workflow.go` | `income_expense_create_workflow.go`, `owner_lock_workflow.go` |
| Admission guard | `<purpose>_guard.go` | `rate_limit_guard.go` |
| HTTP route implementation และ registration | `<capability>[_operation]_handler.go` | `account_handler.go`, `transaction_edit_handler.go`, `transaction_detail_handler.go` |
| Persistence capability implementation | `<capability>[_operation]_repository.go` | `account_edit_repository.go`, `transaction_list_repository.go` |
| Dedicated database transaction scope | `<capability>[_operation]_unit_of_work.go` | `account_unit_of_work.go`, `transaction_edit_unit_of_work.go` |
| HTTP wire DTO | `<capability>_dto.go` | `account_dto.go`, `transaction_dto.go`, `auth_dto.go` |
| Build-only JSON Schema overlay ใน `contracts/` | `<subject>_schema.go` | `account_summary_schema.go`, `transaction_detail_schema.go` |
| Runtime schema readiness | `schema_readiness_checker.go` | Auth และ Ledger PostgreSQL รวม Platform schema checks |
| Background worker | `<purpose>_worker.go` | `transaction_cleanup_worker.go` |
| Technical adapter | `<purpose>_adapter.go` | `argon2_password_adapter.go`, `postgres_store_adapter.go` |
| Token generator | `<purpose>_generator.go` | `undo_token_generator.go` |

ชื่อไฟล์ support ระบุหน้าที่ของ helper โดยตรง ตามกลุ่มต่อไปนี้:

| หน้าที่ | ตัวอย่างที่มีอยู่ |
|---|---|
| Validation | `owner_validation.go`, `account_validation.go`, `uuid_validation.go`, `transaction_validation.go` |
| Normalization ที่ไม่ reject input | `login_identifier_normalization.go` |
| Policy | `session_policy.go`, `login_delay_policy.go` |
| DTO หรือ persistence mapping | `transaction_mapping.go`, `account_mapping.go`, `time_mapping.go` |
| SQL locks | `account_lock.go`, `category_lock.go` |
| Shared row representation | `transaction_row.go` |
| Catalog | `default_category_catalog.go`, `operation_catalog.go` |
| Decoder หรือ resolver | `json_decoder.go`, `client_ip_resolver.go`, `session_owner_resolver.go` |
| Supporting types ที่ใช้ร่วมตาม capability | `account_types.go`, `signup_persistence_types.go` |
| Named helper concept | `session_token.go`, `transaction_reference_ids.go`, `transaction_snapshot.go` |

Domain คงชื่อ concept files เช่น `name.go`, `identity.go`, `date.go` และ `types.go` โดยไม่เติม technical role suffix ส่วน technical packages ใช้ชื่อหน้าที่ที่ชัดอยู่แล้ว เช่น `server.go`, `renderer.go`, `runner.go`, `policy.go`, `connection_pool.go` และ `diagnostics.go`

### ขอบเขตของ declarations ในไฟล์

`_ports.go` ใช้ plural คงที่ แม้ในไฟล์มี interface เดียว Supporting types ที่เป็นส่วนหนึ่งของ contract อยู่ร่วมได้ ใช้ชื่อ capability เช่น `transaction_edit_ports.go` โดยไม่เติม service ซ้ำเป็น `transaction_edit_service_ports.go` ส่วน local consumer interfaces เช่น `DBTX` หรือ `Queryer` อยู่กับ adapter ที่ใช้ได้

Platform Idempotency ใช้ [store_ports.go](../../apps/backend/internal/platform/idempotency/store_ports.go) สำหรับ `Store`, `Request` และ `Record` ส่วน executable key validation อยู่ใน `key_validation.go`

Service file เก็บ commands, results และ private helpers ที่ใช้เฉพาะ use case นั้นได้ `_types.go` ใช้กับ supporting types ที่จัดเป็น capability contract group แยกอยู่แล้ว เช่น `account_types.go` และ `signup_persistence_types.go` การมีผู้ใช้หลาย use cases ไม่บังคับให้ย้าย result types ออกจาก service ที่เป็นเจ้าของ

`errors.go` ใช้เก็บ common error taxonomy ของ package เช่น [Ledger errors.go](../../apps/backend/internal/ledger/application/errors.go) ส่วน capability-owned errors อยู่กับ service เจ้าของได้แม้มีหลาย use cases ใช้ร่วม เช่น `ErrTransactionNotFound` ใน [transaction_detail_service.go](../../apps/backend/internal/ledger/application/transaction_detail_service.go) และ `TransactionConflictError` ใน [transaction_edit_service.go](../../apps/backend/internal/ledger/application/transaction_edit_service.go) การใช้ error ร่วมกันไม่บังคับให้ย้าย declaration ไป `errors.go`

การแยกไฟล์คง service receiver เดิม เช่น `ReadService` มี constructor ใน [read_views_service.go](../../apps/backend/internal/ledger/application/read_views_service.go) และมี methods ใน `category_list_service.go` กับ `transaction_recent_service.go` ส่วน `ReadTransaction` ยังเป็น method ของ `TransactionEditService` ใน [transaction_detail_service.go](../../apps/backend/internal/ledger/application/transaction_detail_service.go)

[repository.go](../../apps/backend/internal/ledger/adapter/postgres/repository.go) ของ Ledger เก็บ concrete `Repository`, constructor และ shared persistence context ชื่อ `_repository.go` ใช้กับ persistence capability รวม read ports ไม่กำหนดให้มี generic repository ต่อ table

Income, Expense และ Transfer PostgreSQL adapters คง UoW wrapper กับ capability methods ไว้ใน repository file เดียวได้ ส่วน `_unit_of_work.go` ใช้เมื่อแยก transaction scope เป็นหน้าที่เฉพาะแล้ว Delete กับ Undo คงอยู่ใน `transaction_delete_undo_repository.go` ร่วมกัน ส่วน maintenance cleanup อยู่ใน `transaction_cleanup_repository.go`

## Tests

Companion tests ของ application services และ adapters ใช้ `<capability>[_operation]_<role>[_scenario]_test.go` ส่วน integration tests ใช้รูปแบบเดียวกันและลงท้าย `_integration_test.go` Tests ของ Domain, support files และ technical packages ใช้ชื่อ concept หรือหน้าที่ของเจ้าของได้ ชื่อ scenario ที่ครอบหลาย capabilities ใช้ต่อได้ตามขอบเขต assertions จริง

| ขอบเขต | ตัวอย่างที่มีอยู่ |
|---|---|
| Domain models และ invariants | `domain_test.go`, `account_edit_test.go`, `transaction_edit_test.go` |
| Application service | `income_create_service_test.go`, `transaction_edit_service_validation_test.go` |
| Account Edit เป็น scenario ของ service หรือ handler เดิม | `account_service_edit_test.go`, `account_handler_edit_test.go`, `account_handler_edit_errors_test.go` |
| Handler scenario | `income_create_handler_logging_test.go`, `transaction_edit_handler_category_test.go` |
| Repository integration | `account_edit_repository_integration_test.go`, `transaction_edit_repository_http_integration_test.go` |
| Transfer suite ที่ครอบ Create, Edit, conversion, Delete และ Undo | `transfer_repository_integration_test.go`, `transfer_repository_http_integration_test.go` |
| Shared helper behavior | `owner_validation_test.go`, `transaction_reference_ids_test.go`, `transaction_snapshot_test.go` |
| Shared test support | `account_test_helpers_test.go` |
| Technical package role | `server_test.go`, `renderer_test.go`, `readiness_checker_test.go` |
| Cross-capability หรือ workflow scenario | `expense_income_concurrency_integration_test.go`, `read_views_integration_test.go`, `transaction_lifecycle_integration_test.go` |

Tests ไม่จำเป็นต้องจับคู่ production files หนึ่งต่อหนึ่ง Shared test support เก็บ fixtures และ test doubles โดยไม่มี top-level test ได้ ส่วนชื่อ `Test...` และ subtests อธิบาย concern กับ behavior ที่ตรวจ

Grouping ยึดสิ่งที่ assertions ต้องการพิสูจน์ เช่น standalone Account-list contract อยู่ใน [account_read_repository_integration_test.go](../../apps/backend/internal/ledger/adapter/postgres/account_read_repository_integration_test.go) ส่วนการอ่าน Account กลับหลัง Onboarding เป็น round-trip assertion ของ Onboarding workflow จึงอยู่ใน suite เดิมได้

Edit field validation และ precedence ตรวจผ่าน Edit wrapper ใน `transaction_edit_service_validation_test.go` ส่วน Transfer admission, canonical hash และ replay ตรวจผ่าน CreateTransfer ใน `transfer_create_service_test.go` การมี common validator ไม่บังคับให้เพิ่ม test file ตาม production helper ทุกไฟล์

Suffix `_integration_test.go` ไม่แยก execution ให้โดยอัตโนมัติ Go ยังใช้ `_test.go` เป็นเงื่อนไขของ test source ชื่อไฟล์ที่ลงท้ายด้วย GOOS หรือ GOARCH มีผลต่อการเลือกไฟล์ของ Go จึงต้องแยกจากชื่อ scenario ทั่วไป

## Shared helpers

Shared helpers อยู่ใน package ของผู้ใช้ร่วมและใช้ชื่อหน้าที่ที่ครอบ scope จริง ชื่อ use case เฉพาะอยู่กับ policy ที่เป็นของ use case นั้น

| ไฟล์เจ้าของ | Helpers และ responsibility ที่ใช้จริง |
|---|---|
| [owner_validation.go](../../apps/backend/internal/ledger/application/owner_validation.go) | `validatedOwnerID` สำหรับ loose domain ID และ `validatedUUIDOwnerID` สำหรับ strict UUID owner คง policies สองแบบแยกกัน |
| [uuid_validation.go](../../apps/backend/internal/ledger/application/uuid_validation.go) | `canonicalUUID` สำหรับ UUID shape และ canonicalization ที่หลายผู้ใช้เรียก |
| [transaction_reference_ids.go](../../apps/backend/internal/ledger/application/transaction_reference_ids.go) | `sortedUniqueReferenceIDs` ตัด empty, deduplicate และ sort strings โดยไม่ normalize IDs |
| [transaction_snapshot.go](../../apps/backend/internal/ledger/application/transaction_snapshot.go) | `stringValueOrEmpty` กับ `sameTransactionReferenceSnapshot` สำหรับ nullable snapshot values และการเทียบ Type, Version กับ reference IDs โดยคง nil-to-empty semantics |
| [transaction_validation.go](../../apps/backend/internal/ledger/application/transaction_validation.go) | Private `transactionFields`, `validateTransactionFields` และ `transactionFieldError` สำหรับ pure field validation, normalization และ field-error construction ที่ใช้ร่วม |
| [time_mapping.go](../../apps/backend/internal/ledger/adapter/postgres/time_mapping.go) | `nullableTime` แปลง `sql.NullTime` เป็น nullable time pointer ให้ lock helpers |
| [transaction_reference_usage_repository.go](../../apps/backend/internal/ledger/adapter/postgres/transaction_reference_usage_repository.go) | `markTransactionReferenceUsage` ประสาน reference usage ของ Edit และ Create Transfer โดยใช้ lower-level `markTransactionReferencesUsed` ในไฟล์เดียวกัน |

`validateTransactionEdit` อยู่ใน [transaction_edit_service.go](../../apps/backend/internal/ledger/application/transaction_edit_service.go) และเพิ่ม Edit version rule ส่วน `validateTransferCreate` อยู่ใน [transfer_create_service.go](../../apps/backend/internal/ledger/application/transfer_create_service.go) และรวม Transfer owner กับ idempotency-key errors Wrappers ทั้งสองใช้ common fields โดยไม่ส่ง owner, key หรือ version policy เข้า common validator

Transfer hash ใช้ normalized public `CreateTransferInput` เดิม ส่วน `transactionFields` เป็น private validation shape ไม่ใช่ wire DTO หรือ hash payload Public port methods `MarkEditedReferencesUsed` กับ `MarkTransferReferencesUsed` คงชื่อ capability เดิม แม้เรียก private PostgreSQL helper ร่วมกัน

## ขอบเขตของ convention และ tooling

Convention นี้จัดชื่อไฟล์และความเป็นเจ้าของ declarations โดยคง Go packages, module/import paths, public types, methods, ports, routes และ API contract เดิม Business rules อ้างอิง [PRD](../product/prd-thai.md) ส่วน dependency boundaries อ้างอิง Backend Architecture

บทบาทของไฟล์และ test grouping เป็นส่วนหนึ่งของ source review [archcheck](../../apps/backend/cmd/archcheck/main.go) ตรวจ import boundaries และ exact test-file exceptions จึงไม่ใช่ตัวตรวจ convention ทุกข้อ

ชื่อไฟล์ที่ tooling อ้างตรงอยู่ใน [tygo.yaml](../../apps/backend/tygo.yaml), [archcheck tests](../../apps/backend/cmd/archcheck/main_test.go) และ [lifecycle query independence tool](../../apps/backend/tools/lifecycle-query-independence.mjs) การย้ายหรือเปลี่ยนชื่อรวม references ที่ได้รับผลไว้ใน logical change เดียวกัน

[Contracts generator](../../apps/frontend/tools/contracts.mjs) เก็บ source-path fingerprints ใน generated manifest การ rename หรือ split source ที่เป็น generator input จึงทำให้ manifest เปลี่ยนได้แม้ DTO, schema และ validator เดิมไม่เปลี่ยน Generated output ที่ได้รับผลอยู่ใน commit เดียวกับ source change โดยคง API contract เดิม
