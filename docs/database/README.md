# Database

หมวดนี้รวบรวม data model, schema, constraints และ ERD ของ Finance Tracker โดยยังไม่มี business tables หรือ migrations ปัจจุบัน [Backend Foundation](../../infra/README.md) เชื่อม PostgreSQL และตรวจ readiness ได้แล้ว แต่ยังไม่ implement persistence ของโดเมน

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

ขณะนี้ Database Design และ ERD เป็น design baseline เมื่อเริ่มพัฒนาระบบ migrations ใน source code จะเป็น source of truth ของ physical schema และต้องอัปเดตเอกสารประกอบให้ตรงกัน
