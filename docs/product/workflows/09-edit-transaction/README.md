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
- Adjustment แก้ได้เฉพาะเหตุผล; เปลี่ยนบัญชี จำนวน หรือเวลาต้องลบแล้ว Reconcile ใหม่

## User Flow

```mermaid
flowchart TD
    Open[เปิด Transaction] --> Load[โหลดข้อมูลและ version ล่าสุด]
    Load --> Edit[แก้ type จำนวน บัญชี หมวด วันที่ หรือหมายเหตุ]
    Edit --> TypeAllowed{เป็นการเปลี่ยนระหว่าง Income Expense Transfer หรือไม่}
    TypeAllowed -- ไม่ใช่ --> TypeError[ปฏิเสธการเปลี่ยนเป็นหรือออกจาก Adjustment]
    TypeError --> Edit
    TypeAllowed -- ใช่ --> ArchivedRef{รายการเดิมอ้าง archived entity หรือไม่}
    ArchivedRef -- ใช่ --> KeepOnly[คง reference เดิมได้ แต่เลือก archived entity อื่นไม่ได้]
    ArchivedRef -- ไม่ใช่ --> Validate
    KeepOnly --> Validate{Validation ผ่านหรือไม่}
    Validate -- ไม่ผ่าน --> FieldErrors[แสดง fieldErrors และคงค่าฟอร์ม]
    FieldErrors --> Edit
    Validate -- ผ่าน --> Submit[ส่งค่าที่แก้พร้อม version]
    Submit --> Result{ผลลัพธ์}
    Result -- Success --> Refresh[Refresh balance, budget, Dashboard และ Reports]
    Result -- 409 --> Preserve[คงค่าฟอร์มและแสดงข้อมูลล่าสุด]
    Preserve --> Reload[User โหลด version ล่าสุดแล้วตัดสินใจใหม่]
    Reload --> Edit
    Result -- Network/Error --> KeepForm[คงค่าฟอร์มและแสดง request ID เมื่อมี]
    KeepForm --> Edit
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: เปิดและแก้ transaction
    W->>A: Update request + version ล่าสุดที่อ่าน
    A->>A: Validate type transition, fields, ownership และ archived-reference rules
    alt Validation ไม่ผ่าน
        A-->>W: 422 VALIDATION_ERROR + fieldErrors
    else Validation ผ่าน
        A->>D: BEGIN
        A->>D: อ่าน transaction และตรวจ version แบบ atomic
        alt Version ไม่ตรง
            A->>D: ROLLBACK
            A-->>W: 409 RESOURCE_CONFLICT + currentVersion + latest representation
        else Version ตรง
            A->>D: Lock affected accounts จากน้อยไปมาก
            Note over A,D: รวม old/new account และ source/destination ที่เกี่ยวข้อง
            A->>D: ถอดผลเดิม บันทึก type/fields ใหม่ และเพิ่ม version ทีละ 1
            A->>D: COMMIT
            A-->>W: Updated representation
            W->>A: Refresh affected views
            A->>D: Re-aggregate source-of-truth transactions
            A-->>W: Consistent balance, budget และ reports
        end
    end
```

## กฎและ Error Paths

- เปลี่ยนบัญชีต้องล็อกทั้ง account เดิมและใหม่; Transfer ล็อกทุก source/destination ที่เกี่ยวข้อง
- การเปลี่ยน type ล็อก union ของบัญชีที่ได้รับผลจาก type เดิมและ type ใหม่ตาม `account_id` จากน้อยไปมาก
- Income, Expense และ Transfer เปลี่ยน type หากันได้โดยคง Transaction ID เดิม ส่วน Adjustment ห้ามเปลี่ยน type ทั้งขาเข้าและขาออก
- เมื่อ type เดิมเป็น Expense ผลของรายการเดิมต้องถูกตัดจาก Actual Budget Usage และเมื่อ type ใหม่เป็น Expense ผลใหม่ต้องถูกรวมในหมวด/เดือนใหม่ โดยทั้งสองผลสะท้อนพร้อมกันหลัง transaction commit และไม่บันทึก mutable usage แยกจาก Ledger
- Archived account/category เดิมยังแสดงและคงได้ แต่ห้ามเลือก archived reference ใหม่
- `409 RESOURCE_CONFLICT` ต้องไม่เขียนข้อมูลและ UI ต้องไม่ล้างค่าที่ User กรอก
- Network error ต้องคงฟอร์ม; User โหลดข้อมูลล่าสุดก่อนตัดสินใจ retry เพื่อหลีกเลี่ยงการเขียนทับ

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
