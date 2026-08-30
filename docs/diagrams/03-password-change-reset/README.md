# 03 — Password Change และ Reset

## วัตถุประสงค์

ครอบคลุมการเปลี่ยน password ขณะ Login และ recovery ผ่าน reset link ที่สร้างโดย server-side CLI โดยทุกเส้นทางยกเลิก session เดิม

**Requirements:** AUTH-09–11, AUTH-13–17

## Styled HTML

- [User Flow](diagram.html)
- [Change Password Sequence](change-password-sequence.html)
- [Reset Password Sequence](reset-password-sequence.html)

Technical sequence ถูกแยกเป็นสองไฟล์เพื่อคงลำดับ security mutation โดยไม่เกิน hard limit 12 messages ต่อ diagram

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Password ใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร
- Reset link ใช้ครั้งเดียวและหมดอายุภายใน 15 นาที

## User Flow

```mermaid
flowchart TD
    Start{User ยัง Login ได้หรือไม่}
    Start -- ได้ --> Settings[เปิด Settings]
    Settings --> ChangeForm[กรอก password ใหม่]
    ChangeForm --> ChangeValid{ข้อมูลถูกต้องหรือไม่}
    ChangeValid -- ไม่ถูกต้อง --> FormError[แสดง field error โดยไม่ล้างค่าที่จำเป็น]
    FormError --> ChangeForm
    ChangeValid -- ถูกต้อง --> ChangeAtomic[เปลี่ยน password และยกเลิกทุก session แบบ atomic]
    Start -- ไม่ได้ --> RunCLI[User สั่ง CLI สร้าง reset link]
    RunCLI --> RevokeOld[ยกเลิก reset token เดิม]
    RevokeOld --> ShowOnce[แสดง raw reset link ครั้งเดียว]
    ShowOnce --> OpenReset[เปิดหน้า Reset]
    OpenReset --> TokenValid{Token ถูกต้อง ยังไม่ใช้ และไม่หมดอายุหรือไม่}
    TokenValid -- ไม่ใช่ --> ResetError[แจ้ง link ใช้ไม่ได้]
    TokenValid -- ใช่ --> NewPassword[กรอก password ใหม่]
    NewPassword --> LengthValid{ยาวอย่างน้อย 8 ตัวอักษรหรือไม่}
    LengthValid -- ไม่ใช่ --> NewPassword
    LengthValid -- ใช่ --> ResetAtomic[ใช้ token เปลี่ยน password และยกเลิกทุก session แบบ atomic]
    ChangeAtomic --> LoginAgain[กลับ Login ใหม่]
    ResetAtomic --> LoginAgain
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    alt เปลี่ยน password จาก Settings
        U->>W: ส่ง new password จาก authenticated session
        W->>A: Change-password request
        A->>A: Authenticate session และ validate length
        A->>D: BEGIN
        A->>D: Update Argon2id password hash
        A->>D: Invalidate sessions ทั้งหมด
        A->>D: บันทึก security event
        A->>D: COMMIT หรือ ROLLBACK ทั้งหมด
    else Reset ผ่าน CLI link
        U->>A: สั่ง owner CLI สร้าง reset link
        A->>A: สุ่ม raw token อย่างน้อย 32 bytes
        A->>D: ยกเลิก token เดิมและเก็บ SHA-256 hash ใหม่
        A-->>U: แสดง raw link ครั้งเดียว ไม่นำเข้า log
        U->>W: เปิด link และส่ง password ใหม่
        W->>A: Reset request พร้อม raw token
        A->>D: BEGIN และ lookup SHA-256 token hash
        A->>A: ตรวจ single-use, 15-minute expiry และ password length
        A->>D: Mark token used + update password hash
        A->>D: Invalidate sessions ทั้งหมด + security event
        A->>D: COMMIT หรือ ROLLBACK ทั้งหมด
    end
    A-->>W: Success แล้วบังคับ Login ใหม่
```

## Error และ Security Paths

- CLI ห้ามรับ password ผ่าน command argument
- Reset token ใหม่ทำให้ token เดิมที่ยังไม่ใช้หมดสภาพทันที
- Invalid, used หรือ expired token ต้องไม่เปลี่ยน password หรือ session state
- Transaction failure ต้อง rollback token use, password update และ session invalidation พร้อมกัน
- Raw password, token และ hash ห้ามปรากฏใน application/CI logs

## Postconditions

- Password hash ใหม่ถูกเก็บด้วย Argon2id
- Reset token ที่ใช้แล้วใช้ซ้ำไม่ได้
- Session เดิมทั้งหมดใช้ต่อไม่ได้ และ User ต้อง Login ใหม่

## Acceptance Checklist

- [ ] Password 7 ตัวอักษรถูกปฏิเสธ และ 8 ตัวอักษรผ่าน boundary validation
- [ ] Reset link ใหม่ทำให้ link เดิมใช้ไม่ได้
- [ ] Used/expired token ไม่สร้าง partial update
- [ ] ทั้ง Change และ Reset ยกเลิก session เดิมทุกตัว
