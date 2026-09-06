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

## Decision Flows

Create ไม่รับ version ของ resource ที่ยังไม่มี และเริ่มที่ `version = 1` ส่วน Edit, Archive, Unarchive และ Delete ต้องส่ง version ล่าสุดที่ client อ่าน โดย API ล็อก Category แล้วอ่าน state และตรวจ version ภายใน transaction เดียวก่อนใช้กฎด้านล่าง Version ไม่ตรงให้ ROLLBACK และตอบ `409 RESOURCE_CONFLICT` พร้อม `currentVersion` และข้อมูลล่าสุด โดยคงค่าฟอร์ม

### Create

```mermaid
flowchart TD
    Create[กรอก type ชื่อ สี และ icon] --> Validate[Normalize NFC และ trim แล้วตรวจ fields]
    Validate --> Valid{Fields และ active-name uniqueness ผ่านหรือไม่}
    Valid -- ไม่ผ่าน --> Error[422 VALIDATION_ERROR ไม่สร้าง category]
    Valid -- ผ่าน --> Save[สร้าง Category ด้วย version 1 และ COMMIT]
```

### Edit

```mermaid
flowchart TD
    Edit[Edit ผ่าน lock และ version gate แล้ว] --> Other{เป็นหมวดระบบ อื่น ๆ และแก้ชื่อหรือไม่}
    Other -- ใช่ --> Protected[422 ห้ามแก้ชื่อและ ROLLBACK]
    Other -- ไม่ใช่ --> Validate[ตรวจสี icon และชื่อที่อนุญาตให้แก้]
    Validate --> Valid{Fields และ active-name uniqueness ผ่านหรือไม่}
    Valid -- ไม่ผ่าน --> Error[422 VALIDATION_ERROR และ ROLLBACK]
    Valid -- ผ่าน --> Save[บันทึกแบบตรวจ version เพิ่ม 1 และ COMMIT]
```

### Archive และ Delete

```mermaid
flowchart TD
    Action[Archive หรือ Delete ผ่าน lock และ version gate แล้ว] --> Other{เป็นหมวดระบบ อื่น ๆ หรือไม่}
    Other -- ใช่ --> Protected[ปฏิเสธทั้ง Archive และ Delete แล้ว ROLLBACK]
    Other -- ไม่ใช่ --> Delete{คำสั่งเป็น Delete หรือไม่}
    Delete -- ไม่ใช่ --> Archive[Archive เพิ่ม version 1 และ COMMIT แม้เคยใช้]
    Delete -- ใช่ --> Used{เคยใช้หรือมี reference คงอยู่หรือไม่}
    Used -- มี --> Block[ปฏิเสธ Delete และ ROLLBACK]
    Used -- ไม่มี --> Purge[Delete แบบตรวจ version แล้ว COMMIT]
```

### Unarchive

```mermaid
flowchart TD
    Unarchive[Unarchive ผ่าน lock และ version gate แล้ว] --> Name{ชื่อชน active category ใน type เดิมหรือไม่}
    Name -- ชน --> Rename[ROLLBACK และให้เปลี่ยนชื่อก่อน]
    Name -- ไม่ชน --> Save[กลับ Active เพิ่ม version 1 และ COMMIT]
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
- Delete เกิดเฉพาะ category ที่ไม่เคยใช้และไม่มี reference คงอยู่ รวมถึง Budget Item ตาม [Database Design](../../../database/database-design.md#lifecycle-และ-delete-policy)
- หมวด `อื่น ๆ` ของทั้งสอง type ยังคง active เสมอ

## Acceptance Checklist

- [ ] ชื่อ active ซ้ำแบบต่างตัวพิมพ์ถูกปฏิเสธ
- [ ] Category ที่ถูกใช้แล้ว Delete ไม่ได้
- [ ] หมวด `อื่น ๆ` Archive/Delete ไม่ได้
- [ ] การแก้ชื่อหมวด `อื่น ๆ` ถูกปฏิเสธ แต่การแก้สีหรือ icon ที่ valid สำเร็จได้
- [ ] Archived category ยังแสดงย้อนหลังแต่เลือกในรายการใหม่ไม่ได้
- [ ] หมวดทั่วไปที่เคยใช้ Archive สำเร็จได้ แต่ Delete ถูกปฏิเสธ
- [ ] Create ไม่ต้องส่ง version และได้ version 1
- [ ] Edit/Archive/Unarchive/Delete ด้วย stale version ได้ 409 พร้อมข้อมูลล่าสุดและไม่เขียนข้อมูล
