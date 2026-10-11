# 10 — Delete และ Undo

## วัตถุประสงค์

ลบ transaction แบบ soft delete ให้ตัวเลขเปลี่ยนทันที เปิด Undo 10 วินาที และลบถาวรด้วย background cleanup หลังหมดเวลา

**Requirements:** TXN-09–10, TXN-25–28, CON-01–05, CON-07–08, VAL-10

## Styled HTML

- [Delete / Undo Lifecycle](diagram.html)
- [Delete Sequence](delete-sequence.html)
- [Undo และ Cleanup Sequence](undo-cleanup-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`, `Background Job`
- Client มี transaction representation และ `version` ล่าสุด
- Transfer ถูกลบ/กู้คืนเป็น logical transaction เดียว

## Lifecycle State

```mermaid
stateDiagram-v2
    state "Active" as Active
    state "Soft-deleted: Undo ได้" as Undoable
    state "Soft-deleted: หมดเวลา" as Expired
    state "Purged ถาวร" as Purged

    [*] --> Active
    Active --> Undoable: Confirm delete และ commit
    Undoable --> Active: Undo ภายใน 10 วินาที
    Undoable --> Expired: ถึง undo_expires_at
    Expired --> Expired: Undo ตอบ 410 UNDO_EXPIRED
    Expired --> Purged: Background cleanup
    Purged --> Purged: token ผ่าน validation ตอบ 410 UNDO_EXPIRED
    Purged --> [*]
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL
    participant J as Background Job

    U->>W: กด Delete
    W-->>U: แสดง confirmation พร้อมรายการและจำนวนเงิน
    U->>W: ยืนยัน
    W->>A: Delete request + version
    A->>A: Authenticate และตรวจ DTO
    A->>D: BEGIN READ COMMITTED และอ่าน account IDs เพื่อวางแผน locks
    A->>D: Lock affected accounts ตามลำดับ แล้ว fresh read transaction/version
    Note over A,D: หาก version/account set เปลี่ยนให้ ROLLBACK และตอบ 409
    alt Version ไม่ตรง
        A->>D: ROLLBACK
        A-->>W: 409 RESOURCE_CONFLICT + currentVersion + latest representation
    else Version ตรง
        A->>A: สุ่ม undo token และคำนวณ hash
        A->>D: ตั้ง deleted_at, undo_expires_at, undo_token_hash แบบตรวจ version และเพิ่ม version
        Note over A,D: ไม่ match version หรือ write failure ให้ ROLLBACK และตอบ conflict/error
        A->>D: COMMIT
        A-->>W: undoToken + undoExpiresAt
        W-->>U: ตัดรายการ/ตัวเลขออกทันทีและแสดง Undo 10 วินาที
        Note over W: Invalidate read admission; fresh browser read ที่ stamp ตรงจึง retire client deleted IDs
    end

    opt User กด Undo
        W->>A: Undo request พร้อม raw token
        A->>A: Authenticate และ validate token รูปแบบไม่ผ่านตอบ 422
        A->>D: BEGIN READ COMMITTED + lookup user-scoped token เพื่อหา account IDs
        A->>D: Lock affected accounts แล้ว fresh read token, delete state และ expiry
        Note over A,D: Lookup ไม่พบตอบ 410 / ตรวจ capability จาก state ล่าสุดหลังรอ lock
        alt พบ Undo และยังไม่หมดอายุ
            A->>D: Conditional restore token/delete state/version ปัจจุบัน และเพิ่ม version
            A->>D: COMMIT
            A-->>W: Restored transaction
        else ไม่พบ Undo ที่ยังใช้งานได้
            A->>D: ROLLBACK
            A-->>W: 410 UNDO_EXPIRED ก่อนหรือหลัง cleanup
        end
    end

    J->>D: Conditional cleanup เฉพาะ row ที่ยัง soft-deleted และหมด Undo window
    D-->>J: Hard-delete transaction และ undo metadata
```

## กฎและ Error Paths

- Client read-admission/retirement ของ REF-05 อยู่ใน [protocol และผลตรวจ](../../ref-05-validation.md). Explicit refresh รวม 410/404 recovery ต้องเริ่ม fresh browser read; expiry อย่างเดียวไม่ retire IDs. Client IDs นี้เป็น memory protection แยกจาก database cleanup ที่ไม่เก็บ tombstone.
- หลัง Delete commit รายการมี `deleted_at` และถูกตัดออกจาก balance, budget, Dashboard, Reports และ list ทันที
- Undo token raw ส่งให้ client; PostgreSQL เก็บเฉพาะ hash
- Delete ส่ง version ล่าสุดและตรวจ optimistic lock; Undo ส่ง raw token ให้ API ตรวจเทียบ hash พร้อม account lock โดยไม่ต้องส่ง version จาก client
- Transfer ต้องย้อนหรือคืนผลทั้งสองบัญชีพร้อมกันภายใต้ ordered locks
- Token ที่ไม่ผ่าน request validation ตอบ `422 VALIDATION_ERROR`; token ที่ผ่าน validation แต่ไม่พบ Undo ที่ใช้งานได้ตอบ `410 UNDO_EXPIRED` โดยไม่แยก expired, purged, already-used, unknown หรือ token ของ User อื่น
- Cleanup ไม่เก็บ tombstone; `410 UNDO_EXPIRED` หมายถึง Undo capability นี้ใช้ไม่ได้แล้ว ไม่ใช่การยืนยันว่า token เคยมีอยู่
- ไม่มี Trash หรือ audit-history UI และ User restore หลังหมดเวลาไม่ได้
- Undo ไม่ใช้ version จาก client แต่ conditional restore ต้องตรวจ token, delete state, expiry และ version ปัจจุบันแบบ atomic; หากไม่ match ให้ ROLLBACK และตอบ 410 โดยไม่คืนรายการซ้ำ
- Cleanup ต้องตรวจ delete state และ expiry ตอนลบจริงด้วย เพื่อไม่ purge row ที่ Undo สำเร็จแล้ว
- ทุก write failure ก่อน commit ต้อง rollback; ไม่ตอบ success หรือ refresh จาก failure path

## Postconditions และผลกระทบข้อมูล

- Soft-deleted transaction ไม่เป็น source of truth สำหรับ derived views
- Undo success คืน transaction และผลกระทบทั้งหมด
- Cleanup ลบ record และ token metadata ถาวรหลัง Undo window โดยไม่เปลี่ยน error contract ของ token เดิม

## Acceptance Checklist

- [ ] Confirmation แสดงรายการและจำนวนเงินชัดเจน
- [ ] ตัวเลขทุกหน้าเปลี่ยนหลัง Delete commit โดยไม่รอ cleanup
- [ ] Undo ภายใน 10 วินาทีคืนรายการครบถ้วน
- [ ] Token ที่ไม่ผ่าน validation ได้ `422 VALIDATION_ERROR`
- [ ] Token ที่ไม่มี Undo ใช้งานได้ตอบ `410 UNDO_EXPIRED` เหมือนกันทั้งก่อนและหลัง cleanup
- [ ] Transfer delete/undo เป็น atomic logical transaction
- [ ] Delete ที่อ่าน account IDs ก่อนรอ lock ต้องตรวจ transaction/version ซ้ำหลังได้ lock
- [ ] Undo ซ้ำพร้อมกันสำเร็จเพียงครั้งเดียว อีก request ได้ 410
- [ ] Undo ที่รอ lock จนหมดอายุได้ 410 และ cleanup ไม่ลบ row ที่ restore สำเร็จแล้ว
