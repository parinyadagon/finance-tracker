# 08 — Transfer

## วัตถุประสงค์

สร้างการโอนระหว่างสองบัญชีเป็น logical transaction เดียว โดยล็อกบัญชีตามลำดับคงที่และ commit/rollback ผลทั้งสองฝั่งพร้อมกัน

**Requirements:** TXN-01, TXN-04–07, TXN-21–24, ACC-04, ACC-08, ACC-17, VAL-01–08, VAL-10, CON-07–08

## Styled HTML

- [User Flow](diagram.html)
- [Atomicity Sequence](transfer-atomicity-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- มี active account อย่างน้อยสองบัญชี
- Transfer ไม่มี category; ค่าธรรมเนียมต้องบันทึกเป็น Expense แยก

## User Flow

```mermaid
flowchart TD
    Start[User เลือกเพิ่ม Transfer] --> Form[กรอกจำนวน ต้นทาง ปลายทาง วันที่ และหมายเหตุ]
    Form --> Different{บัญชีต้นทางและปลายทางต่างกันหรือไม่}
    Different -- ไม่ใช่ --> SameError[แสดง validation error]
    SameError --> Form
    Different -- ใช่ --> DateValid{วันที่ผ่าน tracking start ของทั้งสองบัญชีหรือไม่}
    DateValid -- ไม่ใช่ --> DateError[แสดง field error]
    DateError --> Form
    DateValid -- ใช่ --> Key[สร้าง key ใหม่และเก็บ payload สำหรับ intent นี้]
    Key --> Submit[ส่ง request ด้วย key และ payload ที่เก็บไว้]
    Submit --> Result{ผลลัพธ์}
    Result -- Network error --> Retry[ยังไม่ทราบผล คงฟอร์มแล้ว Retry ด้วย key และ payload เดิม]
    Retry --> Submit
    Result -- Validation/Conflict --> KeepForm[คงค่าฟอร์มและแสดง error]
    KeepForm --> Form
    Result -- Success หรือ replay --> Refresh[Refresh ยอดทั้งสองบัญชี]
    Refresh --> Warning{บัญชีต้นทางติดลบหรือไม่}
    Warning -- ใช่ --> NegativeWarning[แสดง warning โดยไม่บล็อก]
    Warning -- ไม่ใช่ --> Done([เสร็จสิ้น])
    NegativeWarning --> Done
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: Submit transfer
    W->>A: Create request + Idempotency-Key
    A->>A: Authenticate และตรวจ DTO amount, account IDs และ time format
    alt Validation ไม่ผ่าน
        A-->>W: 422 VALIDATION_ERROR
    else Validation ผ่าน
        A->>D: BEGIN READ COMMITTED + atomic idempotency claim
        alt Claim owner
            A->>D: Lock account aggregates ตาม account_id จากน้อยไปมาก
            Note over A,D: Lock ทั้ง source และ destination จน commit/rollback
            A->>D: Fresh read ทั้งสองบัญชี ตรวจ active, ownership และ tracking/clock rules
            A->>D: Insert logical transfer + finalize replay metadata
            Note over A,D: Write failure ต้อง ROLLBACK ทั้ง claim และ logical transfer
            A->>D: เมื่อทุก write สำเร็จ: COMMIT
            A-->>W: Success + transfer ID
        else Key มีอยู่แล้ว
            A->>D: Fresh SELECT committed request hash + response metadata
            A->>D: ROLLBACK read-only path
            A-->>W: Hash ตรง replay / hash ต่างตอบ 409
        end
    end
    opt Success หรือ replay เท่านั้น
        W->>A: Refresh account and aggregate views
        A->>D: Derive balances จาก ledger
        A-->>W: Updated source/destination balances
    end
```

## กฎและ Error Paths

- Transfer ใช้วันที่เริ่มติดตามที่ช้ากว่าของสองบัญชีเป็น lower boundary
- Source และ destination ต้องเป็น active accounts และเป็นของ User เดียวกัน
- Lock หลายบัญชีเรียง `account_id` จากน้อยไปมากเสมอเพื่อป้องกัน deadlock
- Atomic idempotency claim เกิดก่อน Account locks; business failure ต้อง rollback ทั้ง claim และ logical transfer
- Transfer ไม่เพิ่ม income, expense, monthly net หรือ budget usage และไม่เปลี่ยนยอดรวมทุกบัญชี
- Lost response ใช้ idempotency replay เช่นเดียวกับ Income/Expense; network error ไม่ยืนยันว่า server ไม่ได้ commit
- เปลี่ยน payload ต้องสร้าง intent/key ใหม่; หากผล intent เดิมยังไม่ทราบให้ตรวจผลก่อน ตาม [Create Income/Expense](../07-create-income-expense/README.md)
- ตรวจ business state จาก fresh read หลังได้ locks ตาม [ข้อตกลงร่วม](../README.md#ข้อตกลงร่วมของ-mutation-diagrams); failure ต้อง rollback claim และ transfer ก่อนตอบ error

## Postconditions และผลกระทบข้อมูล

- Derived source balance ลดและ destination balanceเพิ่มด้วย amount เท่ากัน
- Transfer history มี logical transaction ID เดียว
- Failure ใดก่อน commit ไม่ทิ้งผลเพียงฝั่งเดียว

## Acceptance Checklist

- [ ] เลือกบัญชีเดียวกันเป็นต้นทาง/ปลายทางไม่ได้
- [ ] ผลสองบัญชี commit หรือ rollback พร้อมกัน
- [ ] Transfer สวนทางพร้อมกันไม่ deadlock เพราะ lock ordering เดียวกัน
- [ ] Request พร้อมกันด้วย key/payload เดียวกันสร้าง logical transfer เพียงรายการเดียวและ replay transfer ID เดิม
- [ ] Transfer ไม่เปลี่ยนรายรับ รายจ่าย งบ หรือยอดรวมทุกบัญชี
- [ ] Network retry วนกลับเฉพาะขั้นส่ง request และคง key/payload เดิม
- [ ] การ archive หรือเปลี่ยน tracking date ระหว่างรอ lock ต้องไม่ทำให้ Transfer ใช้ state เก่า
