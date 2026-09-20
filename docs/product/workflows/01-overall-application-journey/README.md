# 01 — Overall Application Journey

## วัตถุประสงค์

แสดงเส้นทางระดับสูงตั้งแต่ Sign Up หรือ Login, เข้าใช้งานครั้งแรก, กลับมาใช้งาน และนำทางระหว่างความสามารถหลักของ MVP

**Requirements:** AUTH-01–08, AUTH-20, ONB-01–05, DASH-01, SET-01–05

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- Public Sign Up เปิดหรือปิดได้ด้วย environment setting
- ผู้ใช้แต่ละคนเข้าถึงได้เฉพาะข้อมูลที่ scope ด้วย authenticated `user_id`

## Workflow

```mermaid
flowchart TD
    Start([User เปิดเว็บ]) --> HasSession{มี session ที่ valid หรือไม่}
    HasSession -- ไม่มี --> AuthChoice{มีบัญชีผู้ใช้แล้วหรือยัง}
    AuthChoice -- ยังไม่มี --> SignupEnabled{Sign Up เปิดอยู่หรือไม่}
    SignupEnabled -- ไม่เปิด --> SignupUnavailable[แจ้งว่ายังลงทะเบียนไม่ได้และคงลิงก์ Login]
    SignupUnavailable --> AuthChoice
    SignupEnabled -- เปิด --> SignUp[กรอก username, email, password และ confirm password]
    SignUp --> CreateUser[สร้าง user และ session แบบ atomic]
    CreateUser --> Onboarding
    AuthChoice -- มีแล้ว --> OpenLogin[เปิดหน้า Login]
    OpenLogin --> Login[เข้าสู่ระบบด้วย email หรือ username และ password]
    Login --> AuthResult{Authentication สำเร็จหรือไม่}
    AuthResult -- ไม่สำเร็จ --> GenericError[แสดงข้อความกลางหรือ rate-limit state]
    GenericError --> Login
    AuthResult -- สำเร็จ --> HasAccount
    HasSession -- มี --> HasAccount{มีบัญชีการเงินอย่างน้อยหนึ่งบัญชีหรือยัง}
    HasAccount -- ยังไม่มี --> Onboarding[เข้าสู่ Onboarding]
    Onboarding --> FirstAccount[สร้างบัญชีแรก]
    FirstAccount --> OptionalSetup[ตั้งงบหรือแก้หมวดแบบข้ามได้]
    OptionalSetup --> Dashboard
    HasAccount -- มีแล้ว --> Dashboard[เปิด Dashboard เดือนปัจจุบัน]
    Dashboard --> Transactions[Transactions]
    Dashboard --> Budget[Budget]
    Dashboard --> Reports[Reports]
    Dashboard --> Settings[Settings]
    Transactions --> Dashboard
    Budget --> Dashboard
    Reports --> Transactions
    Settings --> Dashboard
    Settings --> Logout[Logout]
    Logout --> OpenLogin
```

## เส้นทางหลักและข้อยกเว้น

- Returning user ที่มีบัญชีแล้วข้าม Onboarding และไป Dashboard โดยตรง
- Sign Up success สร้าง session และไป Onboarding โดยไม่ต้อง Login ซ้ำ
- Sign Up ที่ปิดอยู่ไม่กระทบการ Login ของผู้ใช้เดิม
- Authentication failure ไม่เปิดเผยว่า email หรือ username มีอยู่หรือไม่
- Onboarding บังคับเฉพาะบัญชีแรก ส่วน Budget และการแก้ Categories ข้ามได้
- Session หมดอายุระหว่างใช้งานต้องกลับไป Login โดยไม่ทำ mutation ที่กำลังร้องขอ
- Settings ไม่มี Invite, export/import หรือ bank connection ใน MVP

## Postconditions และผลกระทบข้อมูล

- Login สำเร็จสร้าง server-side session แต่ไม่เปลี่ยนข้อมูลการเงิน
- Sign Up สำเร็จสร้าง user และ server-side session แบบ atomic
- Onboarding เสร็จแล้วมี default categories และ active account อย่างน้อยหนึ่งบัญชีที่เป็นของผู้ใช้นั้น
- การออกจากระบบยกเลิก session ปัจจุบัน

## Acceptance Checklist

- [x] Sign Up ที่เปิดอยู่สร้าง user/session แบบ atomic และไป Onboarding
- [x] Sign Up ที่ปิดอยู่ไม่สร้าง user และผู้ใช้เดิมยัง Login ได้
- [ ] First-time user ไป Onboarding และ returning user ไป Dashboard
- [ ] ผู้ใช้เข้าถึง Transactions, Budget, Reports และ Settings จาก navigation หลักได้
- [x] Logout และ session expiry กลับไป Login
