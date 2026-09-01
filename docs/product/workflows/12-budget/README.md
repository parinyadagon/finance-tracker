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
    Open[เปิด Budget] --> SelectMonth[เลือกเดือน Asia/Bangkok]
    SelectMonth --> Exists{มี Budget เดือนนี้หรือยัง}
    Exists -- ไม่มี --> CreateChoice{สร้างแบบใด}
    CreateChoice -- กำหนดเอง --> EditLimits[กรอกวงเงินรายหมวด]
    CreateChoice -- คัดลอกเดือนก่อน --> LoadPrevious[โหลดวงเงินเดือนก่อน]
    LoadPrevious --> SkipArchived[ข้าม archived categories และนับจำนวนที่ข้าม]
    SkipArchived --> EditLimits
    Exists -- มี --> Show[แสดง limit, used, remaining, percent และเวลาแก้ล่าสุดเมื่อเป็นงบย้อนหลัง]
    Show --> Action{User เลือก action}
    Action -- แก้วงเงิน --> Historical{เป็นเดือนย้อนหลังหรือไม่}
    Historical -- ใช่ --> Warn[เตือนก่อนยืนยัน]
    Historical -- ไม่ใช่ --> EditLimits
    Warn --> EditLimits
    EditLimits --> Validate{จำนวนเงินและ version ถูกต้องหรือไม่}
    Validate -- ไม่ผ่าน --> Error[422 หรือ 409 และคงค่าฟอร์ม]
    Error --> EditLimits
    Validate -- ผ่าน --> Save[บันทึก Budget aggregate และเพิ่ม version]
    Save --> Calculate[Aggregate non-deleted Expenses ของเดือน/หมวด]
    Calculate --> Status{ใช้ไปกี่เปอร์เซ็นต์}
    Status -- ต่ำกว่า 80% --> Normal[Normal]
    Status -- 80% ถึง 100% --> Warning[Warning]
    Status -- มากกว่า 100% --> Over[Over budget แต่ไม่บล็อก Expense]
    Normal --> Show
    Warning --> Show
    Over --> Show
```

## กฎและ Error Paths

- Budget รวมเป็นผลรวมวงเงินทุก category; หมวดไม่มี Budget แสดงว่า `ไม่ได้ตั้งงบ`
- Used amount นับเฉพาะ non-deleted Expense ของ category/month เดียวกัน
- Income, Transfer, opening balance และ Adjustment ไม่กระทบ Budget
- งบไม่ทบเดือนถัดไป และการ Copy ไม่คัดลอกยอดใช้จริง
- Copy ข้าม archived category และแจ้งจำนวนที่ข้าม
- Expense เพิ่ม/แก้/ลบต้องคำนวณ status ใหม่ทันทีหลัง commit
- Version conflict คืนข้อมูลล่าสุดและไม่ล้างค่าที่ User กรอก

## Postconditions และผลกระทบข้อมูล

- Budget mutation เพิ่ม aggregate version และบันทึกเวลาแก้ล่าสุด
- การแก้งบย้อนหลังเปลี่ยนเฉพาะ limit/status ของเดือนนั้น ไม่แก้ transaction
- Over-budget เป็นสถานะในแอป ไม่บล็อกการบันทึกและไม่มี email/push ใน MVP

## Acceptance Checklist

- [ ] Status เปลี่ยนที่ 80%, 100% และมากกว่า 100% ตามกฎ
- [ ] Copy ไม่คัดลอก used amount และข้าม archived categories
- [ ] Expense ย้ายหมวด/เดือนถอด usage เดิมและเพิ่ม usage ใหม่
- [ ] Income, Transfer และ Adjustment ไม่กระทบ Budget
