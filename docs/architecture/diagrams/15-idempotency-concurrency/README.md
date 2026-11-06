# 15 — Idempotency และ Concurrency

Category lifecycle ของ FT-19A ใช้ version conflict และอ่าน latest state เมื่อ outcome ไม่แน่ชัด ไม่มี idempotency receipt สำหรับ Create/Edit/Archive/Unarchive/Delete การ claim active name ใช้ owner/type advisory partition ก่อน Category row ส่วน financial writers คง Account → Category → Transaction และ lifecycle ไม่ล็อกย้อนกลับ ราย contract/หลักฐานอยู่ใน [FT-19A validation](../../../product/ft-19a-validation.md)


## วัตถุประสงค์

อธิบายการป้องกัน duplicate mutation จาก network retry, การป้องกัน lost update ระหว่างหลายอุปกรณ์ และการ serialize mutation ที่กระทบ account balance

**Requirements:** TXN-21–24, CON-01–08, VAL-06, VAL-10

## Styled HTML

- [Atomic Idempotency Claim, Lost Response and Retry](idempotency-retry-sequence.html)
- [Idempotency Conflict and Rollback](idempotency-conflict-rollback-sequence.html)
- [Optimistic Locking](optimistic-locking-sequence.html)
- [Account Lock Ordering](account-lock-ordering-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Idempotency ใช้กับ Create Income, Expense, Transfer และ Reconciliation
- Mutable aggregate มี `version` เริ่มต้นที่ 1; Update/Delete ส่ง version ล่าสุด

## Idempotency: Atomic Claim, Lost Response และ Retry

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
    A->>D: BEGIN READ COMMITTED + INSERT claim ON CONFLICT DO NOTHING
    D-->>A: Claim owner
    A->>D: Lock Accounts + business mutation + finalize replay metadata
    A->>D: COMMIT
    A--xW: Response สูญหายหลัง commit
    W-->>U: แสดง network error แต่คงฟอร์ม
    U->>W: Retry intent เดิม
    W->>A: Mutation + key เดิม + payload เดิม
    A->>D: BEGIN + atomic claim attempt
    D-->>A: Claim lost เพราะ key เดิม commit แล้ว
    A->>D: Fresh SELECT request hash และ response metadata
    A->>D: ROLLBACK read-only path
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
    A->>D: BEGIN + atomic claim attempt
    D-->>A: Claim lost; รอเจ้าของ key commit
    A->>D: Fresh SELECT scope และ request hash
    D-->>A: Existing hash ไม่ตรง
    A->>D: ROLLBACK read-only path
    A-->>W: 409 IDEMPOTENCY_CONFLICT โดยไม่เขียนข้อมูล

    W->>A: New key + valid payload
    A->>D: BEGIN + atomic claim
    D-->>A: Business constraint ล้มเหลว
    A->>D: ROLLBACK ทั้ง mutation และ claim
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
- ใช้ `INSERT ... ON CONFLICT DO NOTHING` จอง key แบบ atomic ก่อน Account locks; ห้ามใช้ `SELECT` แล้วค่อย `INSERT`
- Request ที่แพ้ claim ต้องรอ transaction เจ้าของ key จบ แล้วใช้ statement ใหม่ภายใต้ `READ COMMITTED` อ่าน committed record เพื่อ replay หรือคืน `409 IDEMPOTENCY_CONFLICT`
- Idempotency claim, replay metadata และ business mutation commit/rollback พร้อมกันและเก็บอย่างน้อย 24 ชั่วโมง; MVP ไม่ต้องมี `in_progress` state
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
- [ ] Concurrent first requests ด้วย same key/same payload มี business mutation ครั้งเดียวและผู้แพ้ replay ผลที่ commit แล้ว
- [ ] Same key/different payload ได้ `409 IDEMPOTENCY_CONFLICT`
- [ ] Failed mutation ไม่ทิ้ง idempotency record ที่ทำให้ retry ผิดพลาด
- [ ] Stale version ได้ `409 RESOURCE_CONFLICT` และค่าฟอร์มไม่หาย
- [ ] Transfer สวนทางและ account-moving edits ไม่เกิด deadlock
