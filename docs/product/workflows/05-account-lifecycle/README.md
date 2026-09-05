# 05 — Account Lifecycle

## วัตถุประสงค์

กำหนดสถานะและการเปลี่ยนผ่านของบัญชีการเงิน โดยรักษาประวัติ ledger, ป้องกันการแก้ยอดตั้งต้นหลังเริ่มใช้งาน และคง active account อย่างน้อยหนึ่งบัญชี

**Requirements:** ACC-01–17, CON-01–05, VAL-01, VAL-03, VAL-08, VAL-10–11

## Styled HTML

- [Lifecycle State Machine](diagram.html)
- [Account Decision Flow](account-decision-flow.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- ทุก account เป็นของ authenticated `user_id` และมี `version` เริ่มต้นที่ 1
- Account name ต้อง unique แบบ case-insensitive เฉพาะบัญชี active

## Lifecycle State

```mermaid
stateDiagram-v2
    [*] --> ActiveEmpty: Create account
    state "Active: ยังไม่มีธุรกรรม" as ActiveEmpty
    state "Active: มีธุรกรรมแล้ว" as ActiveUsed
    state "Archived: เก็บประวัติและ balance" as Archived
    state "Deleted ถาวร" as Deleted

    ActiveEmpty --> ActiveEmpty: Edit name/type/opening balance/tracking date
    ActiveEmpty --> ActiveUsed: Transaction แรกถูกสร้าง
    ActiveEmpty --> Deleted: Delete เมื่อไม่มี transaction
    ActiveEmpty --> Archived: Archive และไม่ใช่ active account สุดท้าย
    ActiveUsed --> ActiveUsed: Edit เฉพาะ field ที่ยังอนุญาต
    ActiveUsed --> ActiveUsed: Reconcile เพื่อแก้ยอด
    ActiveUsed --> Archived: Confirm warning และไม่ใช่ active account สุดท้าย
    Archived --> ActiveEmpty: Unarchive บัญชีที่ยังไม่เคยมี transaction
    Archived --> ActiveUsed: Unarchive บัญชีที่มีประวัติ
    Deleted --> [*]
```

## Decision Flow

```mermaid
flowchart TD
    Action{User เลือก action}
    Action -- แก้ opening balance หรือ tracking date --> HasTxn{มี transaction หรือไม่}
    HasTxn -- ไม่มี --> VersionOK{version ตรงหรือไม่}
    VersionOK -- ใช่ --> SaveEdit[บันทึกและเพิ่ม version]
    VersionOK -- ไม่ใช่ --> Conflict[409 RESOURCE_CONFLICT และคงค่าฟอร์ม]
    HasTxn -- มี --> Locked[ปฏิเสธและนำไป Reconciliation]
    Action -- Archive --> LastActive{เป็น active account สุดท้ายหรือไม่}
    LastActive -- ใช่ --> BlockArchive[ห้าม Archive]
    LastActive -- ไม่ใช่ --> NonZero{Balance ไม่เป็นศูนย์หรือไม่}
    NonZero -- ใช่ --> Warn[แสดงยอดและคำเตือน]
    NonZero -- ไม่ใช่ --> ConfirmArchive[ยืนยัน Archive]
    Warn --> ConfirmArchive
    ConfirmArchive --> Archived[ซ่อนจากฟอร์มใหม่ แต่เก็บประวัติและ balance]
    Action -- Unarchive --> NameConflict{ชื่อชน active account หรือไม่}
    NameConflict -- ใช่ --> RenameFirst[ให้เปลี่ยนชื่อก่อน]
    NameConflict -- ไม่ใช่ --> Reactivate[กลับเป็น Active]
    Action -- Delete --> HasTxnDelete{เคยมี transaction หรือไม่}
    HasTxnDelete -- มี --> ArchiveOnly[ลบไม่ได้ ให้ Archive]
    HasTxnDelete -- ไม่มี --> DeleteForever[ลบถาวร]
```

## กฎและ Error Paths

- Balance คำนวณจาก opening balance และ non-deleted transactions ห้ามใช้ mutable `current_balance`
- หลังมี transaction แล้ว opening balance และ tracking start date ถูกล็อกทั้ง UI และ API
- Archived account ยังปรากฏในประวัติและรายงาน แต่เลือกให้รายการใหม่ไม่ได้
- Archive ไม่เปลี่ยน balance; ยอดของ archived account ยังรวมในยอดเงินรวมและ Dashboard แสดงแยกกลุ่มพร้อมป้ายสถานะ
- การแก้รายการเก่าคง archived account เดิมได้ แต่เปลี่ยนไปหา archived account อื่นไม่ได้
- Negative balance เป็นข้อมูล valid; UI แสดง warning แต่ไม่บล็อก
- Version mismatch ไม่เขียนทับข้อมูลและคืน representation ล่าสุดที่ User อ่านได้

## Postconditions

- Active/Archived รักษา transactions, balance และ report history เดิม
- Delete เกิดได้เฉพาะ account ที่ไม่มี transaction จึงไม่ทำลาย ledger history
- Unarchive สำเร็จเมื่อผ่าน active-name uniqueness

## Acceptance Checklist

- [ ] บัญชีมี transaction แล้วแก้ opening balance/tracking date ไม่ได้
- [ ] Archive active account สุดท้ายไม่ได้
- [ ] Archive balance ไม่เป็นศูนย์ต้องเตือนแต่ไม่บล็อก
- [ ] หลัง Archive ยอดบัญชีไม่เปลี่ยนและยังรวมอยู่ในยอดเงินรวม
- [ ] Archived account ไม่อยู่ในตัวเลือกใหม่แต่ยังแสดงย้อนหลัง
- [ ] Conflict ไม่ทำให้ค่าฟอร์มหายหรือเพิ่ม version
