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
    Start[User กดเพิ่มรายการ] --> Type{เลือกประเภท}
    Type -- Income --> IncomeFields[จำนวน บัญชีปลายทาง Income category วันที่ หมายเหตุ]
    Type -- Expense --> ExpenseFields[จำนวน บัญชีต้นทาง Expense category วันที่ หมายเหตุ]
    IncomeFields --> Defaults[แสดงบัญชีล่าสุดและหมวดที่ใช้บ่อย]
    ExpenseFields --> Defaults
    Defaults --> Validate{Frontend validation ผ่านหรือไม่}
    Validate -- ไม่ผ่าน --> FieldErrors[แสดง field errors และคงค่าฟอร์ม]
    FieldErrors --> Type
    Validate -- ผ่าน --> CreateKey[สร้าง Idempotency-Key ใหม่สำหรับ user intent]
    CreateKey --> Submit[ส่ง request]
    Submit --> Result{ผลลัพธ์}
    Result -- 422 --> ApiErrors[แสดง API fieldErrors และไม่เปลี่ยนข้อมูล]
    ApiErrors --> Type
    Result -- Network error --> Retry[คงฟอร์มและ retry ด้วย key เดิม]
    Retry --> Submit
    Result -- Success หรือ replay --> Refresh[ปิดฟอร์มและ refresh ledger-derived views]
    Refresh --> Negative{Expense ทำให้ balance ติดลบหรือไม่}
    Negative -- ใช่ --> Warning[แสดง warning โดยไม่ย้อนรายการ]
    Negative -- ไม่ใช่ --> Done([เสร็จสิ้น])
    Warning --> Done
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
            A->>D: Insert transaction + finalize replay metadata
            A->>D: COMMIT
            A-->>W: Success + transaction ID
        else Key มีอยู่แล้ว
            A->>D: Fresh SELECT committed request hash + response metadata
            A->>D: ROLLBACK read-only path
            A-->>W: Hash ตรง replay ผลเดิม; hash ต่างตอบ 409 IDEMPOTENCY_CONFLICT
        end
    end
    W->>A: Query balance, Dashboard, Budget หรือ Reports ที่ต้อง refresh
    A->>D: Aggregate non-deleted source-of-truth transactions
    D-->>A: Derived values
    A-->>W: Updated views
```

## กฎและ Error Paths

- Amount อยู่ระหว่าง ฿0.01 ถึง ฿999,999,999,999.99 และ API รับ `amountMinor` เป็น decimal string
- `occurred_at` ห้ามก่อน tracking start date และห้ามเกิน server clock มากกว่า 5 นาที
- Income ต้องมี destination account และ income category; Expense ต้องมี source account และ expense category
- Network failure หลัง server commit ต้อง retry ด้วย key เดิมและได้ transaction ID เดิม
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
