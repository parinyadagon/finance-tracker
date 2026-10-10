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
    Settings[User ที่ Login แล้วเปิด Settings] --> OpenDialog[กดเปลี่ยนรหัสผ่าน เปิด Dialog]
    OpenDialog --> ChangeForm[กรอก password ใหม่ใน Dialog]
    ChangeForm -- ปิด X / Escape เมื่อไม่ pending --> ClearDraft[ล้าง password กลับ Settings]
    ClearDraft --> Settings
    ChangeForm --> ChangeValid{ข้อมูลถูกต้องหรือไม่}
    ChangeValid -- ไม่ถูกต้อง --> FormError[แสดง field error โดยไม่ล้างค่าที่จำเป็น]
    FormError --> ChangeForm
    ChangeValid -- ถูกต้อง --> Pending[ล็อก fields และการปิด Dialog]
    Pending --> ChangeAtomic[เปลี่ยน password และยกเลิกทุก session แบบ atomic]
    ChangeAtomic --> Result{ผลลัพธ์}
    Result -- COMMIT สำเร็จ --> LoginAgain[ล้าง cookie แล้วกลับ Login ใหม่]
    Result -- Error --> Failure[คง Dialog เปิด แจ้ง safe error / Network ยังไม่ทราบผล]
    Failure --> ChangeForm
    Result -- Session ใช้ไม่ได้ --> LoginAgain
```

## Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: เปิด Dialog จาก Settings และส่ง new password
    W->>A: Change-password request
    A->>A: Validate 12–128 ตัวอักษรตาม contract เดิม
    A->>D: Precheck active session โดยไม่ lock หรือ touch last_seen_at
    alt Precheck ไม่ผ่าน
        A->>D: บันทึก safe failure event โดยไม่เปลี่ยน password/session
        A-->>W: Inactive คืน Unauthenticated; storage failure คืน safe error
    else Precheck ผ่าน
        A->>A: Hash ด้วย Argon2id นอก transaction
        A->>D: BEGIN และอ่าน session owner โดยไม่ lock เพื่อเลือก user
        A->>D: Lock user ด้วย FOR NO KEY UPDATE ก่อน lock session ของ owner นั้น
        A->>D: Statement ใหม่ตรวจ ownership และ active session หลังได้ทั้งสอง locks
        alt Session หาย ถูก revoke หรือหมดอายุระหว่างรอ
            A->>D: บันทึก failure event ที่ไม่มี user แล้ว COMMIT โดยไม่เปลี่ยน password
            A-->>W: Unauthenticated ล้าง cookie แล้วกลับ Login
        else Session ยังใช้ได้
            A->>D: Update Argon2id password hash
            A->>D: Invalidate sessions ทั้งหมดของ user และบันทึก security event
            alt Write หรือ commit failure
                A->>D: ROLLBACK ทั้งหมด
                A-->>W: Safe error ไม่แจ้ง success
            else ทุก write สำเร็จ
                A->>D: COMMIT สำเร็จ
                A-->>W: Success ล้าง cookie แล้วบังคับ Login ใหม่
            end
        end
    end
```

## พฤติกรรม Dialog ที่ implement แล้ว

- Settings แสดงคำอธิบายและปุ่มเปิด Dialog; Container ของฟอร์มยัง mounted เมื่อปิด
- ปิดด้วย X, Escape หรือปุ่มปิดล้าง password และคืน focus ไปปุ่มเปิด; คลิก backdrop ไม่ปิด เมื่อเริ่มกรอกใหม่ล้าง field errors
- ระหว่าง submit ล็อก fields และการปิด; failure คง Dialog พร้อม draft ส่วนคำเตือนผลไม่แน่ชัดคงอยู่ทั้งบน Settings เมื่อปิดและเมื่อเปิดอีกครั้ง
- สำเร็จแจ้ง browser session reset ก่อนกลับ Login ตาม flow เดิม; ไม่เพิ่ม API, recovery หรือ password persistence
- รูปแบบ responsive และผลตรวจจริงดู [UI validation](../../ui-foundation-validation.md)

## Error และ Security Paths

- User ที่ไม่มี valid session ไม่มีเส้นทางเปลี่ยนหรือกู้ password ใน MVP
- Validation failure ต้องไม่เปลี่ยน password หรือ session state
- หลัง validation ผ่าน ต้องตรวจ active session ก่อน Hash โดยไม่ touch `last_seen_at`; token ปลอม ถูก revoke หรือหมดอายุต้องไม่ใช้ Argon2
- Precheck เป็น admission เท่านั้น Session ที่ผ่านอาจหมดอายุหรือถูก revoke ระหว่าง hashing จึงยังต้องตรวจซ้ำใน mutation transaction
- Validation, precheck และ hashing failure ใช้ safe failure recording เดิม หากบันทึกไม่ได้คืน storage error ไม่เปลี่ยนเป็น success หรือ unauthenticated
- Transaction failure ต้อง rollback password update, session invalidation และ security event พร้อมกัน
- Raw password และ hash ห้ามปรากฏใน application/CI logs
- User lock ใช้ protocol เดียวกับ Login และต้องมาก่อน session lock สองคำขอจาก user เดียวกันจึงไม่ถือ session คนละแถวขณะรอ user
- ตรวจเวลา session ด้วย statement ใหม่หลังรอ user และ session locks ทั้งหมด ไม่ใช้ authentication decision หรือเวลาที่อ่านก่อนรอ

## Postconditions

- Password hash ใหม่ถูกเก็บด้วย Argon2id
- Session เดิมทั้งหมดใช้ต่อไม่ได้ และ User ต้อง Login ใหม่

## Acceptance Checklist

- [ ] Password 11 ตัวอักษรถูกปฏิเสธ, 12 และ 128 ตัวอักษรผ่าน และ 129 ตัวอักษรถูกปฏิเสธ
- [ ] Unicode และช่องว่างผ่าน validation ภายในช่วงความยาวที่กำหนด
- [ ] Validation หรือ transaction failure ไม่สร้าง partial update
- [ ] Change password สำเร็จยกเลิก session เดิมทุกตัวและบังคับ Login ใหม่
- [ ] Token ปลอม ถูก revoke หรือหมดอายุแบบ explicit/absolute/idle พร้อม password ที่ valid ถูกปฏิเสธโดยไม่เรียก hasher
- [ ] Precheck ไม่ต่ออายุ session และ validation/storage/hash failure รักษา error, cookies และ safe event ตาม contract เดิม
- [ ] Change Password พร้อมกันจาก session เดียวหรือคนละ session ของ user เดียวกันได้หนึ่ง success และหนึ่ง unauthenticated โดยไม่มี deadlock
- [ ] Session ที่ถูก revoke หรือหมดอายุระหว่างรอ user/session lock ไม่เปลี่ยน password และบันทึก safe failure event
- [ ] ไม่มีหน้า endpoint, token table หรือ CLI สำหรับ password reset/recovery
- [ ] Rollback ไม่ผ่านเส้นทาง Success; network error ไม่ยืนยันว่า server ไม่ได้ commit

- [ ] ปิด Dialog แล้ว password ว่าง เมื่อเปิดใหม่; unknown-outcome warning ยังอยู่ และพิมพ์ใหม่ล้าง field error
- [ ] ขณะ submit ปิดหรือส่งซ้ำไม่ได้; keyboard/focus trap และ focus return ทำงานทั้ง Mobile/Desktop
