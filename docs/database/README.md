# Database

หมวดนี้ใช้รวบรวมเอกสารเกี่ยวกับ data model, schema, constraints และ migrations ของ Finance Tracker

ข้อมูลปัจจุบันยังรวมอยู่ใน [PRD ภาษาไทย](../product/prd-thai.md):

- Section 9: Business rules และสูตรคำนวณ
- Sections 8.1 และ 11: Public Sign Up, `users`, `sessions`, auth rate-limit state, identifier uniqueness และ database constraints
- Section 12.5: Database migrations

MVP ไม่มี password-reset token table ส่วน finance entities ทุกตัวต้องบังคับ ownership ด้วย `user_id` และ foreign keys ต้องไม่ข้ามผู้ใช้

ERD ให้เก็บไว้ในโฟลเดอร์ [`erd`](erd/README.md) เมื่อเริ่มออกแบบ schema จริง ส่วน migrations ใน source code จะเป็น source of truth หลังเริ่มพัฒนาระบบ
