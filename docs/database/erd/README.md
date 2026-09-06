# Entity Relationship Diagrams

ERD ในโฟลเดอร์นี้แสดงความสัมพันธ์ระดับ Aggregate persistence เพื่อช่วยตรวจ ownership และ cardinality โดยไม่แทน PostgreSQL migrations

| Diagram | ขอบเขต |
|---|---|
| [Aggregate Persistence ERD](aggregate-persistence-erd.html) | User/Session, Ledger Aggregates พร้อมบทบาท Source/Destination, Monthly Budget/Budget Items และ Idempotency support state |

อ่าน column types, constraints, referential actions, indexes และ consistency rules ฉบับเต็มที่ [Database Design: MVP v1](../database-design.md)

ข้อควรอ่านภาพ:

- ภาพมี 8 entities และ 10 เส้นความสัมพันธ์ โดยตัวเลขที่ปลายเส้นบอกจำนวน entity ฝั่งนั้นต่อหนึ่ง entity อีกฝั่ง
- `Transaction` เป็น row เดียวสำหรับ Income, Expense, Transfer หรือ Adjustment
- เส้น `Source` และ `Destination` แทน `source_account_id` และ `destination_account_id` แยกกัน แต่ละเส้นมี `0..1` ฝั่ง FinancialAccount และ `0..N` ฝั่ง Transaction; ไม่ได้หมายความว่าปล่อยบัญชีว่างทั้งสองฝั่งได้
- Income ใช้ Destination เท่านั้น, Expense ใช้ Source เท่านั้น, Transfer ใช้ทั้งสองบัญชีที่ต่างกัน และ Adjustment ใช้ Destination เมื่อบวกหรือ Source เมื่อลบ โดยอีกฝั่งเป็น `NULL`; ดู shape constraints ฉบับเต็มใน Database Design
- ความสัมพันธ์ Category–Transaction เป็น `0..1` เพราะ Income/Expense ต้องมีหนึ่งหมวดที่ตรงประเภท ส่วน Transfer/Adjustment ไม่มีหมวด
- ป้าย `LIMIT FOR · expense only` ระบุว่า Budget Item ใช้ได้เฉพาะ Expense Category ตาม business rule ใน Database Design
- เครื่องหมาย `?` หลัง type หมายถึง nullable เช่น `deleted_at: timestamptz?` ส่วน `occurred_at: timestamptz` ต้องมีค่า; `#` ระบุ primary key หรือส่วนของ composite primary key และ `→` ระบุ foreign key
- `BudgetItem` เป็น child ของ `MonthlyBudget` และไม่มี lifecycle แยก
- ทุก finance table มี `user_id` โดยตรง แม้เส้น ownership บางเส้นถูกย่อในภาพเพื่อลดความรก
- Reporting ไม่มี write entity/table ใน MVP จึงไม่ปรากฏใน ERD
- `security_events` ไม่อยู่ใน Aggregate ERD เพราะเป็น append-only authentication support state; รายละเอียดอยู่ใน Database Design
- `auth_rate_limits` ยังไม่ปรากฏ เพราะ physical shape ขึ้นกับ rate-limit adapter ที่เลือกภายหลัง
