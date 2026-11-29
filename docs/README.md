# Finance Tracker Documentation

[FT-19C validation](product/ft-19c-validation.md) บันทึก matrix 12 Test cases และ 5 acceptance criteria, focused PostgreSQL และสถานะ full-stack proof โดยแยกผลที่รันจริงจาก Budget handoff และ owner acceptance ที่ยังรอ

[FT-19B validation](product/ft-19b-validation.md) บันทึก Category Settings UI, generated boundary, retained draft/read-adopt-submit recovery, existing transaction regression และ B-owned actual browser proof โดยแยก controlled faults, owner acceptance และผลรวมที่ C ยังต้องตรวจ

[FT-19A validation](product/ft-19a-validation.md) บันทึก Category lifecycle Backend/API, deterministic PostgreSQL race/rollback, contracts และ verified HTTPS โดยแยกผลทางเทคนิคจาก owner acceptance และขอบเขต UI/Budget

[FT-18C validation](product/ft-18c-validation.md) รวมผลทางเทคนิค 14 Test cases และ 6 acceptance criteria พร้อม source provenance, หลักฐานที่แนบ และ owner acceptance ที่ยังรอ รายละเอียด PR/CI ล่าสุดติดตามใน PAR-238

[FT-18C browser proof source](product/ft-18c-browser-proof-source.md) บันทึก source/focused readiness ช่วง 4 และผลจริงช่วง 5 ที่ผ่านครบสี่กลุ่มพร้อม cleanup และ attachment ที่ตรวจดาวน์โหลดกลับแล้ว พร้อม test-harness fixes, cleanup และข้อจำกัด

[FT-18C PostgreSQL validation](product/ft-18c-postgres-validation.md) บันทึกช่วง 3 ผ่าน 126 test/subtest entries จาก 25 top-level tests พร้อม data preservation, review และ attachment ที่ดาวน์โหลดกลับตรวจแล้ว แยกจาก Frontend และผลรวมช่วง 4–5

[FT-18C runtime baseline](product/ft-18c-runtime-baseline.md) บันทึก guarded fixture recovery และ Dev/Preview SQL baseline ณ จบช่วง 2 พร้อมหลักฐานแนบ PAR-238 โดยแยกจาก feature acceptance

[Coverage matrix FT-18C](product/ft-18c-coverage-matrix.md) เทียบ 14 Test cases และ 6 acceptance criteria กับ source assertions และหลักฐาน A/B พร้อมผลทางเทคนิคครบตามชั้นที่รันจริงในช่วง 3–5

[แผนตรวจรับ FT-18C จาก main](product/ft-18c-validation-plan.md) ช่วง 1–5 เสร็จแล้ว และช่วง 6 ส่งตรวจพร้อม PR #66 เป็น In Review ผล CI ล่าสุดติดตามใน PAR-238 ส่วน owner acceptance และ merge ยังรอ

[FT-18B validation](product/ft-18b-validation.md) บันทึก Accounts lifecycle UI, archived Dashboard, draft/recovery/admission และ B-owned proof driver โดยแยก focused checks จาก actual HTTPS/browser และ owner acceptance ที่ยังรอ

[FT-18A validation](product/ft-18a-validation.md) บันทึก Account lifecycle Backend/API, management reads, deterministic PostgreSQL races/rollback/cutoff, runtime grants, generated contracts และ actual HTTPS พร้อมหลักฐานที่ PAR-236 โดยแยกจาก FT-18B UI/FT-18C ผลรวมที่ยังรอ

[FT-17 Full-stack validation](product/ft-17-validation.md) รวม exact ledger oracle, deterministic PostgreSQL proofs, C-owned HTTPS/browser fixture และ strict 54-case compiler โดยแยก local proof, external evidence delivery และ human acceptance

[FT-17B validation](product/ft-17b-validation.md) บันทึก Reconciliation UI, retained recovery, reason-only Adjustment, shared read admission และ actual HTTPS proof โดยแยก controlled cases, pending evidence attachment และ owner acceptance

[FT-17A validation](product/ft-17a-validation.md) บันทึก Backend Reconciliation/Adjustment, concurrency/rollback/contracts และ actual HTTPS proof โดยแยกหลักฐานอัตโนมัติ การแนบ issue และ owner acceptance

[FT-16 validation](product/ft-16-validation.md) บันทึก Transfer create/conversion, full local checks, actual HTTPS oracle และหลักฐานของ PAR-131 โดยแยกผลผ่านจริงจาก CI ที่ยังไม่ได้รันและ owner acceptance ที่ยังรอ.

[Auth และ Platform response validation](architecture/auth-platform-response-validation.md) ระบุ inventory ครบ Platform/Auth/Ledger, compatibility และการตรวจ PAR-225 โดยแยก owner acceptance ผลรวม.

[Transaction response validation](architecture/transaction-response-validation.md) ระบุ inventory, nested DTO schemas และ baseline equivalence ของ PAR-223 สำหรับ create, list, filter, preferences และ Delete.

[Account schema validation](product/account-schema-validation.md) ระบุ inventory และ compatibility ของ PAR-224 ที่ย้าย Account/Onboarding/conflict shape ไป generated Go DTO schema พร้อมผลตรวจและลิงก์หลักฐานใน Linear

[Transaction Detail validation](architecture/transaction-detail-validation.md) บันทึก production generated validator adoption, inventory, independent baseline และผลตรวจ PAR-222 โดยแยก controlled transport tests จาก live HTTPS proof

หลักฐานการรันทุกประเภทของ REF-01 ถึง REF-05 ได้แก่ JSON, LOG, PNG และ TXT อยู่ใน ZIP attachments ของ Linear issues ที่รายงาน validation เชื่อมไว้ หลักฐานจากการรันใหม่จัดเก็บตาม [กติกาหลักฐานการรัน](../AGENTS.md#การจัดเก็บหลักฐานการรัน)

[REF-05 validation](product/ref-05-validation.md) บันทึก deleted-ID acknowledgment, stale snapshot admission และหลักฐานรายข้อของ PAR-214 โดยแยก owner acceptance

[REF-04 validation](product/ref-04-validation.md) บันทึก common Income/Expense form orchestration, characterization และหลักฐานตรวจรับ PAR-213 โดยแยก owner review

[REF-03 validation](product/ref-03-validation.md) บันทึก Delete/Undo phases, recovery/expiry/session tests และ Browser/API evidence ของ PAR-212 พร้อมสถานะ owner acceptance

[REF-01 validation](product/ref-01-validation.md) บันทึก phase union ของ Income/Expense intent, characterization, browser/API evidence และเกณฑ์ตรวจรับ PAR-210 พร้อมสถานะ owner review

[REF-02 validation](product/ref-02-validation.md) บันทึก Edit recovery state, behavior equivalence และ browser evidence ของ PAR-211 โดยแยก automated checks จาก owner acceptance

[FIX-07 validation](product/fix-07-validation.md) บันทึก Ledger/Idempotency/worker safe diagnostics, PostgreSQL/TCP/worker fault และ retry evidence พร้อมเกณฑ์ตรวจรับทุกข้อของ PAR-209; owner acceptance ยังรอการยืนยัน

[FIX-06 validation](product/fix-06-validation.md) บันทึก Platform/Auth safe diagnostics, HTTP/PostgreSQL fault tests และ checklist เจ้าของของ PAR-208; owner acceptance ยังรอการยืนยัน

[FIX-04 validation](product/fix-04-validation.md) บันทึกการแก้เครื่องหมาย Adjustment ใน recent/full list, regression และหลักฐาน render จริงของ PAR-206 พร้อมสถานะ owner acceptance

[FIX-05 validation](product/fix-05-validation.md) บันทึก lifecycle SQL refactor, PostgreSQL/HTTP tests, detail-query mutation proof และผลตรวจรับของ PAR-207 โดยแยก owner acceptance

[FT-14 validation](product/ft-14-validation.md) บันทึก Delete/Undo, cleanup worker, PostgreSQL และ browser checks พร้อม checklist เจ้าของ; implementation และผลอัตโนมัติแยกจากการตรวจรับ

[Backend refactor validation](product/backend-refactor-validation.md) รวมผลตรวจ BE-R01–R04, PostgreSQL/contracts/UI และ checklist เจ้าของของ PAR-200/PAR-195; ผลอัตโนมัติไม่แทน owner acceptance

[FT-13 validation](product/ft-13-validation.md) รวม Backend/UI, full-stack matrix, guarded SQL fixtures และ checklist เจ้าของของ PAR-194; ผลอัตโนมัติแยกจาก owner acceptance

[FT-13B validation](product/ft-13b-validation.md) บันทึกหน้าแก้ Income/Expense, draft/conflict/network recovery และผล Frontend/browser checks; การตรวจรับรวมยังอยู่ FT-13C

[FT-13A validation](product/ft-13a-validation.md) บันทึก TDG, API/contracts, locking/conflict, PostgreSQL และผล checks ของการแก้ Income/Expense; UI และการตรวจรับรวมยังอยู่ FT-13B/FT-13C

Transaction list UI/URL state, TDG และผลตรวจของ PAR-190 อยู่ใน [FT-12B validation](product/ft-12b-validation.md); การตรวจรับรวมยังอยู่ FT-12C

ผลตรวจ Full-stack และ checklist เจ้าของของ PAR-191 อยู่ใน [FT-12 validation](product/ft-12-validation.md)

เอกสารของโปรเจกต์แบ่งเป็น 4 หมวดหลัก เพื่อให้ค้นหาและดูแลได้ง่าย

| หมวด | เนื้อหา |
|---|---|
| [Product](product/prd-thai.md) | PRD, requirements, [UI Style Guide](product/ui-style-guide.md), [คำศัพท์กลางของโดเมน](product/domain-glossary.md), [product workflows](product/workflows/README.md), [แผนพัฒนา MVP](product/development-plan.md), [ผล validation FT-09](product/ft-09-validation.md), [ผล validation Income / FT-10](product/ft-10-validation.md), [ผล validation Expense Backend / FT-11A](product/ft-11a-validation.md), [ผล validation Expense UI / FT-11B](product/ft-11b-validation.md) และ [ผลตรวจรับรวม Expense / FT-11C](product/ft-11-validation.md) |
| [Decision Log](decisions/README.md) | เหตุผลและ trade-off ของการตัดสินใจสำคัญข้ามหมวด |
| [Architecture](architecture/README.md) | [Backend architecture](architecture/backend-architecture.md), [Backend internal conventions](architecture/backend-internal-conventions.md), [Frontend architecture](architecture/frontend-architecture.md), concurrency และ operations |
| [Database](database/README.md) | [Database Design: MVP v1](database/database-design.md), schema constraints และ [ERD](database/erd/README.md) |

เอกสารที่อยู่ข้าง implementation แบ่งหน้าที่ดังนี้:

| เอกสาร | หน้าที่ |
|---|---|
| [Backend README](../apps/backend/README.md) | โครงสร้างโค้ด, dependencies และ API/configuration |
| [Frontend README](../apps/frontend/README.md) | สถานะ Frontend, คำสั่งรันและตรวจ Next.js |
| [Local Development](../infra/README.md) | Prerequisites, คำสั่ง Full Stack Dev/Preview/checks, HTTPS, lifecycle และผล validation |
| [AGENTS.md ที่ root](../AGENTS.md) | กติกาสำหรับ coding agents ทั้ง repository |
| [DESIGN.md ที่ root](../DESIGN.md) | คู่มือ UX/UI สำหรับนักพัฒนาและ coding agents รวมค่าดีไซน์หลัก ตัวอย่าง components และลิงก์ไป UI Style Guide |

[UI Foundation validation](product/ui-foundation-validation.md) บันทึก implementation และผลตรวจของ UI-01–UI-03 รวม Small controls, Dialog บัญชี/รหัสผ่าน, ownership ของบัญชี, รายการธุรกรรมล่าสุด UI-06, Auth/Onboarding UI-07 และการตรวจรวม UI-09 โดยแยกจากขอบเขต Dashboard เต็ม/กราฟและ Transaction list เต็มที่ยังไม่พัฒนา

[Frontend Refactor validation](product/frontend-refactor-validation.md) บันทึก baseline, ผล checks และข้อจำกัดของ PAR-182 โดยแยกการส่งมอบโค้ดออกจาก owner acceptance

[Transaction list Backend/API validation](product/ft-12a-validation.md) บันทึก TDG, query/ownership/snapshot tests, migration 7 และ query-plan evidence ของ FT-12A; UI/URL state และตรวจรับรวมยังอยู่ FT-12B/FT-12C

## ลำดับการอ่านที่แนะนำ

1. เริ่มจาก [PRD ภาษาไทย](product/prd-thai.md)
2. อ่าน [คำศัพท์กลางของโดเมน](product/domain-glossary.md) เพื่อใช้ชื่อและความหมายให้ตรงกัน
3. อ่าน [Backend Architecture](architecture/backend-architecture.md) เพื่อดู Strategic Domain Model, Context Map และขอบเขต module
4. อ่าน [Frontend Architecture](architecture/frontend-architecture.md) เพื่อดู rendering, feature boundaries, data flow และ client-state policy
   ใช้ [DESIGN.md](../DESIGN.md) และ [UI Style Guide](product/ui-style-guide.md) สำหรับแนวทาง presentation ที่ยืนยันแล้ว
5. เปิด [Decision Log](decisions/README.md) เพื่อเข้าใจเหตุผลและ trade-off ของแนวทางสำคัญ
6. ดู [Product Workflows](product/workflows/README.md) เพื่อเข้าใจ user flow
7. อ่าน [Database Design: MVP v1](database/database-design.md) และ [ERD](database/erd/README.md) สำหรับการแปลง Aggregate เป็น persistence model
8. ใช้ [แผนพัฒนา MVP](product/development-plan.md) สำหรับลำดับ milestone, งานย่อย, dependencies และเกณฑ์ตรวจรับถึง 30 กันยายน 2026

PAR-221 เพิ่ม [Schema generation pilot](architecture/schema-generation-pilot.md) และ [DEC-0010 accepted](decisions/0010-generated-schema-compatibility-pilot.md) สำหรับ build-only endpoint overlays และ compatibility ก่อนย้าย production callers ดูผลตรวจรอบปัจจุบันและสถานะหลักฐานในเอกสาร pilot
