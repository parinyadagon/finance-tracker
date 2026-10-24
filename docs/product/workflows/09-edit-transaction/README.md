# 09 — Edit Transaction

## วัตถุประสงค์

แก้หรือเปลี่ยนประเภทธุรกรรมระหว่าง Income, Expense และ Transfer โดยคง Transaction ID เดิม ย้ายผลกระทบจากค่าเดิมไปค่าใหม่ครบถ้วน ใช้ optimistic locking และล็อกทุกบัญชีที่ได้รับผลตามลำดับคงที่

**Requirements:** TXN-01–08, TXN-20, ACC-04, ACC-08, ACC-16, CAT-05, CAT-10, BUD-10, CON-01–05, CON-07–08, VAL-01–11

## Styled HTML

- [Edit Transaction Flow](diagram.html)
- [Edit Transaction Sequence](edit-transaction-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Client โหลด transaction representation และ `version` ล่าสุดแล้ว
- Income, Expense และ Transfer เปลี่ยน type หากันได้ แต่เปลี่ยนเป็น Adjustment ไม่ได้
- Backend FT-17A ใช้ `PATCH /api/transactions/:id/adjustment-reason` สำหรับ reason-only DTO พร้อม version โดยใช้ Edit UoW/account lock/fresh row lock เดิม และ UPDATE เฉพาะ note/version/updated_at ไม่มี category lock หรือ balance recalculation ใน branch นี้ Full PATCH คง contract เดิม
- Adjustment แก้ได้เฉพาะเหตุผล; เปลี่ยนบัญชี จำนวน หรือเวลาต้องลบแล้ว Reconcile ใหม่

## User Flow

```mermaid
flowchart TD
    Load[เปิด Transaction พร้อม version ล่าสุด] --> Kind{Transaction เดิมเป็น Adjustment หรือไม่}
    Kind -- ใช่ --> Reason[แก้เฉพาะเหตุผล ห้ามเปลี่ยน type บัญชี จำนวน และเวลา]
    Kind -- ไม่ใช่ --> Edit[แก้ fields หรือเปลี่ยน type ภายใน Income Expense Transfer]
    Reason --> Validate
    Edit --> Validate{Fields และ type transition ผ่านหรือไม่}
    Validate -- ไม่ผ่าน --> Error[422 และคงฟอร์ม ไม่อนุญาตเปลี่ยนเข้าออก Adjustment]
    Error --> Kind
    Validate -- ผ่าน --> Submit[ส่ง Update พร้อม version ที่อ่าน]
    Submit --> Result{ผลลัพธ์}
    Result -- Success --> Refresh[Refresh balance budget Dashboard และ Reports]
    Result -- 422 หรือ 409 --> Preserve[คงฟอร์ม 409 แสดง currentVersion และข้อมูลล่าสุด]
    Preserve --> Reload[User โหลดข้อมูลล่าสุดก่อนตัดสินใจใหม่]
    Result -- Network --> Unknown[ยังไม่ทราบผล คงฟอร์มและแสดง request ID เมื่อมี]
    Unknown --> Reload
    Reload --> Kind
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: แก้ fields หรือเหตุผลของ Adjustment
    W->>A: Update request + version ที่อ่าน
    A->>A: Authenticate และตรวจ DTO
    Note over W,A: DTO ไม่ผ่านตอบ 422 ก่อนเริ่ม transaction
    A->>D: BEGIN READ COMMITTED
    A->>D: อ่าน account IDs เดิมเพื่อวางแผน locks เท่านั้น
    A->>D: Lock union old/new accounts ตาม account_id จากน้อยไปมาก
    opt ไม่ใช่ reason-only Adjustment
        A->>D: Lock Category references ที่เกี่ยวข้องตาม ID ก่อน fresh read
    end
    A->>D: Fresh read transaction, accounts และ categories
    A->>A: ตรวจ version, account set, type transition และ business rules ล่าสุด
    alt Version หรือ business rules ไม่ผ่าน
        A->>D: ROLLBACK
        A-->>W: 409 พร้อม latest representation หรือ 422 พร้อม fieldErrors
    else State valid และ version ตรง
        A->>D: UPDATE WHERE version ตรง คง ID และเพิ่ม version 1
        Note over A,D: Write failure หรือไม่ match version ต้อง ROLLBACK และตอบ error/conflict
        A->>D: COMMIT เมื่อ write สำเร็จ
        A-->>W: Updated representation
        W->>A: Refresh และ re-aggregate affected views
        A-->>W: Consistent balance, budget และ reports
    end
```

## กฎและ Error Paths

- เปลี่ยนบัญชีต้องล็อกทั้ง account เดิมและใหม่; Transfer ล็อกทุก source/destination ที่เกี่ยวข้อง
- การเปลี่ยน type ล็อก union ของบัญชีที่ได้รับผลจาก type เดิมและ type ใหม่ตาม `account_id` จากน้อยไปมาก
- Income, Expense และ Transfer เปลี่ยน type หากันได้โดยคง Transaction ID เดิม ส่วน Adjustment ห้ามเปลี่ยน type ทั้งขาเข้าและขาออก
- เมื่อ type เดิมเป็น Expense ผลของรายการเดิมต้องถูกตัดจาก Actual Budget Usage และเมื่อ type ใหม่เป็น Expense ผลใหม่ต้องถูกรวมในหมวด/เดือนใหม่ โดยทั้งสองผลสะท้อนพร้อมกันหลัง transaction commit และไม่บันทึก mutable usage แยกจาก Ledger
- Archived account/category เดิมยังแสดงและคงได้ แต่ห้ามเลือก archived reference ใหม่
- `409 RESOURCE_CONFLICT` ต้องไม่เขียนข้อมูลและ UI ต้องไม่ล้างค่าที่ User กรอก
- Network error ไม่ยืนยันว่าไม่มี mutation ต้องคงฟอร์มและให้ User โหลดข้อมูลล่าสุดก่อนตัดสินใจ retry
- อ่าน account IDs ก่อน lock ได้เพื่อวางแผนเท่านั้น; หลังได้ locks ต้อง fresh read และตรวจ version/account set อีกครั้ง หากรายการถูกย้ายบัญชีจากอีกอุปกรณ์ ให้ rollback และคืน 409 แทนการใช้ lock set เก่าหรือเพิ่ม lock ผิดลำดับ
- Type transition และ archived/tracking rules ใช้ state หลัง lock ตาม [ข้อตกลงร่วม](../README.md#ข้อตกลงร่วมของ-mutation-diagrams)

## Postconditions และผลกระทบข้อมูล

- Success คง Transaction ID เดิม เพิ่ม version หนึ่งครั้ง และทุก derived view สะท้อนเฉพาะผลของ type/fields ใหม่
- Conflict/validation/error ไม่สร้าง partial write
- Report ย้อนหลังอาจเปลี่ยนหลายเดือน แต่เห็นผลพร้อมกันหลัง commit

## Acceptance Checklist

- [ ] ย้าย account/category/month แล้วผลค่าเดิมถูกถอดออกครบถ้วน
- [ ] เปลี่ยน type ระหว่าง Income/Expense/Transfer แล้วคง Transaction ID และย้ายผลกระทบแบบ atomic
- [ ] เปลี่ยนเข้า/ออกจาก Expense แล้ว Actual Budget Usage ของเดือนและหมวดเดิม/ใหม่ถูกต้อง
- [ ] การเปลี่ยนเป็นหรือออกจาก Adjustment ถูกปฏิเสธโดยไม่เขียนข้อมูล
- [ ] สองอุปกรณ์แก้ version เดียวกันสำเร็จเพียงคำสั่งแรก
- [ ] Conflict response มี latest representation และค่าฟอร์มไม่หาย
- [ ] Multi-account update ล็อกตาม `account_id` เดียวกันทุกเส้นทาง
- [ ] Adjustment แก้เฉพาะเหตุผลสำเร็จโดยคง ID บัญชี จำนวน เวลา และเพิ่ม version 1
- [ ] Request ที่เปลี่ยน field อื่นของ Adjustment ได้ 422 และไม่เขียนข้อมูล
- [ ] Transaction ที่ถูกย้ายบัญชีหรือเปลี่ยน version ระหว่างรอ lock ได้ 409 โดยไม่ใช้ account set เก่า
