# Backend Architecture

FT-14 ใช้ Ledger application ports สำหรับ Delete/Undo และ cleanup, PostgreSQL/token/worker เป็น adapters โดย `cmd/api` ประกอบ worker ที่ใช้ process context; รายละเอียด implementation และผลตรวจอยู่ใน [FT-14 validation](../product/ft-14-validation.md)

เอกสารนี้กำหนดแนวทางสถาปัตยกรรมเป้าหมายสำหรับ Go API ของระบบใน Domain **Finance Tracking** ซึ่งได้รับการยืนยันเป็น `accepted` ตาม [DEC-0008](../decisions/0008-pragmatic-ddd-hexagonal-modular-monolith.md) ปัจจุบันมี composition root, Platform foundation, Authentication lifecycle ตั้งแต่ Public Sign Up ถึง Change Password และ Ledger domain/schema/application/persistence/HTTP สำหรับ default categories, บัญชีแรก, การเพิ่ม/แก้บัญชีหลัง Onboarding, create Income พร้อม idempotency และ read views ขั้นต่ำสำหรับหมวด/รายการล่าสุด/derived account balance ตาม [README ของ Backend](../../apps/backend/README.md) ส่วน capability การเงินอื่นที่ยังไม่มี implementation เป็น design baseline

[PRD ภาษาไทย](../product/prd-thai.md) ยังคงเป็น source of truth ของ requirements และ business rules ส่วน [คำศัพท์กลางของโดเมน](../product/domain-glossary.md) เป็นแหล่งอ้างอิงชื่อและความหมายที่ใช้ใน architecture และ source code

## ขอบเขตระบบ

Next.js Web และ Go API ยังคงเป็นสอง services ภายใน monorepo เดียวตาม [DEC-0002](../decisions/0002-nextjs-go-monorepo.md) โดยคำว่า Modular Monolith ในเอกสารนี้หมายถึงโครงสร้างภายใน Go API ซึ่งรันเป็น process เดียวและใช้ PostgreSQL เดียว ไม่ได้หมายความว่าทั้งระบบรวมเป็น process เดียว

Go API ใช้แนวทางต่อไปนี้ร่วมกัน:

- **Pragmatic DDD** — ใช้ domain model กับกฎที่มีผลต่อความถูกต้องของการเงิน โดยไม่สร้าง abstraction ที่ยังไม่มีความจำเป็น
- **Hexagonal Architecture** — แยก business rules ออกจาก HTTP, SQLx, PostgreSQL และรายละเอียดภายนอก
- **Modular Monolith** — แบ่งความรับผิดชอบตาม business capability แต่ประกอบและ deploy เป็น Go service เดียว

## Strategic Domain Model

Domain หลักของระบบคือ **Finance Tracking** โดยแบ่งปัญหาและภาษาตาม Bounded Context ดังนี้:

| Bounded Context | Subdomain classification | ความรับผิดชอบหลัก |
|---|---|---|
| **Ledger** | Core — Ledger Accuracy | รักษาความถูกต้องของบัญชีการเงิน หมวดหมู่ ธุรกรรม การโอน การกระทบยอด รายการปรับยอด และ balance |
| **Budgeting** | Supporting | เก็บวงเงินรายเดือนตามหมวดและคำนวณสถานะเทียบกับรายจ่ายจริงจาก Ledger |
| **Reporting & Insights** | Supporting | สร้าง Dashboard, Reports, aggregates และ drill-down แบบ read-only |
| **Authentication** | Generic | จัดการผู้ใช้ การเข้าสู่ระบบ session และ password โดยไม่เป็นเจ้าของข้อมูลการเงิน |

Ledger Accuracy เป็น Core Subdomain เพราะความถูกต้องของผลกระทบทางการเงิน การโอน การกระทบยอด และ balance เป็นความสามารถที่ระบบต้องรักษาอย่างเข้มงวด ส่วน Context อื่นสนับสนุนการวางแผน การอ่านข้อมูล และการควบคุมการเข้าถึง

```mermaid
flowchart LR
    Auth["Authentication<br/>Generic Context"]
    Ledger["Ledger<br/>Core Context<br/>Ledger Accuracy"]
    Budget["Budgeting<br/>Supporting Context"]
    Reporting["Reporting & Insights<br/>Supporting Context"]

    Auth -->|Authenticated UserID| Ledger
    Auth -->|Authenticated UserID| Budget
    Auth -->|Authenticated UserID| Reporting
    Ledger -->|Expense totals via Query Port| Budget
    Ledger -.->|Read-only SQL read model| Reporting
    Budget -.->|Read-only SQL read model| Reporting

    classDef core fill:#fff3ed,stroke:#eb6c36,color:#2d3142,stroke-width:2px;
    classDef supporting fill:#f2f5fa,stroke:#4f5d75,color:#2d3142;
    classDef generic fill:#f5f5f5,stroke:#7a8399,color:#2d3142;
    class Ledger core;
    class Budget,Reporting supporting;
    class Auth generic;
```

ความสัมพันธ์ใน Context Map มีความหมายดังนี้:

- Authentication เป็น upstream ด้านตัวตน แต่ Context การเงินรับเฉพาะ `UserID` ที่ผ่านการยืนยันแล้ว ไม่ import หรือแชร์ `User` domain model
- Ledger เป็น upstream ของ Budgeting ผ่าน Ledger query port ที่ใช้ภาษาของ use case เช่นยอด Expense จริงของหมวดและเดือน
- Reporting เป็น downstream read model ที่อ่านข้อมูลจาก Context เจ้าของข้อมูลโดยไม่ส่งคำสั่งกลับไปแก้ business state
- ไม่มี Shared Kernel ระหว่าง Context ใน MVP; type ที่มีชื่อคล้ายกันต้องมีเจ้าของและความหมายชัดเจน

## Bounded Context และ Module Boundaries

เมื่อเริ่ม implementation แต่ละ Bounded Context จะเป็น capability module ภายใน Go API ส่วน Platform เป็นโครงสร้างพื้นฐานร่วมและไม่ใช่ Bounded Context

| Module | Context | ข้อมูลที่เป็นเจ้าของ |
|---|---|---|
| `auth` | Authentication | Users, sessions และ auth rate-limit state |
| `ledger` | Ledger | Financial accounts, categories และ transactions |
| `budget` | Budgeting | Monthly budgets และ budget items |
| `reporting` | Reporting & Insights | ไม่มี write model ในช่วงเริ่มต้น |
| `platform` | ไม่ใช่ Bounded Context | Idempotency records และ technical state ที่ไม่ใช่ business entity |

Onboarding เป็น application workflow ที่ประสาน Authentication กับ Ledger ส่วน Settings เป็น UI/application composition และ theme เป็น frontend concern ใน MVP ทั้งสองอย่างไม่เป็น Bounded Context หรือ domain module แยก เว้นแต่ภายหลังจะมีกฎและ lifecycle ของตนเองชัดเจน

## Hexagonal Dependency Rules

~~~text
Inbound Adapter ──> Application ──> Domain
                         │
                         └──> Output Port <── Outbound Adapter
~~~

- `domain` เก็บ entity, value object, policy และ invariant โดยไม่ import Echo, SQLx, HTTP DTO หรือ PostgreSQL type
- `application` จัดลำดับ use case, กำหนด transaction boundary และประกาศ ports ที่ use case ต้องใช้
- `adapter/http` แปลง HTTP request/response กับ application commands และ results
- `adapter/postgres` ใช้ SQLx และ PostgreSQL เพื่อ implement output ports
- `cmd/api` เป็น composition root สำหรับสร้าง concrete adapters และเชื่อม dependencies
- Module อื่นเรียกผ่าน application API ที่เปิดเผยเท่านั้น ห้าม import domain internals หรือ adapters ของอีก module
- ห้ามสร้าง dependency cycle ระหว่าง modules
- ไม่สร้าง generic repository ต่อทุก table; ใช้ port ตาม capability ที่ application use case ต้องการจริง

Ledger implementation ปัจจุบันแยก `OnboardingService` และ `AccountService` ภายใน package `application` เดียว โดยใช้ `AccountUnitOfWork`/`AccountTransaction` และ `AccountReader` ตาม capability; HTTP composition แยก `RegisterOnboarding`/`RegisterAccounts` ส่วน PostgreSQL ใช้ concrete Repository และ transaction implementation ร่วมกับ Income/Expense การแยกนี้คง consistency boundaries, owner advisory lock และ transaction sequence เดิม ดูไฟล์และ wiring ที่ [Backend README](../../apps/backend/README.md#ledger-onboarding-และ-accounts-application) โฟลเดอร์ `application/port/` ใน target blueprint ด้านล่างเป็นเป้าหมายของระบบเต็ม ไม่ใช่ข้อกำหนดให้แยก Go package ใน refactor นี้

## ชื่อไฟล์ใน internal

ใช้ชื่อแบบ lowercase snake_case โดย application และ adapters ระบุ capability และบทบาทเป็น `<capability>[_operation]_<role>.go` เพราะแต่ละ package มีทั้ง orchestration, contracts และ helpers ส่วน Domain ใช้ชื่อโมเดลหรือ invariant ทางธุรกิจ ไม่บังคับ suffix ของ technical layer

| หน้าที่ | รูปแบบและตัวอย่าง |
|---|---|
| Domain model/invariant | `account.go`, `transaction.go`, `transaction_edit.go` |
| Application use case | `account_service.go`, `income_create_service.go` |
| Application outbound contracts | `account_ports.go`, `income_create_ports.go` |
| Private orchestration ร่วม | `income_expense_create_workflow.go`, `owner_lock_workflow.go` |
| HTTP route implementation | `income_create_handler.go`, `transaction_list_handler.go` |
| Persistence capability implementation | `income_create_repository.go`, `transaction_list_repository.go` |
| Dedicated transaction scope เมื่อแยกเป็นหน้าที่เฉพาะ | `<capability>_unit_of_work.go` |
| HTTP DTO | `auth_dto.go`, `platform_dto.go`; Ledger ใช้ `account_dto.go`, `onboarding_dto.go`, `transaction_dto.go` |
| Build-only schema overlay | `transaction_detail_schema.go`, `auth_response_schema.go` ภายใน `contracts/` เดิม |
| Runtime schema readiness | `schema_readiness_checker.go` |

ใช้ `_ports.go` แบบ plural คงที่สำหรับกลุ่ม contracts ของ capability เดียวกัน ไม่เปลี่ยนตามจำนวน interfaces และไม่สร้างหนึ่งไฟล์ต่อ interface ส่วน local consumer interfaces ของ handler/repository/checker อยู่กับผู้ใช้ได้ ไฟล์ service เก็บ commands/results และ helpers ที่ใช้เฉพาะ use case นั้นได้ การตั้งชื่อไม่บังคับให้เพิ่ม service หรือ repository types ใหม่

Support files ใช้หน้าที่จริง เช่น `_policy.go`, `_validation.go`, `_mapping.go`, `_guard.go`, `_worker.go`, `_generator.go` หรือ `_adapter.go` ไม่เรียกทุก helper ว่า service และไม่เรียก technical adapter ทุกตัวว่า repository ส่วนชื่อ role ที่ชัดใน technical package เช่น `server.go`, `renderer.go`, `runner.go` และ `policy.go` ใช้ต่อได้

หลังระยะ rename แยก responsibility กลุ่มแรกแล้ว: Ledger HTTP DTO แยกตาม Account, Onboarding และ Transaction; application ports แยก Detail จาก Edit และ Cleanup จาก Delete/Undo; Auth แยก progressive delay policy จาก identifier normalization; Platform Idempotency แยก Store contracts จาก key validation ทั้งหมดยังคง package, declarations, signatures, JSON tags และพฤติกรรมเดิม ไม่มี service types หรือชั้นเรียกใหม่

กลุ่มที่สองแยก read views และ transaction edit/detail ใน application/HTTP แล้ว โดยคง `ReadService`, `TransactionEditService`, constructors และ public registration functions เดิม Methods อยู่ในไฟล์ category/recent/edit/detail ตามหน้าที่ ส่วน HTTP ใช้ private factories ที่คืน handler closures เดิมตอน register routes คง route order และ dependencies เดิม Shared summary/detail/error mapping อยู่ใน `transaction_mapping.go` ส่วน reference ID ordering อยู่ใน `transaction_reference_ids.go`, snapshot accessor/comparator อยู่ใน `transaction_snapshot.go` และ loose/strict UUID owner validation อยู่ร่วมกันใน `owner_validation.go` โดยคงกฎเดิมแยกกัน `transaction_validation.go` เป็นเจ้าของ pure field validation/normalization ที่ Edit/Transfer ใช้ร่วมกัน และ field-error constructor สำหรับ Edit/Transfer/Delete/Undo โดย Edit wrapper ตรวจ version และ Transfer wrapper รวม owner/idempotency-key errors ใน service ของแต่ละ use case; Transfer hash ยังใช้ normalized public `CreateTransferInput` เดิม

กลุ่มที่สามแยก PostgreSQL ทั้งหกไฟล์แล้ว โดยคง `Repository` และ `ledgerTransaction` ใน `repository.go` แยก Account/Edit UoW, category/recent/detail queries, account mutation, transaction insert, balance range, shared rows/locks/reference usage/time mapping และ expired cleanup ตามหน้าที่ ส่วน Delete/Undo ยังคง UoW กับ lifecycle SQL ใน `transaction_delete_undo_repository.go` เดียวกัน ไม่เปลี่ยน SQL, receivers, signatures, isolation, transaction boundaries, lock order หรือ diagnostics

ระยะ rename และแยก responsibility ตาม revision 2 ครบทั้งสามกลุ่มแล้ว การจัดไฟล์ยังคง Go packages, public declarations, composition root และ API contract เดิม ดูตำแหน่ง implementation ใน [Backend README](../../apps/backend/README.md#ledger-onboarding-และ-accounts-application)

Tests ใช้ชื่อ capability/role/scenario และลงท้าย `_test.go` ส่วน integration tests ใช้ `_integration_test.go` ตาม convention แต่ suffix นี้ไม่แยก execution ให้อัตโนมัติ Tests ที่ตรวจหลาย capabilities คงชื่อ scenario ได้ และต้องอ่าน scope จริงก่อน rename ไม่แทน prefix เพียงอย่างเดียว

## Static analysis ที่มี implementation

[Go archcheck](../../apps/backend/cmd/archcheck/main.go) ตรวจ source imports ทุก `.go` ใต้ `cmd`, `internal`, `migrations` รวม tests และ build tags ที่ไม่ active โดยไม่อาศัย compiler package selection ไฟล์ที่ parse ไม่ได้หรือ source layout ไม่รู้จักทำให้ check ไม่ผ่าน

| Source | Dependencies ที่ checker อนุญาต |
|---|---|
| Domain | Domain ของเจ้าของเดียวกัน, pure standard-library allowlist, `golang.org/x/text` และ embedded `time/tzdata` |
| Application | Application API ของ modules, Domain ของเจ้าของเดียวกัน, pure dependencies และ `crypto/rand` สำหรับ token generation |
| Adapter | Application API, Domain ของเจ้าของเดียวกัน, adapter package เดียวกัน และ Platform |
| Platform | Platform และ embedded `migrations`; ห้าม production imports เข้า business modules |
| Composition (`cmd`, `migrations`) | Concrete dependencies ที่ใช้ประกอบระบบ |

Application ใช้ technical idempotency contract ได้เฉพาะ `Store`, `Request`, `Record`, `ValidKey` ตรวจ selectors ของ named imports รวม aliases; dot/blank imports ของ contract ไม่ผ่าน Tests ใช้ `testing`/`reflect` เพิ่มได้ ข้อยกเว้นข้าม adapter ของ integration composition ระบุเป็นคู่ exact source file/import ใน `compositionTestImports` ไม่ยกเว้นให้ production siblings หรือ tests อื่น

[Checker tests](../../apps/backend/cmd/archcheck/main_test.go) ตรวจกฎด้วย source fixtures และ repository จริง `go vet`, compiler และ tests ยังตรวจ compiled code ตาม build tags ที่ active จึงไม่กล่าวอ้างว่าตรวจ dependency cycles ของทุก build-tag combination แล้ว Import analysis ไม่พิสูจน์ SQL table ownership, transaction locks/atomicity, money precision หรือผลข้างเคียงภายใน dependencies เรื่องเหล่านี้ยังต้องใช้ code review และ behavior/integration tests

Architecture checker parse ด้วย `parser.SkipObjectResolution` และใช้ `go/types.Info.Uses` แยก imported package จาก local bindings สำหรับ idempotency contract การ resolve นี้ทำต่อไฟล์ด้วย importer ที่สร้างเฉพาะ package identity เพื่อครอบคลุม source ที่ build tags ไม่เลือก ไม่ใช่ compiler ที่ตรวจ API types จริง หาก qualifier ที่เกี่ยวข้อง resolve ไม่ได้ให้ check ไม่ผ่าน

[Deprecated API gate](../../apps/backend/tools/cmd/deprecatedcheck/main.go) ใช้ upstream Staticcheck `v0.8.1` rule `SA1019` และกฎ `DEPR1001` เสริมเฉพาะ deprecated binding fields ของ `go/ast.Ident.Obj`, `go/ast.File.Scope`, `go/ast.File.Unresolved` ตั้งแต่ Go 1.22 Upstream เวอร์ชันนี้ละ trailing field comments และไม่มี fields เหล่านี้ในข้อมูล stdlib deprecations กฎเสริมตรวจ canonical field object รวม aliases, embedded fields และ composite literals ไม่ตรวจจากชื่อ `Obj` อย่างเดียว

`DEPR1002` ใช้ upstream `facts/deprecated.Analyzer` สำหรับ canonical symbols/packages ของ module `finance-tracker/apps/api` และ subpackages เพราะ `SA1019` มอง import paths ที่ไม่มีจุดเป็น stdlib แล้วข้าม entries ที่ไม่รู้จัก กฎนี้ตรวจ identifier uses รวม same-package uses, dot imports และ generic method/field origins และตรวจ deprecated package annotations จาก import specs รวม blank imports อนุญาตให้ประกาศ deprecated API ที่ยังไม่มี use ได้ ไม่เขียน comment parser ใหม่

Gate ใช้ `-checks=SA1019,DEPR1001,DEPR1002 -show-ignored -fail=all` แบบ text diagnostics กับ Backend `./...` และ handwritten `tools/cmd/...` Findings ที่ถูก `//lint:ignore` หรือ `//lint:file-ignore` ยังทำให้ command ไม่ผ่าน ตรวจ active build tags และ tests ที่ compiler เลือก ต่างจาก architecture checker ที่อ่านทุก source `SA1019` ตรวจ imported package/symbol annotations แต่มีข้อยกเว้นของ upstream เช่น same-package uses ของ external packages, deprecated function bodies และ stdlib entries ที่ upstream ยังไม่รู้จัก `DEPR1002` เข้มงวดกับ project uses ที่มี upstream facts แต่ไม่ตรวจ external dotless modules อื่น จึงไม่ใช่หลักฐานว่าตรวจ deprecated APIs ทุกตัวแล้ว ไม่ตรวจ live Go module retirement metadata [CLI tests](../../apps/backend/tools/cmd/deprecatedcheck/main_test.go) ยืนยันทั้ง rejected APIs, suppression และ modern/unrelated fields ที่ต้องผ่าน

## Data Ownership และการสื่อสารระหว่าง Module

Ledger application จัด outbound interfaces ของทุก capability ไว้ใน `*_ports.go` ภายใน Go package เดิม รวม private capability ของ shared transaction creation; ไฟล์ ports เก็บ contracts ส่วน owner-lock orchestration อยู่ใน `owner_lock_workflow.go` และ services/helpers อยู่ในไฟล์ implementation รายการไฟล์อยู่ใน [Backend README](../../apps/backend/README.md#ledger-onboarding-และ-accounts-application) การจัดไฟล์นี้ไม่เพิ่ม package/layer หรือเปลี่ยน ports, transaction boundaries และ wiring

Auth application ใช้ convention เดียวกัน: password, registration, Sign Up/Login rate limiting, Logout, current session, Change Password และ rate-limit reservation interfaces อยู่ใน `*_ports.go` ตาม capability ภายใน package `application` เดิม ส่วน types, policies, errors และ use-case bodies อยู่ในไฟล์ implementation ไม่รวม Signup/Login rate-limit ports เข้าด้วยกันและไม่เปลี่ยน constructors, adapters, session policies หรือ transaction boundaries รายการ ports และ persisted expiry contract อยู่ใน [Backend README](../../apps/backend/README.md#http-endpoints-และ-configuration)

- ทุก business module เขียนเฉพาะ table ที่ตนเป็นเจ้าของ แม้ทุก module ใช้ PostgreSQL เดียวกัน ส่วน Platform เขียน technical state ผ่าน ports ที่ application use case เรียกใช้
- Foreign key ระหว่างข้อมูลต่าง module ใช้ได้เมื่อจำเป็นต่อ constraints ใน PRD แต่ foreign key ไม่ได้ให้สิทธิ์อีก module เขียนข้อมูลนั้น
- การเรียกข้าม module ใช้ in-process application interface ไม่ใช้ HTTP ภายใน Go process
- Context การเงินเก็บเพียง `user_id`/`UserID` สำหรับ ownership และไม่แชร์ `User` entity จาก Authentication
- `budget` ขอ Actual Budget Usage จาก Ledger query port แทนการอ่าน table ของ Ledger โดยตรงหรือบันทึก mutable usage ซ้ำ
- `reporting` เป็นข้อยกเว้นด้านการอ่าน โดยใช้ parameterized optimized SQL อ่านข้าม table เพื่อสร้าง read model ได้เฉพาะใน PostgreSQL adapter และห้ามใช้เส้นทางนี้แก้ business state
- ทุก Reporting query ต้องกรอง `user_id`, ตัด soft-deleted records และรักษาความหมายของ Balance, Income, Expense, Transfer, Adjustment และ Refund ตาม Ledger
- การเปลี่ยน schema หรือความหมายที่ Reporting อ้างต้องปรับ migration และ PostgreSQL integration tests ของ query ที่เกี่ยวข้องพร้อมกัน
- `platform` ต้องไม่กลายเป็นที่รวม business rules หรือ type ทั่วไปที่ไม่มีเจ้าของ

## Domain และ Consistency Boundaries

Aggregate เริ่มต้นอ้างอิง mutable aggregates ที่ PRD ระบุ:

| Aggregate | ขอบเขตหลัก |
|---|---|
| `FinancialAccount` | ชื่อ ประเภท ยอดตั้งต้น วันที่เริ่มติดตาม version และ archive lifecycle |
| `Category` | ประเภท ชื่อ การเป็นหมวดระบบ version และ archive lifecycle |
| `Transaction` | ประเภท จำนวน บัญชี หมวด เวลา note version และ delete/Undo lifecycle |
| `MonthlyBudget` | เดือน version และ Budget Items ของเดือนนั้น |

การแปลง Aggregate เหล่านี้เป็น PostgreSQL tables, ownership foreign keys และ constraints อธิบายใน [Database Design: MVP v1](../database/database-design.md) โดย persistence model ไม่เปลี่ยนขอบเขตของ Domain Aggregate

- Budget Item เป็นส่วนหนึ่งของ Monthly Budget ไม่ใช่ aggregate แยก
- Transfer เป็น Transaction เดียว ไม่แยกเป็นสอง aggregates ตามบัญชีต้นทางและปลายทาง
- Adjustment เป็น Transaction ที่สร้างผ่าน Reconciliation เท่านั้น
- Reconciliation เป็น Ledger application use case ไม่ใช่ aggregate ที่จัดเก็บแยก
- Category เป็น aggregate แยกจาก Transaction; Transaction อ้าง Category ด้วย ID และไม่แก้ lifecycle ของ Category
- FinancialAccount ไม่ถือ collection ของ Transaction ทั้งหมด เพราะประวัติสามารถโตได้โดยไม่มีขอบเขต
- Balance มาจาก Opening Balance และ Transactions ที่ยังมีผลตาม [DEC-0003](../decisions/0003-ledger-derived-balances.md) จึงไม่มี mutable current balance เป็น source of truth
- Budgeting เก็บเฉพาะวงเงินที่วางแผนไว้ ส่วน Actual Budget Usage คำนวณจาก Ledger และไม่เป็น mutable field ของ MonthlyBudget
- Mutable aggregates ใช้ optimistic concurrency ด้วย version ตาม PRD
- Ledger ใช้ strong synchronous consistency สำหรับ Transfer, Reconciliation และคำสั่งแก้ธุรกรรม การทำงานเหล่านี้คง Transaction เป็น consistency boundary หลัก พร้อมล็อกและอ่าน FinancialAccount ที่ได้รับผลภายใน PostgreSQL transaction เดียวเพื่อป้องกันยอดล้าสมัย ไม่ใช้ event bus หรือ eventual consistency ในเส้นทางนี้

## Command Flow และ Transaction Boundary

สำหรับคำสั่งที่แก้ข้อมูล:

1. HTTP adapter แปลง Go DTO เป็น application command และส่งตัวตนของผู้ใช้ที่ผ่าน authentication แล้ว
2. Application service ตรวจ ownership และ validation ที่เกี่ยวข้องกับ use case
3. Application service เปิด `READ COMMITTED` database transaction ผ่าน port และเมื่อ PRD กำหนด idempotency ให้ Platform adapter จอง scope แบบ atomic ก่อน Account locks; request ที่ไม่ได้ claim ต้องอ่าน committed record ด้วย statement ใหม่แล้ว replay หรือคืน `409 IDEMPOTENCY_CONFLICT` โดยไม่ทำ business mutation
4. Request เจ้าของ claim ล็อก FinancialAccount ที่ได้รับผลตาม `account_id` จากน้อยไปมาก
5. Domain model ตรวจ invariant และคำนวณ state transition โดย Transaction type เปลี่ยนได้เฉพาะระหว่าง Income, Expense และ Transfer; Adjustment เปลี่ยน type ไม่ได้
6. Ledger adapter บันทึก business mutation กับ version และ Platform idempotency adapter เติม replay metadata ภายใน transaction เดียวกัน
7. API ตอบ success หลัง commit สำเร็จเท่านั้น และ rollback ทั้ง claim กับ business mutation เมื่อเกิด error

Reconciliation ต้องออก balance query เป็น SQL statement ใหม่หลังได้ FinancialAccount locks ครบ ห้ามใช้ผล balance ที่อ่านก่อน lock เพื่อให้ `READ COMMITTED` เห็น Ledger mutation ที่ commit ระหว่างรอ lock รายละเอียด physical protocol อยู่ใน [Database Design: MVP v1](../database/database-design.md)

Update และ delete ของ mutable aggregate ต้องตรวจ version และคืน `409 RESOURCE_CONFLICT` โดยไม่มี partial write เมื่อ version ไม่ตรง ส่วน retry ด้วย Idempotency-Key เดิมต้องยึดกฎใน PRD และ diagrams ด้าน concurrency

## Query Flow

- Ledger query ports คำนวณ balance ปัจจุบันและ balance ณ เวลาที่กำหนดจาก source-of-truth transactions
- FT-12A ใช้ Transaction list application service/read port และ PostgreSQL/HTTP adapters แยกจาก bounded recent view; list count/page/labels และ filter options ใช้ read-only `REPEATABLE READ` snapshot ต่อ request ไม่มี business row locks หรือ writes รายละเอียด query/transport และข้อจำกัด offset pagination อยู่ใน [Backend README](../../apps/backend/README.md#transaction-list-api-และ-filter-options-ft-12a)
- Budget ใช้ Ledger query port เพื่อคำนวณยอดใช้จริง โดยไม่บันทึกยอดใช้เป็น state ซ้ำ
- Reporting adapters ใช้ parameterized aggregate queries ใน PostgreSQL และคืน read models โดยไม่บังคับโหลด aggregates
- Dashboard, Budget และ Reports ต้องตัด soft-deleted transactions และใช้ timezone Asia/Bangkok ตาม PRD
- Dashboard รวม balance ของบัญชี archived ไว้ในยอดเงินรวม แต่คืน read model ที่แยกบัญชี active และ archived เพื่อให้ UI แสดงคนละกลุ่มพร้อมสถานะ

### Auth password adapter และ session policy ที่มี implementation แล้ว

Auth application เป็นเจ้าของ credential normalization/validation, password hash/verify ports, shared errors, session token generation/hash และ session policy ส่วน `auth/adapter/password` เป็นเจ้าของ Argon2id implementation, encoded hash parsing และ slot ที่ hash/verify ใช้ร่วมกัน Composition root สร้าง adapter แล้ว inject ผ่าน ports โดย application ไม่ import concrete adapter รายละเอียดและ source links อยู่ใน [Backend README](../../apps/backend/README.md#http-endpoints-และ-configuration)

Session creation/rotation ใช้ database clock PostgreSQL แปลง policy เป็น calendar-day intervals และคืน `expires_at` ที่บันทึกจริงหลัง commit ผ่าน internal application result; HTTP ใช้ค่านั้นตั้ง cookie โดย transport DTOs ไม่เพิ่ม expiry field Session lookup, password-change precheck และ mutation ใช้ policy เดียวกัน Precheck อ่านอย่างเดียวก่อน Argon2id โดยไม่ต่ออายุ session และไม่แทน authoritative check ใน mutation transaction Login และ Change Password จัดลำดับที่ user row ก่อน session locks โดยไม่ถือ lock ระหว่าง Argon2id และตรวจ credential/session authority หลังรอ locks ตาม [protocol ที่ implement แล้ว](../../apps/backend/README.md#http-endpoints-และ-configuration) User lock ใช้ `FOR NO KEY UPDATE` เพื่อให้ FK key-share ของ Logout security event ผ่านได้

## Target Directory Blueprint

โครงสร้างนี้เป็นเป้าหมายของระบบเต็ม ปัจจุบันมี `cmd/api`, Platform foundation, Auth migrations/lifecycle และ Ledger domain/application กับ PostgreSQL/HTTP adapters สำหรับ schema readiness, default categories, การสร้างบัญชีแรกและบัญชีเพิ่ม, การแก้บัญชีพร้อม version conflict และ active-account query แล้วตาม [README ของ Backend](../../apps/backend/README.md) FT-10A เพิ่ม Income Domain foundation, Transaction/Idempotency migrations และ Platform idempotency schema readiness แล้ว FT-10B เพิ่ม Income application orchestration และ Ledger/Platform PostgreSQL adapters ที่แชร์ transaction เดียวกันผ่าน technical Store port แล้ว FT-10C เพิ่ม Income HTTP adapter/composition/generated DTOs กับ application read-view ports และ PostgreSQL queries สำหรับ active income categories, bounded recent Transactions และ derived account snapshots หลัง lock แล้ว FT-10D มี Income UI ตาม Frontend README และ FT-11A เพิ่ม Expense Domain/application/PostgreSQL/HTTP/generated contracts กับ active expense categories โดยแชร์ creation orchestration, validation, category locking, persistence และ range checks กับ Income; canonical Income payload คงเดิมและ idempotency scope แยกตาม operation ส่วน Budgeting, Reporting และ capability การเงินอื่นยังเป็น design baseline:

~~~text
apps/backend/
├─ cmd/api/
│  └─ main.go
├─ internal/
│  ├─ auth/
│  │  ├─ domain/
│  │  ├─ application/
│  │  │  └─ port/
│  │  └─ adapter/
│  │     ├─ http/
│  │     ├─ password/
│  │     └─ postgres/
│  ├─ ledger/
│  │  ├─ domain/
│  │  ├─ application/
│  │  │  └─ port/
│  │  └─ adapter/
│  │     ├─ http/
│  │     └─ postgres/
│  ├─ budget/
│  │  ├─ domain/
│  │  ├─ application/
│  │  │  └─ port/
│  │  └─ adapter/
│  │     ├─ http/
│  │     └─ postgres/
│  ├─ reporting/
│  │  ├─ application/
│  │  └─ adapter/
│  │     ├─ http/
│  │     └─ postgres/
│  └─ platform/
│     ├─ clock/
│     ├─ idempotency/
│     ├─ observability/
│     └─ postgres/
└─ migrations/
~~~

ไม่สร้าง `common`, `utils` หรือ `shared` ล่วงหน้า ให้ย้ายเฉพาะ concept ที่มีการใช้ร่วมกันจริงและมีความหมายเดียวกันหลังเริ่ม implementation

## แนวทางที่ยังไม่ใช้ใน MVP

- Microservices ภายใน Go backend
- Event Sourcing
- Event bus หรือ transactional outbox
- CQRS infrastructure แบบแยกระบบ
- Generic repository หรือ base aggregate framework
- Domain event สำหรับทุก state change

Read/write paths แยกเชิงความรับผิดชอบได้ แต่ยังใช้ process และ PostgreSQL เดียวกัน การเพิ่มแนวทางข้างต้นภายหลังต้องมี use case และ trade-off ที่ตรวจสอบได้ก่อน

## Testing Boundaries

ผลตรวจ implementation ของ Ledger/Auth หลัง BE-R01–R04 และขอบเขตที่ยืนยันด้วย PostgreSQL/browser อยู่ใน [Backend refactor validation](../product/backend-refactor-validation.md) โดยแยกผลอัตโนมัติจาก owner acceptance

- Domain unit tests ครอบคลุม Money, transaction invariants, balance formula, Reconciliation และ budget status โดยไม่ใช้ database
- Application tests ครอบคลุม orchestration, ownership, conflict, idempotency และ rollback ผ่าน test doubles ของ ports
- PostgreSQL integration tests ครอบคลุม SQLx queries, constraints, transaction boundaries, account locking, Reporting cross-context queries และ aggregate queries
- Contract tests ของ Ledger query port ครอบคลุม Actual Budget Usage ที่ Budgeting ใช้ โดยไม่ผูก Budgeting เข้ากับ schema ของ Ledger
- End-to-end tests ครอบคลุม critical user journeys ตาม PRD ผ่าน Next.js, Go API และ PostgreSQL
- Go DTOs ยังคงเป็น API contract source ตาม [DEC-0005](../decisions/0005-go-dtos-as-api-contract.md)
