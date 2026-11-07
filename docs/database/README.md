# Database

FT-19A เพิ่ม Category lifecycle และ management reads จาก schema เดิม พร้อม narrow runtime grants และ retained-reference/permanent-marker guard ดู [Database Design](database-design.md) และ [FT-19A validation](../product/ft-19a-validation.md) Budget tables/API ยังไม่ implement


FT-14 implement Delete/Undo และ physical cleanup ด้วย ordered account locks แล้ว ดู [ผล validation](../product/ft-14-validation.md) และ [migration 8](../../apps/backend/migrations/00008_transaction_undo_lookup.sql); Budget/Reports queries ยังเป็น target design

หมวดนี้รวบรวม data model, schema, constraints และ ERD ของ Finance Tracker ปัจจุบันมี embedded migrations versions 1–3 สำหรับ Auth persistence, version 4 สำหรับ `accounts`/`categories`, version 5 สำหรับ `transactions`, version 6 สำหรับ `idempotency_records` และ version 7 สำหรับ Transaction list indexes และ version 8 สำหรับ Undo lookup index พร้อม migration/Auth/Ledger/Platform idempotency schema readiness

FT-10A เพิ่ม Income Domain foundation และบังคับ Transaction ownership/shape/amount/version/note/Undo metadata กับ scoped idempotency key/hash/replay metadata/retention แล้ว FT-10B เพิ่ม create Income use case/PostgreSQL adapters พร้อม atomic claim/replay/account-category locking/rollback และ one-time usage markers ต่อด้วย Income/Expense API/UI ใน FT-10C/D และ FT-11 และ Transaction list API/filter options ใน FT-12A; list UI/URL state ยังอยู่ FT-12B ส่วน `budgets`/`budget_items` ยังไม่ implement; Account lifecycle อยู่ใน FT-18A และ Category lifecycle อยู่ใน FT-19A รายละเอียด runtime grants อยู่ใน [Backend README](../../apps/backend/README.md) และผล validation ของแต่ละรอบอยู่ใน [Local Development](../../infra/README.md) กับ [FT-12A validation](../product/ft-12a-validation.md)

## เอกสารหลัก

| เอกสาร | เนื้อหา |
|---|---|
| [Database Design: MVP v1](database-design.md) | การแปลง Aggregate เป็น tables, columns, constraints, ownership, locking และ index baseline |
| [Entity Relationship Diagrams](erd/README.md) | ERD ระดับ Aggregate persistence และคำอธิบายขอบเขตของภาพ |

เอกสารเหล่านี้อ้างอิง [PRD ภาษาไทย](../product/prd-thai.md):

- Section 9: Business rules และสูตรคำนวณ
- Sections 8.1 และ 11: Public Sign Up, `users`, `sessions`, auth rate-limit state, identifier uniqueness และ database constraints
- Section 12.5: Database migrations

MVP ไม่มี password-reset token table ส่วน finance entities ทุกตัวต้องบังคับ ownership ด้วย `user_id` และ foreign keys ต้องไม่ข้ามผู้ใช้ Balance และ Actual Budget Usage ต้อง derive จาก source-of-truth rows ไม่เก็บเป็น mutable columns

[SQL migrations](../../apps/backend/migrations/) เป็น source of truth ของ physical schema ที่ implement แล้ว ส่วน Database Design และ ERD ยังคงรวม target design ของส่วนที่ยังไม่ implement จึงต้องอ่านสถานะของแต่ละส่วนแยกกัน
