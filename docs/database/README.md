# Database

หมวดนี้รวบรวม data model, schema, constraints และ ERD ของ Finance Tracker ปัจจุบันมี embedded migrations versions 1–3 สำหรับ Auth persistence, version 4 สำหรับ `accounts`/`categories`, version 5 สำหรับ `transactions` และ version 6 สำหรับ `idempotency_records` พร้อม migration/Auth/Ledger/Platform idempotency schema readiness

FT-10A เพิ่ม Income Domain foundation และบังคับ Transaction ownership/shape/amount/version/note/Undo metadata กับ scoped idempotency key/hash/replay metadata/retention แล้ว FT-10B เพิ่ม create Income use case/PostgreSQL adapters พร้อม atomic claim/replay/account-category locking/rollback และ one-time usage markers แล้ว แต่ยังไม่มี Transaction API/UI หรือ `budgets`/`budget_items` ส่วน Onboarding และเพิ่ม/แก้บัญชีมี API/UI แล้ว; archive/unarchive/delete บัญชียังไม่ implement รายละเอียด runtime grants อยู่ใน [Backend README](../../apps/backend/README.md) และผล validation ของแต่ละรอบอยู่ใน [Local Development](../../infra/README.md) ส่วนหลักฐาน full-stack ของบัญชีอยู่ใน [FT-09 validation](../product/ft-09-validation.md)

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
