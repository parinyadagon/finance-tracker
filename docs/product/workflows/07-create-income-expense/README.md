# 07 — Create Income และ Expense

## วัตถุประสงค์

แสดงการสร้าง Income/Expense ตั้งแต่ฟอร์ม Mobile-first จน commit transaction และ refresh ตัวเลขที่ derive จาก ledger อย่างปลอดภัยเมื่อ network retry

**Requirements:** TXN-01–03, TXN-06–07, TXN-15–16, TXN-21–24, ACC-04, ACC-08, ACC-17, CAT-01, CAT-05, VAL-01–08, VAL-10, CON-07

## Styled HTML

- [User Flow](diagram.html)
- [Idempotency Sequence](create-idempotency-sequence.html)
- [Commit & Refresh Sequence](create-commit-refresh-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- User authenticated และมี active account อย่างน้อยหนึ่งบัญชี
- Form แสดงเฉพาะ active account/category; ค่าเวลาเริ่มต้นเป็นเวลาปัจจุบัน Asia/Bangkok

## User Flow

```mermaid
flowchart TD
    Start[เลือก Income หรือ Expense และกรอก fields ตามประเภท] --> Validate{Frontend validation ผ่านหรือไม่}
    Validate -- ไม่ผ่าน --> Fields[แสดง fieldErrors และคงฟอร์มพร้อมประเภทเดิม]
    Fields --> Start
    Validate -- ผ่าน --> Key[สร้าง key ใหม่และเก็บ payload สำหรับ intent นี้]
    Key --> Submit[ส่ง request ด้วย key และ payload ที่เก็บไว้]
    Submit --> Result{ผลลัพธ์}
    Result -- Success หรือ replay --> Refresh[ปิดฟอร์มและ refresh derived views]
    Refresh --> Warning[หาก balance ติดลบแสดง Warning โดยไม่ย้อนรายการ]
    Result -- 422 หรือ 409 --> Error[แสดง error และคงฟอร์ม ไม่เขียนจาก request นี้]
    Error --> Start
    Result -- Network --> Unknown[ยังไม่ทราบผลการบันทึก คงฟอร์ม key และ payload]
    Unknown --> Retry{User เลือกทำอะไร}
    Retry -- Retry intent เดิม --> Submit
    Retry -- ต้องการแก้ payload --> Resolve[ตรวจผล intent เดิมก่อนเริ่ม intent ใหม่]
    Resolve --> Start
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: Submit Income หรือ Expense
    W->>W: Validate และสร้าง Idempotency-Key
    W->>A: Create request + key
    A->>A: Authenticate, authorize และ validate DTO
    alt Validation ไม่ผ่าน
        A-->>W: 422 VALIDATION_ERROR + fieldErrors
    else Validation ผ่าน
        A->>D: BEGIN READ COMMITTED
        A->>D: INSERT atomic claim ON CONFLICT DO NOTHING
        D-->>A: Claim owner หรือ key conflict หลัง request เจ้าของ key จบ
        alt Claim owner
            A->>D: Lock account aggregate
            A->>D: Lock Category ที่อ้างเพื่อ serialize กับ Category lifecycle
            A->>D: Fresh read account/category state และตรวจ business rules
            Note over A,D: State/constraint failure ให้ ROLLBACK ทั้ง claim และ mutation แล้วตอบ error
            A->>D: Insert transaction + finalize replay metadata
            A->>D: COMMIT
            A-->>W: Success + transaction ID
        else Key มีอยู่แล้ว
            A->>D: Fresh SELECT committed request hash + response metadata
            A->>D: ROLLBACK read-only path
            A-->>W: Hash ตรง replay ผลเดิม / hash ต่างตอบ 409 IDEMPOTENCY_CONFLICT
        end
    end
    opt Success หรือ replay เท่านั้น
        W->>A: Query balance, Dashboard, Budget หรือ Reports ที่ต้อง refresh
        A->>D: Aggregate non-deleted source-of-truth transactions
        D-->>A: Derived values
        A-->>W: Updated views
    end
```

## กฎและ Error Paths

- Amount อยู่ระหว่าง ฿0.01 ถึง ฿999,999,999,999.99 และ API รับ `amountMinor` เป็น decimal string
- `occurred_at` ห้ามก่อน tracking start date และห้ามเกิน server clock มากกว่า 5 นาที
- Income ต้องมี destination account และ income category; Expense ต้องมี source account และ expense category
- Network failure อาจเกิดหลัง server commit จึงยังสรุปไม่ได้ว่าไม่มี mutation; retry ด้วย key และ payload เดิมต้องได้ transaction ID เดิม
- การแก้ payload เป็น intent ใหม่และใช้ key ใหม่; หากผล intent เดิมยังไม่ทราบ ต้องตรวจผลเดิมก่อนเพื่อป้องกันการบันทึกซ้ำ
- หลังได้ account lock ต้องอ่าน state ล่าสุดและตรวจ active references, tracking date และ business rules ก่อนเขียน ตาม [ข้อตกลงร่วม](../README.md#ข้อตกลงร่วมของ-mutation-diagrams)
- Key เดิมกับ payload ต่างตอบ `409 IDEMPOTENCY_CONFLICT`
- Atomic claim ต้องเกิดก่อน Account lock; request พร้อมกันที่แพ้ claim รอเจ้าของ key จบแล้วอ่านผลด้วย statement ใหม่โดยไม่ทำ business mutation
- หาก business mutation ล้มเหลว ต้อง rollback ทั้ง Transaction และ idempotency claim เพื่อให้ retry สามารถจอง key ใหม่ได้
- API ไม่ตอบ success ก่อน database commit

## Postconditions และผลกระทบข้อมูล

- Income เพิ่ม derived account balance และ monthly income แต่ไม่กระทบ expense budget
- Expense ลด derived balance และเพิ่ม budget usage ของ category/month ที่เกี่ยวข้อง
- Opening balance, transfer และ adjustment ไม่เกี่ยวข้องกับ workflow นี้

## Acceptance Checklist

- [ ] Frontend และ API ใช้ validation rules เดียวกันโดย API เป็น source of truth
- [ ] Submit ซ้ำจาก lost response ไม่สร้าง transaction ซ้ำ
- [ ] Submit พร้อมกันด้วย key/payload เดียวกันได้ transaction ID เดียวกัน
- [ ] Validation/idempotency conflict ไม่เขียนข้อมูลบางส่วน
- [ ] Expense refresh balance, budget, Dashboard และ Reports อย่างสอดคล้องหลัง commit
- [ ] Expense validation error คงประเภท Expense และค่าฟอร์มเดิม
- [ ] Network retry ไม่ผ่านขั้นสร้าง key ใหม่ และส่ง payload เดิมทุกครั้ง
- [ ] บัญชีที่ถูก archive หรือเปลี่ยน tracking date ระหว่างรอ lock ถูกตรวจจาก state ล่าสุดก่อนสร้างรายการ
