# 03 — Password Change

## วัตถุประสงค์

ครอบคลุมการเปลี่ยน password ขณะ Login โดยยกเลิก session เดิมทั้งหมดหลังเปลี่ยนสำเร็จ MVP ไม่มี password reset หรือ recovery ทุกช่องทาง

**Requirements:** AUTH-09–10, AUTH-13–15, AUTH-19

## Styled HTML

- [User Flow](diagram.html)
- [Change Password Sequence](change-password-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- User ต้องมี authenticated session
- Password ใหม่ต้องยาว 12–128 ตัวอักษรและรองรับ Unicode/ช่องว่าง

## User Flow

```mermaid
flowchart TD
    Settings[User ที่ Login แล้วเปิด Settings] --> ChangeForm[กรอก password ใหม่]
    ChangeForm --> ChangeValid{ข้อมูลถูกต้องหรือไม่}
    ChangeValid -- ไม่ถูกต้อง --> FormError[แสดง field error โดยไม่ล้างค่าที่จำเป็น]
    FormError --> ChangeForm
    ChangeValid -- ถูกต้อง --> ChangeAtomic[เปลี่ยน password และยกเลิกทุก session แบบ atomic]
    ChangeAtomic --> Result{ผลลัพธ์}
    Result -- COMMIT สำเร็จ --> LoginAgain[ล้าง cookie แล้วกลับ Login ใหม่]
    Result -- Error --> Failure[Write failure ให้ ROLLBACK / Network ยังไม่ทราบผล]
    Result -- Session ใช้ไม่ได้ --> LoginAgain
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: ส่ง new password จาก authenticated session
    W->>A: Change-password request
    A->>A: Authenticate session และ validate 12–128 ตัวอักษร
    A->>D: BEGIN
    A->>D: Update Argon2id password hash
    A->>D: Invalidate sessions ทั้งหมด
    A->>D: บันทึก security event
    alt Write หรือ commit failure
        A->>D: ROLLBACK ทั้งหมด
        A-->>W: Safe error ไม่แจ้ง success
    else ทุก write สำเร็จ
        A->>D: COMMIT สำเร็จ
        A-->>W: Success ล้าง cookie แล้วบังคับ Login ใหม่
    end
```

## Error และ Security Paths

- User ที่ไม่มี valid session ไม่มีเส้นทางเปลี่ยนหรือกู้ password ใน MVP
- Validation failure ต้องไม่เปลี่ยน password หรือ session state
- Transaction failure ต้อง rollback password update, session invalidation และ security event พร้อมกัน
- Raw password และ hash ห้ามปรากฏใน application/CI logs

## Postconditions

- Password hash ใหม่ถูกเก็บด้วย Argon2id
- Session เดิมทั้งหมดใช้ต่อไม่ได้ และ User ต้อง Login ใหม่

## Acceptance Checklist

- [ ] Password 11 ตัวอักษรถูกปฏิเสธ, 12 และ 128 ตัวอักษรผ่าน และ 129 ตัวอักษรถูกปฏิเสธ
- [ ] Unicode และช่องว่างผ่าน validation ภายในช่วงความยาวที่กำหนด
- [ ] Validation หรือ transaction failure ไม่สร้าง partial update
- [ ] Change password สำเร็จยกเลิก session เดิมทุกตัวและบังคับ Login ใหม่
- [ ] ไม่มีหน้า endpoint, token table หรือ CLI สำหรับ password reset/recovery
- [ ] Rollback ไม่ผ่านเส้นทาง Success; network error ไม่ยืนยันว่า server ไม่ได้ commit
