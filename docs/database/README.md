# Database

หมวดนี้รวบรวม data model, schema, constraints และ ERD ของ Finance Tracker ปัจจุบันมี embedded migrations versions 1–3 สำหรับ Auth persistence (`users`, `sessions`, `security_events`, `auth_rate_limit_attempts`) และ version 4 สำหรับ Ledger foundation (`accounts`, `categories`) พร้อม migration/Auth/Ledger schema readiness Migration `00003` ซ่อม `security_events_type_check` ของฐาน version 2 เดิมโดยรักษาข้อมูลเดิม ส่วน `00004_create_ledger_foundation.sql` บังคับ ownership, normalized-name uniqueness และ lifecycle/version fields แล้ว โดย migrator ให้ runtime role `SELECT, INSERT, UPDATE` กับ `accounts` และ `SELECT, INSERT` กับ `categories`; ไม่มี `DELETE` หรือ DDL Ledger มี Onboarding HTTP API, application service และ PostgreSQL repository สำหรับ default categories, บัญชีแรก, เพิ่ม/แก้บัญชีพร้อม version conflict และ active-account query แล้ว แต่ยังไม่มี archive/unarchive/delete API, `budgets` หรือ `transactions` ดูหลักฐานการตรวจและขอบเขตที่ยังรอตรวจรับใน [FT-09 validation](../product/ft-09-validation.md)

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
