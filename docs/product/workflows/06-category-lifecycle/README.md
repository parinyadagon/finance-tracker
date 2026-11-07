# 06 — Category Lifecycle

## วัตถุประสงค์

กำหนด lifecycle ของ income/expense category โดยรักษาประวัติรายการเดิม ป้องกันชื่อซ้ำ และคุ้มครองหมวดระบบ `อื่น ๆ`

**Requirements:** CAT-01–12, CON-01–05, VAL-01, VAL-04, VAL-09–11

## Styled HTML

FT-19B มีหน้า Settings Category management แล้ว UI คงค่ากรอกเมื่อ 422/conflict/unknown และแยก **อ่านข้อมูลล่าสุด**, **เลือกใช้ข้อมูลล่าสุด**, **ยืนยันส่งคำขอ** โดยไม่ replay อัตโนมัติ ไม่มี Category receipt จากการพบชื่อเดียวกันหรือไม่พบหมวดหลัง Delete การปฏิเสธ Delete ไม่ลบ row แบบ optimistic หมวด `อื่น ๆ` ทั้งสอง type แก้สี/icon ได้ และ preparation re-entry คง customization ตาม API ราย commands/ผลจริงและ owner acceptance อยู่ใน [FT-19B validation](../../ft-19b-validation.md) State machine/business rules ด้านล่างคงเดิม ส่วน Budget/Reports และผลรวม full-stack ยังอยู่ขอบเขต C

- [Lifecycle State Machine](diagram.html)
- [Category Decision Flow](category-decision-flow.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Category ผูกกับ type เดียวคือ `income` หรือ `expense`
- Category มีชั้นเดียว ไม่มี parent/child ใน MVP
- Create ต้องผ่าน default-category preparation ก่อน; หากยังไม่เตรียมตอบ 409 `ONBOARDING_REQUIRED` โดยไม่เขียน row การเตรียมแล้วสร้างหมวดก่อนบัญชีแรกทำได้ และทั้ง preparation retry/first-account completion กับ lifecycle write ไม่ re-seed หมวดทั่วไปที่ rename/delete ไปแล้ว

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
    note right of Archived
        Archive/Unarchive เมื่อ state ตรงและ version ปัจจุบันเป็น no-op
        stale ทุก mutation เป็น 409 ก่อน state/protection
    end note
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
    Valid -- ผ่าน --> Prepared{เตรียม default categories แล้วหรือไม่}
    Prepared -- ไม่ --> NotReady[409 ONBOARDING_REQUIRED ไม่สร้าง category]
    Prepared -- ใช่ --> Save[สร้าง Category ด้วย version 1 และ COMMIT]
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
    Delete -- ไม่ใช่ --> Archive[Archive เปลี่ยน state เพิ่ม version 1 และ COMMIT แม้เคยใช้]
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

## Contract ที่ implement ใน FT-19A

Backend/API และ management reads implement แล้วตาม [Backend README](../../../../apps/backend/README.md#category-lifecycle-และ-management-reads-ft-19a) และ [ผลตรวจ](../../ft-19a-validation.md) ส่วน checklist ด้าน UI และ Budget ยังรอ implementation ที่เกี่ยวข้อง

Edit metadata เพิ่ม version แม้ค่าหลัง normalize เหมือนเดิม Archive/Unarchive ด้วย version ปัจจุบันเมื่อ state ตรงแล้วเป็น no-op โดยไม่เขียน row แต่ stale ทุก operation ต้อง 409 ก่อนตรวจ state หรือ system protection Delete ซ้ำได้ 404 ชื่อระบบต้องตรง canonical เดิมแบบ exact หลัง trim/NFC ไม่ใช้ comparison-key equality เป็นสิทธิ์เปลี่ยนชื่อ

Create/Edit รับ appearance จาก supported catalog เท่านั้น ขณะที่ historical response/conflict อ่านค่าเดิมได้ หมวด active ต้อง unique ต่อ owner/type ด้วย existing trim/NFC/full case fold การใช้ครั้งแรกเปลี่ยน usage marker ได้โดยไม่เพิ่ม lifecycle version จึงต้องตรวจ marker/reference ใหม่หลัง lock เสมอ

หาก commit/response ไม่แน่ชัด ให้ GET detail/management ก่อนตัดสินใจส่ง intent ใหม่ ไม่มี automatic mutation retry หรือ category receipt ชื่อที่ตรงกันหลัง Create ไม่พิสูจน์ว่าเป็นคำสั่งเดิม และ 404 หลัง Delete ไม่ระบุว่าคำสั่งใดเป็นผู้ลบ
