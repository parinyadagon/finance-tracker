# 04 — Onboarding

## วัตถุประสงค์

นำผู้ใช้หลัง Sign Up หรือ Login โดยยังไม่มีบัญชีการเงินไปสู่ Dashboard โดยมี default categories และบัญชีการเงินแรกที่พร้อมคำนวณ balance

**Requirements:** ONB-01–05, ACC-01–05, CAT-01, CAT-07, VAL-01–03, VAL-10–11

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- User มี authenticated session แต่ยังไม่มีบัญชีการเงิน
- ระบบรองรับ THB และ timezone Asia/Bangkok เท่านั้น

## Workflow

```mermaid
flowchart TD
    Auth[Sign Up สำเร็จ หรือ Login แล้วยังไม่มีบัญชีการเงิน] --> EnsureCategories[Go API เตรียม default income และ expense categories แยกตาม user_id]
    EnsureCategories --> AccountForm[แสดงฟอร์มสร้างบัญชีแรก]
    AccountForm --> EnterData[กรอกชื่อ ประเภท ยอดตั้งต้น และวันที่เริ่มติดตาม]
    EnterData --> Validate{Frontend และ API validation ผ่านหรือไม่}
    Validate -- ไม่ผ่าน --> FieldErrors[แสดง fieldErrors และคงค่าฟอร์ม]
    FieldErrors --> EnterData
    Validate -- ผ่าน --> CreateAccount[สร้าง active account]
    CreateAccount --> OptionalChoice{ต้องการตั้งค่าเพิ่มเติมหรือไม่}
    OptionalChoice -- แก้หมวด --> CategorySetup[ปรับชื่อ สี หรือ icon ของหมวด]
    OptionalChoice -- ตั้งงบ --> BudgetSetup[ตั้งงบเดือนปัจจุบัน]
    OptionalChoice -- ข้าม --> Complete
    CategorySetup --> OptionalChoice
    BudgetSetup --> Complete[จบ Onboarding]
    Complete --> Dashboard[เปิด Dashboard เดือนปัจจุบัน]
```

## กฎและ Error Paths

- บังคับสร้างบัญชีแรกก่อนเข้า Dashboard ปกติ
- ชื่อบัญชีหลัง trim ยาว 1–80 ตัวอักษรและ unique แบบ case-insensitive
- Opening balance ใช้คำนวณ balance แต่ไม่นับเป็น income
- Default categories ต้องมีหมวด `อื่น ๆ` สำหรับ income และ expense
- หากสร้างบัญชีล้มเหลว ต้องยังอยู่ Onboarding และไม่มี account บางส่วน
- Budget และ category customization เป็น optional และย้อนกลับมาทำภายหลังใน Settings ได้

## Postconditions และผลกระทบข้อมูล

- มี default categories พร้อมใช้งาน
- มี active account อย่างน้อยหนึ่งบัญชีพร้อม opening balance และ tracking start date
- User ถูกนำไป Dashboard; ไม่มี transaction ถูกสร้างจาก opening balance

## Acceptance Checklist

- [ ] User ที่ไม่มีบัญชีเข้า Dashboard ปกติไม่ได้
- [ ] Default categories ถูกเตรียมแบบไม่สร้างซ้ำ
- [ ] Account validation failure ไม่สร้างข้อมูลบางส่วน
- [ ] ข้าม Budget/Category setup แล้วจบ Onboarding ได้
