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
    Validate -- ผ่าน --> Key[สร้าง Idempotency-Key และจอง key แบบ atomic]
    Key --> Calculate[ล็อกบัญชีแล้วออก balance query ใหม่ ณ เวลาที่ระบุ]
    Calculate --> Difference[ส่วนต่าง = ยอดจริง - ยอดที่คำนวณ]
    Difference --> Zero{ส่วนต่างเท่ากับศูนย์หรือไม่}
    Zero -- ใช่ --> NoAdjustment[Finalize no-op claim แล้ว Commit โดยไม่สร้างรายการ]
    Zero -- ไม่ใช่ --> CreateAdjustment[สร้าง positive หรือ negative adjustment]
    CreateAdjustment --> Commit[Finalize idempotency claim แล้ว Commit]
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
    A->>A: Authenticate และตรวจ DTO ของ actual balance, time และ reason
    Note over W,A: DTO ไม่ผ่านตอบ 422 ก่อนเริ่ม transaction
    A->>D: BEGIN READ COMMITTED + atomic idempotency claim
    Note over A,D: เฉพาะ claim owner ไปต่อ / ผู้แพ้ fresh read result แล้ว replay หรือ 409 ก่อน lock
    A->>D: Lock account aggregate
    A->>D: Fresh read account state ตรวจ active, ownership และ tracking/clock rules
    Note over A,D: Create/update/delete/Undo ในบัญชีเดียวกันต้องใช้ lock เดียวกัน
    A->>D: Fresh SELECT: opening balance + non-deleted transactions ถึง occurred_at
    D-->>A: Calculated balance
    A->>A: difference = actual - calculated
    Note over A,D: State/amount/write failure ต้อง ROLLBACK ทั้ง claim และ mutation แล้วตอบ error
    alt difference เท่ากับ 0
        A->>D: บันทึก idempotent no-op result ตาม contract
        A->>D: COMMIT
        A-->>W: 200 no-op + immutable snapshot และ adjustment null
    else difference ไม่เท่ากับ 0
        A->>D: Insert adjustment + ตรวจทุก instant + usage marker + finalize result
        A->>D: COMMIT
        A-->>W: 201 created + immutable snapshot ของยอด ณ T และ Adjustment ID
    end
```

## กฎและ Error Paths

- FT-17A มี Backend/API ตาม [Backend README](../../../../apps/backend/README.md#reconciliation-และเหตุผล-adjustment-ft-17a); FT-17B เพิ่ม Web route `/reconciliation`, retained intent/receipt และ reason-only editor ตาม [Frontend README](../../../../apps/frontend/README.md#reconciliation-และเหตุผล-adjustment-ft-17b) ผลตรวจจริงแยกจาก checklist workflow
- ยอดจริงรับ signed int64 รวมศูนย์และค่าติดลบตาม [PRD สูตร balance](../../prd-thai.md#92-สูตร-balance) ส่วน delta magnitude ยังอยู่ในเพดาน transaction เดิม ไม่แบ่งหลาย Adjustment
- Endpoint ใหม่ normalize UTC microseconds ก่อน hash/query/insert/latest-clock validation; response ระบุ canonical instant และยอด ณ T ซึ่งอาจต่างจาก current balance หลัง backdated request
- No-op commit immutable metadata ด้วย resource SQL NULL โดยไม่สร้าง transaction หรือ first-used marker; retry หลัง Ledger เปลี่ยนยังคืน no-op เดิม
- Created replay ใช้ snapshot เดิมแม้ reason edit/Delete/Undo/physical cleanup/archive โดยไม่ตรวจ active reference ใหม่
- Reconciliation ไม่ตรึงยอดย้อนหลังและไม่มี automatic supersession เมื่อ Delete → Reconcile ใหม่ → Undo ของเก่า
- Reason บังคับและยาวไม่เกิน 500 ตัวอักษรหลัง trim
- `occurred_at` ห้ามก่อน tracking start date และห้ามเกิน server time มากกว่า 5 นาที
- Transaction ใช้ `READ COMMITTED`; ต้องได้ Account lock ก่อนแล้วจึงออก balance query เป็น statement ใหม่ และถือ lock จน commit/rollback
- Request ที่แพ้ atomic idempotency claim ต้องอ่าน committed result ด้วย statement ใหม่แล้ว replay/conflict ก่อน Account lock
- Lost response retry ด้วย key/payload เดิมต้องคืนผลเดิมและไม่สร้าง Adjustment ซ้ำ; pending/unknown ข้าม client navigation ได้ แต่ document/session reset ล้าง memory
- Receipt เก็บยอด ณ T จนผู้ใช้เริ่มรายการใหม่ แยกจากยอดปัจจุบันที่ผ่าน admitted browser read และ retry หลัง saved refresh failure ไม่ส่ง mutation ซ้ำ
- Reason unknown ต้องอ่าน latest ก่อน retry; เมื่อ version เปลี่ยนให้ตัดสินใจใช้ version ล่าสุดอย่างชัดเจน Matching reason รับรองได้เพียง desired observed state ไม่พิสูจน์ผู้เขียน
- Adjustment แก้ได้เฉพาะเหตุผล; เปลี่ยน account/amount/time ต้องลบแล้ว Reconcile ใหม่

## Postconditions และผลกระทบข้อมูล

- Difference เป็นศูนย์: ไม่มี transaction ใหม่
- Difference ไม่เป็นศูนย์: derived account balance ณ เวลานั้นตรงกับ actual balance
- Adjustment ปรากฏใน Transaction list แต่ไม่รวมเป็น income, expense, budget หรือ monthly net

## Acceptance Checklist

- [ ] ยอดคำนวณ ฿10,000 และยอดจริง ฿9,800 สร้าง Adjustment -฿200
- [ ] Difference เป็นศูนย์ไม่สร้าง transaction
- [ ] Concurrent mutation ที่ commit ระหว่างรอ lock ถูกเห็นโดย fresh balance statement และไม่ทำให้ Adjustment มาจาก stale balance
- [ ] Retry หรือ request พร้อมกันด้วย key/payload เดิมไม่สร้าง Adjustment ซ้ำ
- [ ] ตรวจ active/tracking state ล่าสุดหลังได้ account lock และ rollback claim หาก business rules ไม่ผ่าน
