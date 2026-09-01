# 11 — Reconciliation

## วัตถุประสงค์

ทำให้ยอดในระบบตรงกับยอดจริง ณ เวลาที่ระบุ โดยคำนวณส่วนต่างภายใต้ account lock และสร้าง Adjustment เฉพาะเมื่อส่วนต่างไม่เป็นศูนย์

**Requirements:** ACC-05–06, ACC-11–12, TXN-17–24, CON-06–07, VAL-01–02, VAL-05, VAL-07, VAL-10

## Styled HTML

- [Reconciliation Flow](diagram.html)
- [Reconciliation Sequence](reconciliation-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- User เลือก active account, ระบุ actual balance, วันที่/เวลา และเหตุผล
- Adjustment สร้างผ่าน workflow นี้เท่านั้น

## User Flow

```mermaid
flowchart TD
    Start[เปิด Reconciliation] --> Form[เลือกบัญชี ระบุยอดจริง เวลา และเหตุผล]
    Form --> Validate{Validation ผ่านหรือไม่}
    Validate -- ไม่ผ่าน --> FieldErrors[แสดง fieldErrors และคงค่าฟอร์ม]
    FieldErrors --> Form
    Validate -- ผ่าน --> Key[สร้าง Idempotency-Key]
    Key --> Calculate[ล็อกบัญชีและคำนวณ balance ณ เวลาที่ระบุ]
    Calculate --> Difference[ส่วนต่าง = ยอดจริง - ยอดที่คำนวณ]
    Difference --> Zero{ส่วนต่างเท่ากับศูนย์หรือไม่}
    Zero -- ใช่ --> NoAdjustment[แจ้งไม่พบส่วนต่างและไม่สร้างรายการ]
    Zero -- ไม่ใช่ --> CreateAdjustment[สร้าง positive หรือ negative adjustment]
    CreateAdjustment --> Commit[Commit พร้อม idempotency record]
    Commit --> Refresh[Refresh balance และ transaction list]
    NoAdjustment --> Done([เสร็จสิ้น])
    Refresh --> Done
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: Submit actual balance, occurred_at และ reason
    W->>A: Reconciliation request + Idempotency-Key
    A->>A: Validate amount, time, reason และ ownership
    A->>D: BEGIN
    A->>D: ตรวจ key และ request hash
    A->>D: Lock account aggregate
    Note over A,D: Create/update/delete/Undo ในบัญชีเดียวกันต้องใช้ lock เดียวกัน
    A->>D: Aggregate opening balance + non-deleted transactions ถึง occurred_at
    D-->>A: Calculated balance
    A->>A: difference = actual - calculated
    alt difference เท่ากับ 0
        A->>D: บันทึก idempotent no-op result ตาม contract
        A->>D: COMMIT
        A-->>W: No difference, no adjustment
    else difference ไม่เท่ากับ 0
        A->>D: Insert signed adjustment + idempotency record
        A->>D: COMMIT
        A-->>W: Adjustment ID และ updated balance
    end
```

## กฎและ Error Paths

- Reason บังคับและยาวไม่เกิน 500 ตัวอักษรหลัง trim
- `occurred_at` ห้ามก่อน tracking start date และห้ามเกิน server time มากกว่า 5 นาที
- Lock ต้องถือจน commit/rollback เพื่อไม่ให้ transaction แทรกระหว่างอ่าน balance กับสร้าง Adjustment
- Lost response retry ด้วย key/payload เดิมต้องคืนผลเดิมและไม่สร้าง Adjustment ซ้ำ
- Adjustment แก้ได้เฉพาะเหตุผล; เปลี่ยน account/amount/time ต้องลบแล้ว Reconcile ใหม่

## Postconditions และผลกระทบข้อมูล

- Difference เป็นศูนย์: ไม่มี transaction ใหม่
- Difference ไม่เป็นศูนย์: derived account balance ณ เวลานั้นตรงกับ actual balance
- Adjustment ปรากฏใน Transaction list แต่ไม่รวมเป็น income, expense, budget หรือ monthly net

## Acceptance Checklist

- [ ] ยอดคำนวณ ฿10,000 และยอดจริง ฿9,800 สร้าง Adjustment -฿200
- [ ] Difference เป็นศูนย์ไม่สร้าง transaction
- [ ] Concurrent mutation ไม่ทำให้ Adjustment มาจาก stale balance
- [ ] Retry ไม่สร้าง Adjustment ซ้ำ
