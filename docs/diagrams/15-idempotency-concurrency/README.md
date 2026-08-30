# 15 — Idempotency และ Concurrency

## วัตถุประสงค์

อธิบายการป้องกัน duplicate mutation จาก network retry, การป้องกัน lost update ระหว่างหลายอุปกรณ์ และการ serialize mutation ที่กระทบ account balance

**Requirements:** TXN-21–24, CON-01–08, VAL-06, VAL-10

## Styled HTML

- [Idempotency Lost Response and Retry](idempotency-retry-sequence.html)
- [Idempotency Conflict and Rollback](idempotency-conflict-rollback-sequence.html)
- [Optimistic Locking](optimistic-locking-sequence.html)
- [Account Lock Ordering](account-lock-ordering-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Idempotency ใช้กับ Create Income, Expense, Transfer และ Reconciliation
- Mutable aggregate มี `version` เริ่มต้นที่ 1; Update/Delete ส่ง version ล่าสุด

## Idempotency: Lost Response และ Retry

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: Submit user intent ครั้งแรก
    W->>W: สร้าง key ใหม่ 16–128 ตัวอักษร
    W->>A: Mutation + key + payload
    A->>A: คำนวณ request hash และ scope user + operation + key
    A->>D: BEGIN
    A->>D: Insert business mutation และ idempotency record
    A->>D: COMMIT
    A--xW: Response สูญหายหลัง commit
    W-->>U: แสดง network error แต่คงฟอร์ม
    U->>W: Retry intent เดิม
    W->>A: Mutation + key เดิม + payload เดิม
    A->>D: Lookup idempotency record
    D-->>A: request hash และ response metadata เดิม
    A-->>W: Replay ผลลัพธ์เดิม ไม่มี side effect ใหม่
    W-->>U: Success ด้วย resource ID เดิม
```

## Idempotency: Payload Conflict และ Rollback

```mermaid
sequenceDiagram
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    W->>A: key เดิม แต่ payload ต่าง
    A->>D: Lookup scope และ request hash
    D-->>A: Existing hash ไม่ตรง
    A-->>W: 409 IDEMPOTENCY_CONFLICT โดยไม่เขียนข้อมูล

    W->>A: New key + valid payload
    A->>D: BEGIN business mutation + idempotency record
    D-->>A: Business constraint ล้มเหลว
    A->>D: ROLLBACK ทั้ง mutation และ record
    A-->>W: Error พร้อม request ID
```

## Optimistic Locking: สองอุปกรณ์

```mermaid
sequenceDiagram
    actor U as User
    participant W1 as Next.js Web Device A
    participant W2 as Next.js Web Device B
    participant A as Go API
    participant D as PostgreSQL

    W1->>A: Read resource
    W2->>A: Read resource
    A-->>W1: version 3
    A-->>W2: version 3
    W1->>A: Update + version 3
    A->>D: Atomic update WHERE version = 3 และ set version = 4
    D-->>A: Updated
    A-->>W1: Success version 4
    W2->>A: Update + version 3
    A->>D: Atomic update WHERE version = 3
    D-->>A: No row matched
    A-->>W2: 409 RESOURCE_CONFLICT + version 4 + latest representation
    W2-->>U: คงค่าฟอร์มและให้โหลดข้อมูลล่าสุดก่อนตัดสินใจใหม่
```

## Account Lock Ordering

```mermaid
sequenceDiagram
    participant W1 as Next.js Web Command A
    participant W2 as Next.js Web Command B
    participant A as Go API
    participant D as PostgreSQL

    W1->>A: Mutation กระทบ Account B และ A
    W2->>A: Mutation กระทบ Account A และ B
    A->>D: Command A BEGIN และ lock A ก่อน B
    A->>D: Command B BEGIN และรอ lock A
    A->>D: Command A write แล้ว COMMIT ปลด A/B
    A->>D: Command B ได้ lock A แล้ว lock B
    A->>D: Command B write แล้ว COMMIT
    Note over A,D: ทุก command เรียง account_id จากน้อยไปมาก จึงไม่ circular wait
```

## Invariants และ Error Paths

- Client สร้าง key ใหม่ต่อ user intent และใช้ keyเดิมเฉพาะ retry intent เดิม
- Idempotency record กับ business mutation commit/rollback พร้อมกันและเก็บอย่างน้อย 24 ชั่วโมง
- Idempotency ไม่แทน database constraints, transaction isolation หรือ account locks
- Version conflict ไม่เขียนข้อมูลและต้องคืน currentVersion กับ latest readable representation
- Create/Update/Delete/Undo/Reconciliation ใช้ account lock กลไกเดียวกัน
- Multi-account mutation ล็อกทุก affected account ตาม `account_id` จากน้อยไปมาก

## Postconditions

- Retry หลัง lost response มี business side effect เพียงครั้งเดียว
- Concurrent stale update ไม่เขียนทับ update ที่ commit ก่อน
- Balance mutations ในบัญชีเดียวกันให้ผลเทียบเท่าการประมวลผลทีละคำสั่งในลำดับหนึ่ง

## Acceptance Checklist

- [ ] Same key/same payload คืนผลเดิม
- [ ] Same key/different payload ได้ `409 IDEMPOTENCY_CONFLICT`
- [ ] Failed mutation ไม่ทิ้ง idempotency record ที่ทำให้ retry ผิดพลาด
- [ ] Stale version ได้ `409 RESOURCE_CONFLICT` และค่าฟอร์มไม่หาย
- [ ] Transfer สวนทางและ account-moving edits ไม่เกิด deadlock
