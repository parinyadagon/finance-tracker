# 01 — Overall Application Journey

## วัตถุประสงค์

แสดงเส้นทางระดับสูงตั้งแต่เตรียม owner, เข้าใช้งานครั้งแรก, กลับมาใช้งาน และนำทางระหว่างความสามารถหลักของ MVP

**Requirements:** AUTH-01–04, AUTH-08, ONB-01–05, DASH-01, SET-01–05

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- ก่อนเปิดเว็บสู่สาธารณะ ต้องสร้าง owner ผ่าน server-side CLI แล้ว
- ไม่มี Sign Up หรือ first-user claim flow ผ่านเว็บ

## Workflow

```mermaid
flowchart TD
    Start([เริ่มติดตั้งระบบ]) --> OwnerExists{มี owner แล้วหรือยัง}
    OwnerExists -- ไม่ใช่ --> CreateOwner[User สั่ง owner CLI]
    CreateOwner --> StoreOwner[Go API hash password และบันทึก owner]
    StoreOwner --> OpenLogin
    OwnerExists -- ใช่ --> OpenLogin[User เปิดหน้า Login]
    OpenLogin --> Login[เข้าสู่ระบบด้วย email และ password]
    Login --> AuthResult{Authentication สำเร็จหรือไม่}
    AuthResult -- ไม่สำเร็จ --> GenericError[แสดงข้อความกลางหรือ rate-limit state]
    GenericError --> Login
    AuthResult -- สำเร็จ --> HasAccount{มีบัญชีการเงินอย่างน้อยหนึ่งบัญชีหรือยัง}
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
- Authentication failure ไม่เปิดเผยว่า email มีอยู่หรือไม่
- Onboarding บังคับเฉพาะบัญชีแรก ส่วน Budget และการแก้ Categories ข้ามได้
- Session หมดอายุระหว่างใช้งานต้องกลับไป Login โดยไม่ทำ mutation ที่กำลังร้องขอ
- Settings ไม่มี Invite, export/import หรือ bank connection ใน MVP

## Postconditions และผลกระทบข้อมูล

- Login สำเร็จสร้าง server-side session แต่ไม่เปลี่ยนข้อมูลการเงิน
- Onboarding เสร็จแล้วมี owner, default categories และ active account อย่างน้อยหนึ่งบัญชี
- การออกจากระบบยกเลิก session ปัจจุบัน

## Acceptance Checklist

- [ ] ไม่มีเส้นทาง Sign Up ผ่าน Web หรือ API
- [ ] First-time owner ไป Onboarding และ returning owner ไป Dashboard
- [ ] ผู้ใช้เข้าถึง Transactions, Budget, Reports และ Settings จาก navigation หลักได้
- [ ] Logout และ session expiry กลับไป Login
