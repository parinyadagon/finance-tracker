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

## UI เพิ่ม/แก้และ lifecycle ที่ implement แล้ว

หน้า `/settings/accounts` เปิดฟอร์มสี่ field ใน Dialog จากปุ่มเพิ่มหรือแก้ ปิดแล้วเก็บ draft/errors/conflict ของงานเดิมใน memory ของ Container; ไม่กู้หลังออกจากหน้าหรือ reload เปลี่ยนงานที่มี dirty draft ใช้ Alert Dialog ยืนยันก่อน reset ส่วนบัญชีที่เคยมีธุรกรรมยังล็อกยอดตั้งต้น/วันที่เริ่มติดตามตาม guards เดิม

FT-18B แยกกลุ่ม active/archived จาก complete management snapshot เดียว ใช้ lifecycle confirmation พร้อมยอดที่ยืนยันและ version โดย nonzero รวมค่าติดลบยัง Archive ได้ Archive/Unarchive/Delete และ archived metadata ใช้ synchronous command lock ร่วมกับฟอร์ม Pending บล็อกปิด/เปลี่ยนงาน และคืน focus ไป action เดิมหรือหัวข้อหน้าหาก action ย้ายกลุ่ม/หาย

Unknown outcome ไม่ replay คำสั่งและ latest desired state ไม่ยืนยันผลคำขอเดิม การเปลี่ยนชื่อเพื่อแก้ Unarchive collision ใช้ draft แยกจาก primary editor และต้องกด Unarchive ใหม่อย่างชัดแจ้ง Dashboard รวม archived ส่วนตัวเลือกสร้างรายการใหม่ยัง active-only ดู [ขอบเขตและผลตรวจ FT-18B](../../ft-18b-validation.md)

```mermaid
flowchart TD
    List[รายการบัญชี] --> Open[เปิด Dialog เพิ่มหรือแก้บัญชี]
    Open -- ปิดเมื่อไม่ pending --> Retain[เก็บ draft/errors/conflict และคืน focus]
    Retain --> List
    List -- เลือกงานอื่นขณะ draft เปลี่ยน --> Confirm{ทิ้งข้อมูลที่กรอกไว้?}
    Confirm -- กรอกต่อ --> Open
    Confirm -- ทิ้งข้อมูล --> New[reset ตามงานที่เลือกแล้วเปิด Dialog]
    Open -- submit --> Pending[ล็อก fields และการปิด]
    Pending -- success --> Saved[ยืนยันผลคำสั่งและปิด Dialog รอ complete management read]
    Saved --> List
    Pending -- validation / conflict / failure --> Open
    Pending -- response ไม่แน่ชัด / editor 404 --> Check[คง draft อ่าน management ล่าสุดก่อน mutation ใหม่]
    Check -- อ่านล้มเหลว / superseded --> Check
    Check -- พบ external change --> Fence[invalidate revision หนึ่งครั้ง]
    Fence --> Current[รอ admitted read หลัง fence]
    Current -- loading / failed --> Current
    Current -- ready --> Decide[แสดง latest active / archived / absent ให้ตัดสินใจใหม่]
    Decide -- โหลดล่าสุดโดยชัดแจ้ง --> Open
    Check -- admitted read พร้อมและไม่พบ external change --> Decide
```

FT-18B เพิ่ม Archive/Unarchive/Delete UI แล้ว พร้อมผล [FT-18B validation](../../ft-18b-validation.md) ส่วน Backend/API และ contract ของ FT-18A อยู่ใน [FT-18A validation](../../ft-18a-validation.md) ผลตรวจ Dialog เดิมอยู่ใน [UI validation](../../ui-foundation-validation.md) การตรวจรับผลรวมยังเป็น FT-18C/parent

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
    ActiveEmpty --> Deleted: Delete เมื่อไม่เคยมี transaction และไม่ใช่ active สุดท้าย
    ActiveEmpty --> Archived: Archive และไม่ใช่ active account สุดท้าย
    ActiveUsed --> ActiveUsed: Edit เฉพาะ field ที่ยังอนุญาต
    ActiveUsed --> ActiveUsed: Reconcile เพื่อแก้ยอด
    ActiveUsed --> Archived: Confirm warning และไม่ใช่ active account สุดท้าย
    Archived --> ActiveEmpty: Unarchive บัญชีที่ยังไม่เคยมี transaction
    Archived --> ActiveUsed: Unarchive บัญชีที่มีประวัติ
    Archived --> Archived: Edit name/type ด้วย version ล่าสุด
    Archived --> Deleted: Delete เมื่อไม่เคยใช้และไม่มี retained reference
    Deleted --> [*]
```

## Decision Flows

ทุกคำสั่ง Edit, Archive, Unarchive และ Delete ส่ง version ที่อ่านล่าสุด และผ่านขั้นตอน `BEGIN → ordered account locks → fresh state/version check` เดียวกันก่อนเข้า flow ย่อยด้านล่าง หาก version ไม่ตรง ให้ ROLLBACK และตอบ `409 RESOURCE_CONFLICT` พร้อม `currentVersion` และข้อมูลล่าสุด โดยคงค่าฟอร์ม การตรวจและเขียนต้องอยู่ใน transaction เดียว; failure ใดก่อน COMMIT ต้อง ROLLBACK

Archive/Unarchive/Delete ใช้ owner advisory fence เดียวกับ Create/Onboarding ก่อนค้น target รวม active accounts ล่าสุด แล้วล็อก ID จากน้อยไปมากตาม [Database Design](../../../database/database-design.md#transaction-locking-และ-consistency) จากนั้นอ่าน state/count/balance ด้วย statement ใหม่ Metadata ที่ไม่เปลี่ยน membership ล็อกเฉพาะ target

### Edit

```mermaid
flowchart TD
    Edit[Edit ผ่าน lock และ version gate แล้ว] --> Opening{แก้ opening balance หรือ tracking date หรือไม่}
    Opening -- ไม่ใช่ --> Validate[ตรวจ field และ active-name uniqueness]
    Opening -- ใช่ --> Used{เคยมี transaction หรือไม่}
    Used -- เคย --> Locked[ปฏิเสธและนำไป Reconciliation]
    Used -- ไม่เคย --> Validate
    Validate --> Valid{ผ่านหรือไม่}
    Valid -- ไม่ผ่าน --> Error[422 VALIDATION_ERROR และ ROLLBACK]
    Valid -- ผ่าน --> Save[บันทึกแบบตรวจ version เพิ่ม 1 และ COMMIT]
```

### Archive

```mermaid
flowchart TD
    Archive[User เลือก Archive] --> Balance{ยอดที่แสดงไม่เป็นศูนย์หรือไม่}
    Balance -- ใช่ --> Warn[แสดงยอดและคำเตือนก่อนยืนยัน]
    Balance -- ไม่ใช่ --> Confirm[User ยืนยัน Archive]
    Warn --> Confirm
    Confirm --> Gate[BEGIN owner fence แล้ว ordered locks ตรวจ version ล่าสุด]
    Gate --> Desired{archived อยู่แล้วและ version ปัจจุบันหรือไม่}
    Desired -- ใช่ --> NoOp[200 snapshot ไม่เขียนหรือเพิ่ม version]
    Desired -- ไม่ใช่ --> Fresh{ยอดที่ยืนยันตรง fresh balance ณ asOf หรือไม่}
    Fresh -- ไม่ตรง --> Changed[409 balance_changed พร้อม snapshot แล้วให้ยืนยันใหม่]
    Fresh -- ตรง --> Last{เป็น active account สุดท้ายหรือไม่}
    Last -- ใช่ --> Block[ปฏิเสธ Archive และ ROLLBACK]
    Last -- ไม่ใช่ --> Save[Archive แบบตรวจ version เพิ่ม 1 และ COMMIT]
```

คำเตือนไม่บล็อกการ Archive หากยอดเปลี่ยนจนต้องแสดงคำเตือนใหม่ ให้จบ transaction โดยไม่เขียนและกลับไปยืนยันจากข้อมูลล่าสุด ไม่ถือ database lock ระหว่างรอ User

API รับ `{version,acknowledgedBalanceMinor}` โดย acknowledgment เป็น required signed int64 decimal string รวมศูนย์/ติดลบ ตรวจ stale version ก่อน no-op และยอดเสมอ `409 RESOURCE_CONFLICT` คืน `reason`, `currentVersion`, `asOf`, `currentAccount` ยอดเปลี่ยนได้แม้ version เดิม Decision cutoff อ่านหลัง locks และใช้ซ้ำใน response จึงไม่เปลี่ยนยอดเพราะ future transaction เริ่มมีผลระหว่าง write กับ response

### Delete

```mermaid
flowchart TD
    Delete[Delete ผ่าน lock และ version gate แล้ว] --> Used{เคยมี transaction หรือมี reference คงอยู่หรือไม่}
    Used -- มี --> BlockUsed[ปฏิเสธ Delete และ ROLLBACK]
    Used -- ไม่มี --> Last{เป็น active account สุดท้ายหรือไม่}
    Last -- ใช่ --> BlockLast[ปฏิเสธ Delete และ ROLLBACK]
    Last -- ไม่ใช่ --> Purge[Delete แบบตรวจ version แล้ว COMMIT]
```

### Unarchive

```mermaid
flowchart TD
    Unarchive[Unarchive ผ่าน lock และ version gate แล้ว] --> Desired{active อยู่แล้วหรือไม่}
    Desired -- ใช่ --> NoOp[200 snapshot ไม่เขียนหรือเพิ่ม version]
    Desired -- ไม่ใช่ --> Name{ชื่อชน active account หรือไม่}
    Name -- ชน --> Rename[ROLLBACK และให้เปลี่ยนชื่อก่อน]
    Name -- ไม่ชน --> Save[กลับ Active เพิ่ม version 1 และ COMMIT]
```

Unarchive รับ `{version}` ชื่อชนคืน `422 name: ["duplicate"]` โดยไม่เพิ่ม version เปลี่ยนชื่อ/ประเภทผ่าน `PATCH /api/accounts/:id/archived-metadata` ด้วย `{version,name,type}` แล้วลอง Unarchive ใหม่ Metadata คง opening/date/first_used_at เดิมและไม่รับ fields อื่น ส่วน full active PATCH ยังตอบ archived เป็น `404`

Archive/Unarchive ที่ desired state และ version ปัจจุบันไม่เขียนหรือเพิ่ม version แม้ version เต็ม ส่วน stale intent ยัง `409` Delete ส่ง `{version}` แล้วสำเร็จเป็น `204` ซ้ำหลังหายเป็น `404` เมื่อ response ไม่แน่ชัด ให้ `GET /api/accounts/management` ตรวจล่าสุดก่อนตัดสินใจใหม่ ไม่ refresh version/ยอดแล้วส่งซ้ำอัตโนมัติ และไม่มี command receipt store Management list รวม active/archived พร้อม `asOf` เดียว ส่วน `GET /api/accounts` กับตัวเลือกใหม่คง active-only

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
- Delete เกิดได้เฉพาะ account ที่ไม่เคยมี transaction และไม่มี reference คงอยู่ โดยหลังลบยังมี active account อย่างน้อยหนึ่งบัญชี
- Unarchive สำเร็จเมื่อผ่าน active-name uniqueness

## Acceptance Checklist

- [ ] บัญชีมี transaction แล้วแก้ opening balance/tracking date ไม่ได้
- [ ] Archive active account สุดท้ายไม่ได้
- [ ] Archive balance ไม่เป็นศูนย์ต้องเตือนแต่ไม่บล็อก
- [ ] หลัง Archive ยอดบัญชีไม่เปลี่ยนและยังรวมอยู่ในยอดเงินรวม
- [ ] Archived account ไม่อยู่ในตัวเลือกใหม่แต่ยังแสดงย้อนหลัง
- [ ] Conflict ไม่ทำให้ค่าฟอร์มหายหรือเพิ่ม version
- [ ] Create เริ่ม version ที่ 1; Edit และ lifecycle ที่เปลี่ยน state เพิ่ม version ทีละ 1; desired-state no-op ไม่เพิ่ม version และ Delete ตรวจ version ก่อนลบ
- [ ] Delete active account สุดท้ายถูกปฏิเสธ แม้ยังไม่เคยมี transaction
- [ ] Archive/Delete พร้อมกันต้องตรวจจำนวน active accounts ภายใต้ lock และไม่ทำให้เหลือศูนย์บัญชี
- [ ] Version ตรงและแก้ field ที่อนุญาตไปสู่ Save; version ไม่ตรงไปสู่ 409 โดยไม่มี partial write
