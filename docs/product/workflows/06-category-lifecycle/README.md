# 06 — Category Lifecycle

## วัตถุประสงค์

กำหนด lifecycle ของ income/expense category โดยรักษาประวัติรายการเดิม ป้องกันชื่อซ้ำ และคุ้มครองหมวดระบบ `อื่น ๆ`

**Requirements:** CAT-01–12, CON-01–05, VAL-01, VAL-04, VAL-09–11

## Styled HTML

- [Lifecycle State Machine](diagram.html)
- [Category Decision Flow](category-decision-flow.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Category ผูกกับ type เดียวคือ `income` หรือ `expense`
- Category มีชั้นเดียว ไม่มี parent/child ใน MVP

## Lifecycle State

```mermaid
stateDiagram-v2
    [*] --> ActiveUnused: Create category
    state "Active: ยังไม่เคยใช้" as ActiveUnused
    state "Active: มี transaction แล้ว" as ActiveUsed
    state "Archived" as Archived
    state "Deleted ถาวร" as Deleted
    state "System Other ใช้งานเสมอ" as SystemOther

    [*] --> SystemOther: Default category
    SystemOther --> SystemOther: Edit color/icon เท่านั้น
    ActiveUnused --> ActiveUnused: Edit name/color/icon
    ActiveUnused --> ActiveUsed: ถูกอ้างโดย transaction แรก
    ActiveUnused --> Archived: Archive
    ActiveUnused --> Deleted: Delete เมื่อไม่เคยใช้
    ActiveUsed --> ActiveUsed: Edit name/color/icon
    ActiveUsed --> Archived: Archive
    Archived --> ActiveUnused: Unarchive หมวดที่ไม่เคยใช้
    Archived --> ActiveUsed: Unarchive หมวดที่มีประวัติ
    Deleted --> [*]
```

## Decision Flow

```mermaid
flowchart TD
    Action{User เลือก action}
    Action -- Create --> Validate[Normalize NFC, trim, ตรวจชื่อ สี และ icon]
    Action -- Edit --> IsOtherEdit{เป็นหมวดระบบ อื่น ๆ หรือไม่}
    IsOtherEdit -- ใช่และแก้ชื่อ --> ProtectedName[422 ห้ามเปลี่ยนชื่อ]
    IsOtherEdit -- ใช่และแก้เฉพาะสี/icon --> ValidateVisual[ตรวจสีและ icon]
    IsOtherEdit -- ไม่ใช่ --> Validate
    ValidateVisual --> VersionOK
    Validate --> NameUnique{ชื่อ unique ใน user + type หรือไม่}
    NameUnique -- ไม่ใช่ --> FieldError[422 พร้อม fieldErrors]
    NameUnique -- ใช่ --> VersionOK{version ตรงหรือไม่}
    VersionOK -- ไม่ใช่ --> Conflict[409 RESOURCE_CONFLICT]
    VersionOK -- ใช่ --> Save[บันทึกและเพิ่ม version]
    Action -- Archive/Delete --> IsOther{เป็นหมวด อื่น ๆ หรือไม่}
    IsOther -- ใช่ --> Protected[ห้าม Archive และ Delete]
    IsOther -- ไม่ใช่ --> HasTxn{เคยถูกใช้หรือไม่}
    HasTxn -- มี --> ArchiveOnly[อนุญาตเฉพาะ Archive]
    HasTxn -- ไม่มี --> Choose[เลือก Archive หรือ Delete]
    Action -- Unarchive --> ActiveConflict{ชื่อชน active category ใน type เดียวกันหรือไม่}
    ActiveConflict -- ใช่ --> Rename[ให้เปลี่ยนชื่อก่อน]
    ActiveConflict -- ไม่ใช่ --> Reactivate[กลับเป็น Active]
```

## กฎและ Error Paths

- Income category ใช้กับ Expense ไม่ได้ และกลับกัน
- หมวดระบบ `อื่น ๆ` ของทั้งสอง type เปลี่ยนชื่อไม่ได้ แต่แก้ color และ icon ได้
- Active name unique แบบ case-insensitive ภายใน `user_id + transaction type`
- Archived category ไม่อยู่ในฟอร์มใหม่ แต่ยังแสดงชื่อ สี และ icon ในประวัติ/รายงาน
- รายการเก่าคง archived category เดิมได้ แต่เปลี่ยน reference ไปหา archived category ไม่ได้
- Color ต้องอยู่ในรูปแบบที่รองรับ และ icon มาจาก allowlist
- Version conflict ต้องไม่เขียนทับข้อมูลล่าสุด

## Postconditions

- Archive/Unarchive ไม่เปลี่ยน transaction หรือ report history
- Delete เกิดเฉพาะ category ที่ไม่มี transaction reference
- หมวด `อื่น ๆ` ของทั้งสอง type ยังคง active เสมอ

## Acceptance Checklist

- [ ] ชื่อ active ซ้ำแบบต่างตัวพิมพ์ถูกปฏิเสธ
- [ ] Category ที่ถูกใช้แล้ว Delete ไม่ได้
- [ ] หมวด `อื่น ๆ` Archive/Delete ไม่ได้
- [ ] การแก้ชื่อหมวด `อื่น ๆ` ถูกปฏิเสธ แต่การแก้สีหรือ icon ที่ valid สำเร็จได้
- [ ] Archived category ยังแสดงย้อนหลังแต่เลือกในรายการใหม่ไม่ได้
