# 12 — Budget

## วัตถุประสงค์

ตั้งและติดตามงบรายเดือนตาม Expense category รวมการคัดลอกเดือนก่อน การแก้งบย้อนหลัง และการคำนวณสถานะจาก source-of-truth expenses

**Requirements:** BUD-01–12, CAT-05, CAT-12, CON-01–05, VAL-01–02, VAL-10

## Styled HTML

- [Monthly Budget Workflow](diagram.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Budget unique ต่อ `user_id + month`; Budget item unique ต่อ `budget_id + category_id`
- ใช้เฉพาะ active Expense category สำหรับ budget item ใหม่

## Workflow

```mermaid
flowchart TD
    Open[เลือกเดือน Asia/Bangkok] --> Exists{มี Budget เดือนนี้หรือยัง}
    Exists -- ไม่มี --> Create{วิธีสร้าง Budget}
    Create -- Copy --> Skip[โหลด limits เดือนก่อน ข้าม archived และแจ้งจำนวน ไม่คัดลอก used]
    Create -- กำหนดเอง --> Fields[กรอกวงเงินของ active Expense categories]
    Skip --> Fields
    Exists -- มี --> Show[แสดง limit used remaining percent และ updated_at ของงบย้อนหลัง]
    Show --> Edit[แก้วงเงินพร้อม version ล่าสุดที่อ่าน]
    Fields --> History
    Edit --> History{เป็นการบันทึกเดือนย้อนหลังหรือไม่}
    History -- ใช่ --> Warn[เตือนและให้ User ยืนยันก่อนส่ง]
    History -- ไม่ใช่ --> Submit
    Warn --> Submit[ส่ง request และตรวจ fields ฝั่ง API]
    Submit --> Operation{Create หรือ Update}
    Operation -- Create --> New[สร้าง aggregate ด้วย version 1 และ COMMIT]
    Operation -- Update --> Version{Lock Budget แล้ว version ตรงหรือไม่}
    Version -- ไม่ตรง --> Conflict[409 พร้อม currentVersion และ latest คงค่าฟอร์ม]
    Version -- ตรง --> Save[บันทึกแบบตรวจ version เพิ่ม 1 และ COMMIT]
    New --> Calculate
    Save --> Calculate[Aggregate non-deleted Expenses ของเดือนและหมวด]
    Calculate --> Status[ต่ำกว่า 80 Normal; 80 ถึง 100 Warning; เกิน 100 Over budget]
    Status --> Show
```

## กฎและ Error Paths

- Budget รวมเป็นผลรวมวงเงินทุก category; หมวดไม่มี Budget แสดงว่า `ไม่ได้ตั้งงบ`
- Used amount นับเฉพาะ non-deleted Expense ของ category/month เดียวกัน
- Income, Transfer, opening balance และ Adjustment ไม่กระทบ Budget
- งบไม่ทบเดือนถัดไป และการ Copy ไม่คัดลอกยอดใช้จริง
- Copy ข้าม archived category และแจ้งจำนวนที่ข้าม
- Expense เพิ่ม/แก้/ลบต้องคำนวณ status ใหม่ทันทีหลัง commit
- Version conflict คืนข้อมูลล่าสุดและไม่ล้างค่าที่ User กรอก
- Create ไม่ต้องส่ง resource version; Update ตรวจ version พร้อมเขียนภายใน transaction เดียว
- API validation failure ตอบ 422 พร้อม fieldErrors; write failure rollback ทั้ง aggregate/items และไม่ refresh เป็น success
- เมื่อ Copy ยังไม่ได้ถูกเลือก การกำหนดวงเงินเองข้ามขั้นโหลดเดือนก่อน; ทั้งสองวิธีสร้างเฉพาะ budget items ที่ผ่าน active-category rules

## Postconditions และผลกระทบข้อมูล

- Create เริ่ม aggregate version ที่ 1; Update เพิ่ม version ทีละ 1 และบันทึกเวลาแก้ล่าสุด
- การแก้งบย้อนหลังเปลี่ยนเฉพาะ limit/status ของเดือนนั้น ไม่แก้ transaction
- Over-budget เป็นสถานะในแอป ไม่บล็อกการบันทึกและไม่มี email/push ใน MVP

## Acceptance Checklist

- [ ] Status เปลี่ยนที่ 80%, 100% และมากกว่า 100% ตามกฎ
- [ ] Copy ไม่คัดลอก used amount และข้าม archived categories
- [ ] Expense ย้ายหมวด/เดือนถอด usage เดิมและเพิ่ม usage ใหม่
- [ ] Income, Transfer และ Adjustment ไม่กระทบ Budget
- [ ] Create และ Copy ไปเดือนใหม่ได้ version 1 โดยไม่ต้องส่ง version ของ resource ที่ยังไม่มี
- [ ] Update version ตรงเพิ่ม 1; version ไม่ตรงได้ 409 และไม่เปลี่ยน Budget Items
- [ ] การบันทึกเดือนย้อนหลังผ่านคำเตือนและการยืนยันทั้งกรณี Create และ Update
