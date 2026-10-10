# 02 — Registration, Authentication และ Session

## วัตถุประสงค์

อธิบาย Sign Up, Login ด้วย email หรือ username, rate limiting, การสร้าง server-side session, การตรวจอายุ session และ Logout โดยไม่เปิดเผย credentials

**Requirements:** AUTH-01–08, AUTH-11–20, ONB-01–02

## Styled HTML

- [User Flow](diagram.html)
- [Registration Session Creation Sequence](registration-session-creation-sequence.html)
- [Rate-limit Gate Sequence](login-rate-limit-sequence.html)
- [Login Session Creation Sequence](login-session-creation-sequence.html)
- [Session Lifecycle Sequence](session-lifecycle-sequence.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Public Sign Up ควบคุมด้วย environment setting และไม่มี email verification หรือ password recovery ใน MVP
- Username/email ต้อง unique ตาม normalization rules และ password hash ใช้ Argon2id
- Production ใช้ HTTPS และ cookie ที่ตั้ง `Secure`, `HttpOnly` และ `SameSite=Strict`

## User Flow

```mermaid
flowchart TD
    Start{มีบัญชีผู้ใช้แล้วหรือยัง}
    Start -- ยังไม่มี --> Enabled{Sign Up เปิดอยู่หรือไม่}
    Enabled -- ไม่เปิด --> Unavailable[แจ้งว่ายังลงทะเบียนไม่ได้]
    Unavailable --> LoginPage
    Enabled -- เปิด --> Signup[กรอก username, email, password และ confirm password]
    Signup --> SignupLimited{เกิน Sign Up rate limit ตาม IP หรือไม่}
    SignupLimited -- ใช่ --> SignupError[ปฏิเสธแบบไม่สร้าง user]
    SignupLimited -- ไม่ใช่ --> SignupValid{Validation และ uniqueness ผ่านหรือไม่}
    SignupValid -- ไม่ผ่าน --> FieldErrors[แสดง fieldErrors ของ field ที่ผิด]
    FieldErrors --> Signup
    SignupValid -- ผ่าน --> CreateUserSession[สร้าง user และ session แบบ atomic]
    CreateUserSession --> Onboarding[ส่ง secure cookie และเปิด Onboarding]
    Start -- มีแล้ว --> LoginPage[เปิดหน้า Login]
    LoginPage --> Submit[กรอก email หรือ username และ password]
    Submit --> Limited{เกิน rate limit หรือไม่}
    Limited -- ใช่ --> Delayed[ตอบข้อความกลางและ progressive delay]
    Delayed --> Submit
    Limited -- ไม่ใช่ --> Valid{Credentials ถูกต้องหรือไม่}
    Valid -- ไม่ใช่ --> RecordFailure[บันทึก login failure โดยไม่ log credentials]
    RecordFailure --> GenericError[แสดงข้อความกลาง]
    GenericError --> Submit
    Valid -- ใช่ --> CreateSession[Rotate และสร้าง server-side session]
    CreateSession --> ProtectedPage[ส่ง secure cookie และเปิดหน้าที่เหมาะสม]
    ProtectedPage --> SessionValid{Session ยังไม่เกิน idle หรือ absolute lifetime}
    SessionValid -- ใช่ --> ProtectedPage
    SessionValid -- ไม่ใช่ --> Invalidate[ยกเลิก session]
    Invalidate --> LoginPage
    ProtectedPage --> Logout[User กด Logout]
    Logout --> Invalidate
```

## Sign Up Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: ส่ง username, email, password และ confirm password
    W->>W: ตรวจ confirm password และ validation ฝั่ง UI
    W->>A: Sign Up request + request metadata
    A->>A: ตรวจว่า Sign Up เปิดและ rate limit ตาม IP
    A->>A: Normalize username/email และ validate password
    A->>D: BEGIN และตรวจ uniqueness
    alt ข้อมูลซ้ำหรือ mutation ล้มเหลว
        D-->>A: conflict/error แล้ว ROLLBACK
        A->>D: บันทึก Sign Up failure event ที่ไม่มี credentials
        A-->>W: field error หรือ safe error โดยไม่มี user/session บางส่วน
    else สำเร็จ
        A->>D: Insert user ด้วย Argon2id password hash
        A->>D: Insert SHA-256 session-token hash และ success event แล้ว COMMIT
        A-->>W: Set Secure HttpOnly SameSite=Strict cookie
        W-->>U: เปิด Onboarding
    end
```

## Login และ Session Technical Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js Web
    participant A as Go API
    participant D as PostgreSQL

    U->>W: ส่ง email หรือ username และ password
    W->>A: Login request + request metadata
    A->>D: ตรวจ rate-limit state แยกตาม IP และบัญชี
    alt เกิน rate limit
        D-->>A: limited
        A->>D: บันทึก rate-limit security event โดยไม่ log credentials
        A-->>W: [Error] generic response + progressive delay
    else ยังร้องขอได้
        A->>D: อ่าน user password hash จาก normalized identifier
        A->>A: Verify ด้วย Argon2id
        alt Credentials ไม่ถูกต้อง
            A->>D: บันทึก security event และ login failure
            A-->>W: [Error] generic login failure
        else Credentials ถูกต้อง
            A->>A: สุ่ม Session ID อย่างน้อย 32 bytes
            A->>D: BEGIN แล้ว lock user ด้วย FOR NO KEY UPDATE และอ่าน hash ปัจจุบัน
            alt Hash เปลี่ยนหลัง Verify
                A->>D: ROLLBACK โดยไม่ rotate หรือสร้าง session
                A->>D: บันทึก failure event และ finalize reservations เป็น failure
                A-->>W: [Error] generic login failure + progressive delay
            else Hash ยังตรงกับที่ Verify
                A->>D: Rotate session เก็บ SHA-256 hash, expiry state และ success event
                A->>D: Finalize reservations เป็น success แล้ว COMMIT
                A-->>W: Set Secure HttpOnly SameSite=Strict cookie
                W->>A: ตรวจว่ามีบัญชีการเงินของ User หรือยัง
                W-->>U: ไม่มีบัญชีการเงินเปิด Onboarding / มีแล้วเปิด Dashboard
            end
        end
    end

    U->>W: เปิด authenticated page
    W->>A: Request พร้อม session cookie
    A->>D: Lookup token hash และตรวจ idle/absolute expiry
    alt Session valid
        A->>D: อัปเดต last_seen_at ตาม policy
        A-->>W: Protected response
    else Session หมดอายุหรือถูกยกเลิก
        A-->>W: [Error] unauthenticated
        W-->>U: กลับหน้า Login
    end

    U->>W: Logout
    W->>A: Logout request
    A->>D: ยกเลิก session ปัจจุบัน
    A-->>W: Clear cookie
```

## Error และ Security Paths

- Sign Up ที่ถูกปิดหรือเกิน rate limit ต้องไม่สร้าง user/session บางส่วน
- Sign Up แจ้ง email/username ซ้ำเป็น field error แต่ Login error ใช้ข้อความเดียวกันเมื่อ identifier ไม่มีอยู่หรือ password ผิด
- Login rate limit ตรวจแยกตาม IP และบัญชี ไม่พึ่งเฉพาะคู่ IP+identifier; Sign Up ตรวจแยกตาม IP
- Sign Up/Login success, failure และ rate-limit rejection ต้องบันทึก security event โดยไม่ log credentials
- Database เก็บเฉพาะ session-token hash; raw token อยู่ใน cookie เท่าที่จำเป็น
- Password, password hash, session ID และ cookie ห้ามปรากฏใน logs
- Email ยังไม่ verified และห้ามใช้เป็นหลักฐานยืนยันตัวตน
- ไม่มี password reset/recovery ใน MVP; การเปลี่ยน password จะยกเลิกทุก session ตาม workflow 03
- Hash ที่ verify แล้วหมดสิทธิ์เมื่อ Change Password commit ก่อน Login ได้ user lock ต้องใช้ generic failure เดียวกับ credentials ที่ผิด และไม่ rotate presented token แม้เป็นของผู้ใช้อื่น
- Login ถือ user lock จน commit แต่ไม่ทำ Argon2id ระหว่างถือ lock หาก Login commit ก่อน Change Password session ที่เพิ่งสร้างจะถูก revoke พร้อม sessions อื่น

## Postconditions

- Sign Up success: มี user และ session ที่ commit พร้อมกันก่อนส่ง cookie แล้วเปิด Onboarding
- Login success: มี session ที่ตรวจ idle timeout 7 วันและ absolute lifetime 30 วัน
- Failure: ไม่มี session ใหม่และมีเฉพาะ security metadata ที่ไม่เปิดเผย credentials
- Logout/expiry: session ใช้ต่อไม่ได้ทันที แม้ record จะรอ background cleanup

## Acceptance Checklist

- [x] Sign Up ตรวจ environment toggle, rate limit, validation และ uniqueness ก่อนสร้าง user
- [x] Sign Up success สร้าง user/session แบบ atomic ส่ง secure cookie และเปิด Onboarding
- [x] Sign Up failure ไม่มี user หรือ session บางส่วน และ duplicate error ชี้ field ที่ถูกต้อง
- [x] Login success rotate Session ID และส่ง cookie ที่ตั้ง Secure, HttpOnly และ SameSite=Strict
- [x] Login ด้วย email หรือ username ได้ และ failure/rate limit ไม่เปิดเผย account existence
- [ ] Login ที่ verify hash เก่าก่อน Change Password commit ไม่สร้าง session และคืน generic failure พร้อม delay, failure event และ reservation finalization
- [ ] Login ที่ commit ก่อน Change Password ถูก revoke พร้อม session เดิมทั้งหมด ส่วน Login ด้วย credential ปัจจุบันยัง rotate presented token ตาม contract เดิม
- [x] Sign Up/Login success, failure และ rate-limit rejection บันทึก security event โดยไม่ log credentials
- [x] Idle และ absolute expiry ถูกตรวจทุก authenticated request
- [x] Logout ยกเลิก session ปัจจุบันและล้าง cookie
- [x] Sign Up rollback ไม่ส่ง auth cookie และไม่เปิด Onboarding
- [ ] ผู้ใช้ที่ Login หลังหยุด Onboarding กลางทางต้องกลับ Onboarding จนสร้างบัญชีแรกสำเร็จ
