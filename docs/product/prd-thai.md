# Product Requirements Document (PRD): Finance Tracker

| รายการ | รายละเอียด |
|---|---|
| ชื่อผลิตภัณฑ์ | Finance Tracker (working title) |
| เวอร์ชันเอกสาร | 1.1 |
| สถานะ | ยืนยันขอบเขต MVP แล้ว พร้อมสำหรับออกแบบและพัฒนา |
| วันที่ | 2 กันยายน 2026 |
| ผู้ใช้หลัก | บุคคลทั่วไปที่ต้องการติดตามการเงินของตนเอง โดยข้อมูลแยกต่อผู้ใช้ |
| แพลตฟอร์ม | Responsive web application — Mobile/iPad-first และรองรับ Desktop |
| ภาษาและสกุลเงิน | ภาษาไทย, THB, ปี ค.ศ., เขตเวลา Asia/Bangkok |

## 1. บทสรุปผลิตภัณฑ์

Finance Tracker คือเว็บแอปติดตามการเงินที่เปิดให้ผู้ใช้ลงทะเบียนเอง โดยแยกข้อมูลการเงินของแต่ละคนออกจากกัน ช่วยให้ผู้ใช้บันทึกรายรับ รายจ่าย การโอนเงินระหว่างหลายบัญชี และปรับยอดให้ตรงกับบัญชีจริงได้อย่างรวดเร็ว พร้อมตอบคำถามสำคัญในแต่ละเดือนว่า:

- มีรายรับเท่าไร
- มีรายจ่ายเท่าไร
- เหลือเงินสุทธิเท่าไร
- ยอดเงินอยู่ในบัญชีใดบ้าง
- ใช้เงินกับหมวดหมู่ใดมากที่สุด
- งบประมาณแต่ละหมวดเหลือเท่าไรหรือเกินแล้วหรือไม่

ผลิตภัณฑ์เน้นการกรอกข้อมูลด้วยตนเอง ความถูกต้องของยอด ความเร็วในการบันทึก และการอ่านภาพรวมบนมือถือกับ iPad โดยไม่พยายามเป็นระบบบัญชีธุรกิจ ระบบลงทุน หรือระบบเชื่อมต่อธนาคารใน MVP

## 2. ปัญหาที่ต้องแก้

ผู้ใช้ต้องการบันทึกและทำความเข้าใจกระแสเงินสดส่วนตัว แต่การจดกระจัดกระจายหรือรวมเงินทุกบัญชีเป็นก้อนเดียวทำให้:

- ไม่ทราบยอดเงินของแต่ละบัญชี ณ เวลาที่ต้องการ
- ไม่ทราบว่าแต่ละเดือนเงินหมดไปกับหมวดใด
- เปรียบเทียบรายรับและรายจ่ายระหว่างเดือนได้ยาก
- ไม่รู้ว่างบรายเดือนใกล้เต็มหรือเกินแล้วหรือไม่
- การแก้รายการย้อนหลังอาจทำให้ยอดสะสมคลาดเคลื่อน หากระบบเก็บยอดแบบ mutable

## 3. วิสัยทัศน์และหลักการผลิตภัณฑ์

### 3.1 วิสัยทัศน์

ทำให้การติดตามการเงินเป็นกิจวัตรที่รวดเร็ว เชื่อถือได้ และช่วยตัดสินใจได้จริง โดยผู้ใช้ไม่ต้องคำนวณยอดหรือประกอบข้อมูลเอง

### 3.2 หลักการ

1. **บันทึกเร็ว:** รายการทั่วไปควรบันทึกได้ภายในประมาณ 15 วินาที
2. **ยอดตรวจสอบได้:** ยอดคงเหลือต้องอนุมานได้จากยอดตั้งต้นและประวัติธุรกรรมเสมอ
3. **Mobile/iPad-first:** การสัมผัส การจัดวาง และลำดับข้อมูลต้องออกแบบจากหน้าจอขนาดเล็กก่อน
4. **ข้อมูลส่วนตัวแยกจากกัน:** ผู้ใช้แต่ละคนเข้าถึงได้เฉพาะข้อมูลของตนเอง และไม่มีการเชื่อมต่อธนาคาร
5. **ภาพรวมก่อนรายละเอียด:** หน้าแรกตอบคำถามหลักได้ทันที ส่วนการวิเคราะห์เชิงลึกอยู่ใน Reports
6. **ไม่ซับซ้อนเกิน MVP:** ฟีเจอร์ที่เพิ่ม domain rules จำนวนมากถูกย้ายไปหลัง MVP

## 4. ผู้ใช้เป้าหมาย

### 4.1 Primary persona

บุคคลทั่วไปที่ต้องการติดตามการเงินของตนเอง ใช้งานผ่านมือถือและ iPad เป็นหลัก และใช้ Desktop เป็นอุปกรณ์รอง

### 4.2 ลักษณะการใช้งาน

- มีเงินอยู่ในหลายแหล่ง เช่น เงินสด บัญชีธนาคาร และ e-Wallet
- กรอกธุรกรรมด้วยตนเอง
- เปิดแอปหลายครั้งต่อสัปดาห์
- ต้องการดูภาพรวมรายเดือนและรายงานย้อนหลัง
- ไม่ต้องการเปิดเผยเลขบัญชีเต็ม ข้อมูลบัตร หรือ credentials ของธนาคาร

### 4.3 ขอบเขตผู้ใช้ใน MVP

- ผู้ใช้ทั่วไปลงทะเบียนบัญชีผ่านหน้าเว็บได้เอง
- ผู้ใช้แต่ละคนมีข้อมูลการเงิน หมวดหมู่ งบประมาณ และการตั้งค่าแยกจากกัน
- ไม่มี invite, role, shared workspace หรือข้อมูลร่วมกัน
- ทุก finance entity ต้องมี `user_id` เพื่อบังคับ data ownership ตั้งแต่ฐานข้อมูลถึง API

## 5. เป้าหมายและตัวชี้วัดความสำเร็จ

### 5.1 เป้าหมาย MVP

- บันทึกรายรับ รายจ่าย โอนเงิน และปรับยอดให้ตรงกับบัญชีจริงได้อย่างถูกต้องและรวดเร็ว
- แสดงยอดปัจจุบันและยอดย้อนหลังของแต่ละบัญชีได้
- สรุปรายรับ รายจ่าย และเงินเหลือสุทธิรายเดือนได้
- แสดงรายจ่ายตามหมวดหมู่ได้
- กำหนดและติดตามงบประมาณรายเดือนได้
- วิเคราะห์แนวโน้มย้อนหลังและ drill down ไปยังรายการต้นทางได้

### 5.2 Success criteria หลังใช้งานจริงหนึ่งเดือน

- รายการทั่วไปบันทึกได้ภายในประมาณ 15 วินาที
- ยอดในระบบสามารถทำให้ตรงกับยอดบัญชีจริงได้
- ผู้ใช้เปิดหน้าแรกแล้วทราบรายรับ รายจ่าย และเงินเหลือของเดือนได้ทันที
- ผู้ใช้ระบุหมวดรายจ่ายสูงสุดได้โดยไม่ต้องคำนวณเอง
- ผู้ใช้เห็นสถานะงบแต่ละหมวดได้ทันที
- ผู้ใช้กลับมาใช้งานอย่างน้อยสัปดาห์ละหลายครั้ง

MVP ไม่จำเป็นต้องติดตั้ง third-party product analytics การประเมิน success criteria สามารถทำด้วยการใช้งานจริง การตรวจยอด และ feedback ของผู้ใช้

## 6. ขอบเขต MVP

### 6.1 In scope

- Public Sign Up ด้วย username, email และ password
- Login ด้วย email หรือ username และ password
- Onboarding และสร้างบัญชีการเงินแรก
- หลายบัญชี: เงินสด บัญชีธนาคาร และ e-Wallet
- ยอดตั้งต้นและวันที่เริ่มติดตาม
- รายรับ รายจ่าย การโอนระหว่างบัญชี และการปรับยอดให้ตรงกับบัญชีจริง
- หมวดหมู่รายรับ/รายจ่ายที่ปรับแต่งได้
- Dashboard รายเดือน
- Transaction list พร้อมค้นหา กรอง เรียง และแบ่งหน้า
- งบประมาณรายเดือนแยกตามหมวด
- Reports และ drill-down
- Light/Dark theme
- Account/category archive
- Responsive UI สำหรับมือถือ, iPad และ Desktop
- Docker-based local/deployment setup
- Automated tests สำหรับ domain, API และ critical user journeys

### 6.2 Out of scope

- Invite, role, shared workspace และข้อมูลร่วมกัน
- บัตรเครดิต การติดตามหนี้ และการลงทุน
- รายการประจำและคำสั่งทำรายการซ้ำ
- การนำเข้า ส่งออก หรือกู้คืนข้อมูลผ่านหน้าแอป
- Savings Goals
- Refund ที่เชื่อมกับธุรกรรมเดิม
- ช่องค่าธรรมเนียมในฟอร์มโอน
- การเชื่อมต่อธนาคาร
- หลายสกุลเงินและหลายภาษา
- PWA, offline mode และ push notification
- Email verification, password reset/recovery, MFA, passkey และ CAPTCHA
- การเปลี่ยน username/email, การลบบัญชีผู้ใช้ และการบันทึก Terms/Privacy consent
- ใบเสร็จ รูปภาพ และไฟล์แนบ
- AI forecasting หรือคำแนะนำทางการเงิน
- งบการเงินทางบัญชี เช่น งบดุลหรืองบกำไรขาดทุน

## 7. Information architecture

### 7.1 หน้าหลัก

ก่อนเข้าสู่ระบบมี **Login** และ **Sign Up** จากนั้นพื้นที่ที่ต้องยืนยันตัวตนมี:

1. **หน้าแรก (Dashboard)**
2. **รายการธุรกรรม (Transactions)**
3. **เพิ่มรายการ (Add Transaction)**
4. **งบประมาณ (Budget)**
5. **รายงาน (Reports)**
6. **การตั้งค่า (Settings)**

### 7.2 Navigation

- Mobile ใช้ bottom navigation และมีปุ่ม `+` ที่เข้าถึงได้จากทุกหน้าหลัก
- iPad และ Desktop ใช้ sidebar โดยมีโครงสร้างเมนูเดียวกับ Mobile
- Settings ครอบคลุมบัญชี หมวดหมู่ ธีม โปรไฟล์ และรหัสผ่าน
- Add Transaction บน Mobile เปิดเป็น full-screen form และโฟกัสจำนวนเงินทันที

## 8. Functional requirements

ระดับความสำคัญของ requirement ในส่วนนี้เป็น `P0` ทั้งหมด เว้นแต่ระบุเป็นอย่างอื่น

### 8.1 Authentication และ session

| ID | Requirement |
|---|---|
| AUTH-01 | ระบบต้องเปิดให้ผู้ใช้ทั่วไปลงทะเบียนผ่านหน้าเว็บได้ และต้องแยกข้อมูลของผู้ใช้แต่ละคนด้วย `user_id` |
| AUTH-02 | Public Sign Up ต้องเปิดหรือปิดได้ด้วย environment setting; เมื่อปิดต้องไม่สร้างผู้ใช้ใหม่ แต่ผู้ใช้เดิมยัง Login ได้ |
| AUTH-03 | หน้า Sign Up ต้องขอ username, email, password และ confirm password; confirm password ใช้ตรวจใน UI เท่านั้นและห้ามจัดเก็บเป็น field แยก |
| AUTH-04 | ผู้ใช้ต้องเข้าสู่ระบบด้วยช่อง “อีเมลหรือชื่อผู้ใช้” ช่องเดียวและ password |
| AUTH-05 | Login failure ต้องใช้ข้อความกลางที่ไม่เปิดเผยว่า email หรือ username มีอยู่หรือไม่ |
| AUTH-06 | ระบบต้องใช้ server-side session ใน PostgreSQL และส่ง session ID ผ่าน secure cookie |
| AUTH-07 | Session มี absolute lifetime สูงสุด 30 วันและ idle timeout 7 วัน |
| AUTH-08 | Logout ต้องยกเลิก session ปัจจุบันทันที |
| AUTH-09 | การเปลี่ยนรหัสผ่านต้องยกเลิก session เดิมทั้งหมด |
| AUTH-10 | หน้า Settings ต้องรองรับการเปลี่ยนรหัสผ่านเมื่อผู้ใช้ยัง login อยู่ |
| AUTH-11 | Username ต้อง normalize เป็น lowercase ก่อนตรวจและบันทึก, ยาว 3–30 ตัวอักษร, ตรงกับรูปแบบ `[a-z][a-z0-9_]{2,29}`, unique แบบ case-insensitive และห้ามใช้ชื่อสงวนอย่างน้อย `admin`, `root`, `support`, `api` |
| AUTH-12 | Login endpoint ต้องมี rate limiting แบบ configurable แยกตาม IP และบัญชีพร้อม progressive delay; Sign Up ต้องมี rate limiting แบบ configurable แยกตาม IP |
| AUTH-13 | ระบบต้องบันทึก security event สำหรับ Sign Up success/failure/rate-limit, Login success/failure/rate-limit, Logout และ password change โดยไม่ log credentials |
| AUTH-14 | Password สำหรับ Sign Up และเปลี่ยน password ต้องยาว 12–128 ตัวอักษร รองรับ Unicode และช่องว่าง โดยไม่บังคับ composition rule, common-password blocklist หรือ strength meter |
| AUTH-15 | Session ID ต้องสร้างจาก cryptographically secure random อย่างน้อย 32 bytes; ฐานข้อมูลต้องเก็บเฉพาะ SHA-256 hash และห้ามเก็บ raw token |
| AUTH-16 | Email ต้อง trim ช่องว่างหัวท้ายและ unique แบบ case-insensitive โดยห้าม normalize `+tag` หรือจุดตามกฎเฉพาะของผู้ให้บริการ |
| AUTH-17 | หาก email หรือ username ซ้ำ Sign Up ต้องตอบ field error ที่ระบุ field นั้นอย่างชัดเจนโดยไม่สร้างผู้ใช้บางส่วน |
| AUTH-18 | Email ใน MVP ยังไม่ verified และห้ามใช้เป็นหลักฐานยืนยันตัวตน |
| AUTH-19 | MVP ต้องไม่มี password reset/recovery ผ่าน Web, API, email, recovery code หรือ CLI |
| AUTH-20 | การสร้าง user และ session จาก Sign Up ต้องสำเร็จหรือ rollback ใน database transaction เดียว และส่ง cookie หลัง commit สำเร็จเท่านั้น |
| AUTH-21 | Username และ email แก้ไขไม่ได้ใน MVP; Settings ต้องแสดงทั้งสองค่าแบบ read-only |

#### Acceptance criteria

- เมื่อเปิด Sign Up ผู้ใช้ลงทะเบียนด้วยข้อมูลที่ valid แล้วได้รับ session และถูกนำไป Onboarding โดยไม่ต้อง Login ซ้ำ
- เมื่อปิด Sign Up ระบบไม่สร้างผู้ใช้ใหม่และผู้ใช้เดิมยัง Login ได้
- Email และ username ที่ซ้ำต้องแสดง field error ที่ถูกต้อง โดยไม่มี user หรือ session บางส่วน
- ผู้ใช้ Login ได้ทั้ง email และ username ผ่านช่อง identifier เดียว โดย username ไม่แยกตัวพิมพ์เล็ก–ใหญ่
- Session หมดอายุตาม absolute lifetime หรือ idle timeout
- หลังเปลี่ยนรหัสผ่าน session ที่มีอยู่ทั้งหมดใช้ต่อไม่ได้
- เมื่อเกิน rate limit ระบบตอบกลับแบบ generic และไม่เปิดเผย key หรือจำนวนที่เหลือ
- Sign Up และ Settings ต้องปฏิเสธ password ที่สั้นกว่า 12 หรือยาวกว่า 128 ตัวอักษรด้วย validation error ที่ไม่บันทึก password ลง log
- ฐานข้อมูลรั่วต้องไม่เปิดเผย raw session ID จากตาราง auth
- ไม่มีหน้า endpoint, CLI หรือตาราง token สำหรับ password reset/recovery ใน MVP

### 8.2 Onboarding

| ID | Requirement |
|---|---|
| ONB-01 | หลัง Sign Up สำเร็จหรือ Login ครั้งแรก ระบบต้องสร้างหรือเตรียมหมวดหมู่เริ่มต้นแยกให้ผู้ใช้นั้น |
| ONB-02 | ผู้ใช้ต้องสร้างบัญชีการเงินอย่างน้อยหนึ่งบัญชีก่อนเข้า Dashboard ปกติ |
| ONB-03 | ขั้นตอนสร้างบัญชีแรกต้องขอชื่อ ประเภท ยอดตั้งต้น และวันที่เริ่มติดตาม |
| ONB-04 | การตั้งงบประมาณและการแก้หมวดหมู่ต้องข้ามได้ |
| ONB-05 | เมื่อ onboarding เสร็จ ระบบต้องนำผู้ใช้ไปยัง Dashboard |

#### Acceptance criteria

- ผู้ใช้ใหม่ไม่ต้องตั้งงบก่อนเริ่มบันทึก
- Dashboard พร้อมใช้งานทันทีหลังสร้างบัญชีแรก
- ยอดตั้งต้นไม่ปรากฏเป็นรายรับในรายงาน

### 8.3 บัญชีการเงิน

ประเภทบัญชีใน MVP:

- `cash` — เงินสด
- `bank` — บัญชีธนาคาร
- `e_wallet` — e-Wallet

| ID | Requirement |
|---|---|
| ACC-01 | ผู้ใช้ต้องสร้างบัญชีได้หลายบัญชี |
| ACC-02 | บัญชีต้องมีชื่อ ประเภท ยอดตั้งต้น และวันที่เริ่มติดตาม |
| ACC-03 | ยอดตั้งต้นต้องใช้คำนวณ balance แต่ไม่นับเป็น income |
| ACC-04 | ระบบต้องไม่อนุญาตธุรกรรมที่เกิดก่อนวันที่เริ่มติดตามของบัญชีที่เกี่ยวข้อง |
| ACC-05 | ระบบต้องคำนวณ balance จากยอดตั้งต้นและธุรกรรม ห้ามใช้ mutable `current_balance` เป็น source of truth |
| ACC-06 | ระบบต้องคำนวณ balance ณ วันที่กำหนดได้ |
| ACC-07 | บัญชีที่มีธุรกรรมแล้วต้อง archive ได้แต่ลบถาวรไม่ได้ |
| ACC-08 | บัญชี archived ต้องไม่ปรากฏในฟอร์มรายการใหม่ แต่ยังแสดงในประวัติและรายงานย้อนหลัง |
| ACC-09 | บัญชีที่ยังไม่มีธุรกรรมจึงลบถาวรได้ |
| ACC-10 | ผู้ใช้แก้ `opening_balance` และ `tracking_start_date` โดยตรงได้เฉพาะเมื่อบัญชียังไม่มีธุรกรรม |
| ACC-11 | หลังบัญชีมีธุรกรรมแล้ว ระบบต้องล็อก `opening_balance` และ `tracking_start_date` ทั้งใน UI และ API |
| ACC-12 | หากยอดหลังเริ่มติดตามไม่ตรงกับยอดจริง ผู้ใช้ต้องใช้ reconciliation เพื่อสร้าง adjustment แทนการแก้ยอดตั้งต้น |
| ACC-13 | ผู้ใช้ต้อง unarchive บัญชีได้ หากชื่อไม่ชนกับบัญชี active |
| ACC-14 | การ archive บัญชีที่มียอดไม่เป็นศูนย์ต้องแสดงยอดและคำเตือนก่อนยืนยัน แต่ไม่บล็อกการ archive; การ archive ต้องไม่เปลี่ยน balance และยอดของบัญชี archived ยังคงรวมอยู่ในยอดเงินรวม |
| ACC-15 | ระบบต้องรักษาบัญชี active อย่างน้อยหนึ่งบัญชี และไม่อนุญาตให้ archive บัญชี active สุดท้าย |
| ACC-16 | เมื่อแก้ธุรกรรมเก่าที่อ้างบัญชี archived ต้องแสดงและคงบัญชีเดิมได้ แต่ห้ามเลือกบัญชี archived ให้ธุรกรรมใหม่หรือเปลี่ยน reference ไปหาบัญชี archived |
| ACC-17 | ระบบอนุญาต balance ติดลบเพื่อสะท้อนข้อมูลจริง แต่ต้องแสดง warning โดยไม่บล็อกการบันทึก |

#### Acceptance criteria

- เมื่อเพิ่ม แก้ไข หรือลบธุรกรรม ยอดบัญชีที่เกี่ยวข้องคำนวณใหม่ถูกต้อง
- เมื่อ archive บัญชี balance และรายงานเดิมต้องไม่เปลี่ยน ไม่สูญเสียชื่อบัญชี และยอดของบัญชี archived ยังคงรวมอยู่ในยอดเงินรวม
- ระบบไม่อนุญาตการโอนไปบัญชีเดียวกับต้นทาง
- บัญชีที่ยังไม่มีธุรกรรมสามารถแก้ยอดตั้งต้นและวันเริ่มติดตามได้ และ balance ต้องคำนวณจากค่าใหม่
- เมื่อบัญชีมีธุรกรรมอย่างน้อยหนึ่งรายการ API ต้องปฏิเสธการแก้ยอดตั้งต้นหรือวันเริ่มติดตาม และ UI ต้องนำผู้ใช้ไปยัง reconciliation flow
- การ unarchive ที่ชื่อชนกับบัญชี active ต้องถูกปฏิเสธและให้ผู้ใช้เปลี่ยนชื่อก่อน
- ผู้ใช้แก้ field อื่นของธุรกรรมเก่าที่อ้างบัญชี archived ได้ ตราบใดที่ไม่ได้เปลี่ยน account reference ไปยังบัญชี archived อื่น

### 8.4 หมวดหมู่

หมวดหมู่รายรับเริ่มต้น:

- เงินเดือน
- โบนัส
- งานเสริม
- ผลตอบแทนจากการลงทุน
- ของขวัญ
- เงินคืน
- อื่น ๆ

หมวดหมู่รายจ่ายเริ่มต้น:

- อาหาร
- เดินทาง
- ที่อยู่อาศัย
- ค่าสาธารณูปโภค
- ช้อปปิ้ง
- ความบันเทิง
- สุขภาพ
- การศึกษา
- หนี้สิน
- ค่าธรรมเนียม
- อื่น ๆ

| ID | Requirement |
|---|---|
| CAT-01 | หมวดต้องแยกเป็น income หรือ expense และใช้ข้ามประเภทไม่ได้ |
| CAT-02 | ผู้ใช้ต้องเพิ่ม แก้ชื่อ เลือกสีหรือไอคอน และปิดใช้งานหมวดที่ผู้ใช้สร้างได้ ส่วนหมวดระบบให้ยึดข้อจำกัดเฉพาะของหมวดนั้น |
| CAT-03 | MVP รองรับหมวดชั้นเดียว ไม่มี parent/child category |
| CAT-04 | หมวดที่มีธุรกรรมแล้วต้อง archive ได้แต่ลบถาวรไม่ได้ |
| CAT-05 | หมวด archived ต้องไม่ปรากฏในฟอร์มใหม่ แต่ยังแสดงในประวัติและรายงาน |
| CAT-06 | หมวดที่ยังไม่เคยใช้จึงลบถาวรได้ |
| CAT-07 | หมวดระบบ `อื่น ๆ` ของทั้ง income และ expense ต้องมีอยู่เสมอ ชื่อเปลี่ยนไม่ได้และลบไม่ได้ แต่ผู้ใช้แก้สีและไอคอนได้ |
| CAT-08 | Transfer ต้องไม่มีหมวดหมู่ |
| CAT-09 | ผู้ใช้ต้อง unarchive หมวดได้ หากชื่อไม่ชนกับหมวด active ใน transaction type เดียวกัน |
| CAT-10 | เมื่อแก้ธุรกรรมเก่าที่อ้างหมวด archived ต้องแสดงและคงหมวดเดิมได้ แต่ห้ามเลือกหมวด archived ให้ธุรกรรมใหม่หรือเปลี่ยน reference ไปหาหมวด archived |
| CAT-11 | หมวดระบบ `อื่น ๆ` ของทั้ง income และ expense ต้องห้าม archive ด้วยและต้อง active อยู่เสมอ |
| CAT-12 | หมวด active ต้องมีชื่อ unique แบบ case-insensitive ภายใน `user_id + transaction type` |

### 8.5 ธุรกรรม

ประเภทธุรกรรม:

- `income`
- `expense`
- `transfer`
- `adjustment`

ข้อมูลของธุรกรรม:

- ประเภท
- จำนวนเงิน
- บัญชีต้นทางหรือปลายทางตามประเภท
- หมวดหมู่สำหรับ income/expense
- วันที่และเวลาเกิดรายการ
- หมายเหตุแบบ optional สำหรับ income/expense/transfer และบังคับสำหรับ adjustment

| ID | Requirement |
|---|---|
| TXN-01 | จำนวนเงินต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง |
| TXN-02 | Income ต้องมีบัญชีปลายทางหนึ่งบัญชีและ income category หนึ่งหมวด |
| TXN-03 | Expense ต้องมีบัญชีต้นทางหนึ่งบัญชีและ expense category หนึ่งหมวด |
| TXN-04 | Transfer ต้องมีบัญชีต้นทางและปลายทางที่ต่างกัน และไม่มี category |
| TXN-05 | Transfer ต้องเป็น logical transaction เดียวและอัปเดตผลของทั้งสองบัญชีแบบ atomic |
| TXN-06 | วันที่เริ่มต้นในฟอร์มต้องเป็นเวลาปัจจุบันตาม Asia/Bangkok |
| TXN-07 | หมายเหตุไม่บังคับสำหรับ income/expense/transfer แต่บังคับสำหรับ adjustment |
| TXN-08 | ผู้ใช้ต้องแก้ไขทุก field และเปลี่ยนประเภทธุรกรรมระหว่าง income, expense และ transfer ได้ โดยคง transaction ID เดิม ตรวจและเพิ่ม version ตาม optimistic concurrency และย้ายผลกระทบเดิมไปผลกระทบใหม่แบบ atomic ก่อนคำนวณ balance, budget และ report ใหม่; ห้ามเปลี่ยนเป็นหรือออกจาก adjustment และ adjustment แก้ได้เฉพาะเหตุผล |
| TXN-09 | การลบต้องมี confirmation ที่แสดงรายการและจำนวนเงินอย่างชัดเจน |
| TXN-10 | การลบต้องตั้ง `deleted_at` และ `undo_expires_at` ภายในระบบ พร้อมคืน `undoToken` และ `undoExpiresAt` โดยไม่มี user-visible trash หรือ audit-history UI |
| TXN-11 | หน้ารายการต้องค้นหาข้อความในหมายเหตุได้ |
| TXN-12 | ต้องกรองตามช่วงวันที่ ประเภท บัญชี และหมวดหมู่ได้ |
| TXN-13 | ค่าเริ่มต้นต้องเรียงรายการล่าสุดก่อน และเปลี่ยนเป็นเก่าสุดหรือจำนวนเงินมาก/น้อยได้ |
| TXN-14 | รายการจำนวนมากต้องแบ่งหน้า |
| TXN-15 | ฟอร์ม Mobile ต้องจำบัญชีที่ใช้ล่าสุดโดยแสดงค่าที่เลือกให้เห็นชัด |
| TXN-16 | ฟอร์มต้องแสดงหมวดที่ใช้บ่อยก่อน |
| TXN-17 | ผู้ใช้ต้องเริ่ม reconciliation โดยเลือกบัญชี ระบุยอดจริง ณ วันที่และเวลา และใส่เหตุผล |
| TXN-18 | ระบบต้องคำนวณส่วนต่างจาก `ยอดจริง - ยอดที่คำนวณได้` และสร้าง adjustment เฉพาะเมื่อส่วนต่างไม่เท่ากับศูนย์ |
| TXN-19 | Adjustment ต้องกระทบ balance ของบัญชี แต่ไม่ถูกรวมเป็น income, expense, budget หรือ monthly net |
| TXN-20 | Adjustment ต้องสร้างผ่าน reconciliation flow เท่านั้น แก้ไขได้เฉพาะเหตุผล หากต้องเปลี่ยนบัญชี จำนวน หรือเวลา ต้องลบแล้ว reconcile ใหม่ |
| TXN-21 | คำสั่งสร้าง income, expense, transfer และ reconciliation ต้องส่ง `Idempotency-Key` ที่ client สร้างใหม่สำหรับแต่ละ user intent |
| TXN-22 | Scope ของ key ต้องเป็น `user_id + operation + Idempotency-Key`; retry หรือ request พร้อมกันด้วย key และ payload เดิมต้องมี business mutation เพียงครั้งเดียวและคืนผลลัพธ์เดิม |
| TXN-23 | หากใช้ key เดิมกับ payload ที่ต่างจากเดิม ระบบต้องตอบ `409 IDEMPOTENCY_CONFLICT` และไม่แก้ข้อมูล |
| TXN-24 | Server ต้องจอง idempotency record แบบ atomic ก่อน business mutation; การจอง record, business mutation และ replay metadata ต้องอยู่ใน database transaction เดียวกัน และเก็บ record ไว้อย่างน้อย 24 ชั่วโมง |
| TXN-25 | รายการที่ถูกลบต้องถูกตัดออกจาก balance, budget, Dashboard, Reports และ Transaction list ทันที |
| TXN-26 | ผู้ใช้ต้อง Undo ได้ภายใน 10 วินาทีผ่าน endpoint ที่ตรวจ undo token; เมื่อสำเร็จต้องคืนผลกระทบของรายการครบถ้วน |
| TXN-27 | เมื่อพ้น `undo_expires_at` หรือ token ที่ผ่าน request validation ไม่พบ Undo ที่ยังใช้งานได้ภายใต้ User ปัจจุบัน ระบบต้องตอบ `410 UNDO_EXPIRED`; contract นี้ต้องคงเดิมหลัง cleanup และไม่อนุญาต restore ผ่าน UI |
| TXN-28 | Background cleanup ต้องลบรายการและ undo metadata ถาวรหลังช่วง Undo; transfer ต้องลบและกู้คืนเป็น logical transaction เดียว |

#### กฎเฉพาะ MVP

- ค่าธรรมเนียมการโอนต้องบันทึกเป็น expense หมวด `ค่าธรรมเนียม` แยกจาก transfer
- เงินคืนจากร้านค้าต้องบันทึกเป็น income หมวด `เงินคืน` และไม่หักออกจาก expense category เดิม
- Adjustment ต้องไม่มี category และต้องแสดงในประวัติด้วยเครื่องหมายบวกหรือลบพร้อมเหตุผลอย่างชัดเจน
- หากทราบสาเหตุของส่วนต่าง ผู้ใช้ควรเพิ่มหรือแก้ธุรกรรมจริงแทนการใช้ adjustment
- ไม่มี recurring transaction หรือ duplicate-transaction action
- ไม่มี receipt หรือ attachment

#### Acceptance criteria

- การเพิ่ม expense ลด balance ของบัญชีต้นทางและเพิ่มยอดใช้ของหมวดงบที่ตรงกัน
- การเพิ่ม income เพิ่ม balance ของบัญชีปลายทางและไม่กระทบ expense budget
- การโอนไม่เปลี่ยนรายรับ รายจ่าย หรือยอดเงินรวมทุกบัญชี
- เมื่อยอดในระบบเป็น `฿10,000` และผู้ใช้ระบุยอดจริง `฿9,800` ระบบต้องสร้าง adjustment `-฿200` และทำให้ balance เป็น `฿9,800`
- เมื่อยอดจริงเท่ากับยอดที่คำนวณได้ ระบบต้องแจ้งว่าไม่พบส่วนต่างและไม่สร้าง adjustment
- Adjustment ต้องปรากฏใน Transaction list และค้นหา/กรองตามประเภทธุรกรรมได้
- หาก server commit การสร้างรายการแล้วแต่ response สูญหาย การ retry ด้วย key และ payload เดิมต้องคืน transaction ID เดิมและมีธุรกรรมเพียงรายการเดียว
- การ retry ด้วย key เดิมแต่เปลี่ยนจำนวนเงิน บัญชี หรือ field อื่นใน payload ต้องได้ `409 IDEMPOTENCY_CONFLICT`
- Request สองรายการที่เริ่มพร้อมกันด้วย key/payload เดียวกันต้องได้ transaction ID เดียวกัน ส่วน key เดียวแต่ payload ต่างกันต้องมีเพียง request เจ้าของ key ที่แก้ข้อมูลและอีก request ได้ `409 IDEMPOTENCY_CONFLICT`
- การแก้บัญชี จำนวน หมวด วันที่ หรือเปลี่ยนประเภทธุรกรรมระหว่าง income/expense/transfer ต้องคง transaction ID เดิม เพิ่ม version หนึ่งครั้ง และย้ายผลกระทบจากค่าเดิมไปค่าใหม่ครบถ้วนภายใน transaction เดียว
- API ต้องปฏิเสธการเปลี่ยน income/expense/transfer เป็น adjustment และการเปลี่ยน adjustment เป็นประเภทธุรกรรมอื่น
- การลบ transfer ต้องย้อนผลทั้งบัญชีต้นทางและปลายทางพร้อมกัน
- หลังลบรายการ ตัวเลขทุกหน้าต้องเปลี่ยนทันที; Undo ภายใน 10 วินาทีต้องคืนตัวเลขและรายการเดิม ส่วน token ที่ไม่มี Undo ให้ใช้งานแล้วต้องได้ `410 UNDO_EXPIRED` ทั้งก่อนและหลัง cleanup
- การ submit ล้มเหลวจาก network หรือ validation ต้องไม่ล้างค่าที่ผู้ใช้กรอกโดยไม่แจ้งเตือน

### 8.6 Dashboard

| ID | Requirement |
|---|---|
| DASH-01 | Dashboard ต้องเปิดที่เดือนปัจจุบันเป็นค่าเริ่มต้น |
| DASH-02 | ผู้ใช้ต้องเลื่อนไปเดือนก่อนหรือถัดไปได้ |
| DASH-03 | ต้องแสดงการ์ดรายรับรวม รายจ่ายรวม และเงินเหลือสุทธิของเดือนที่เลือก |
| DASH-04 | ต้องแสดงยอดเงินรวมและยอดแยกตามบัญชี โดยแยกบัญชี archived เป็นอีกกลุ่มพร้อมป้ายสถานะ และยังรวมยอดของบัญชี archived ไว้ในยอดเงินรวม |
| DASH-05 | เดือนปัจจุบันแสดง balance ล่าสุด ส่วนเดือนเก่าแสดง balance ณ สิ้นเดือนพร้อมป้ายวันที่ |
| DASH-06 | ต้องแสดงรายจ่ายตามหมวดด้วย bar chart แนวตั้งเมื่อพื้นที่แสดงผลกว้างตั้งแต่ 768px และแนวนอนเมื่อแคบกว่า โดยใช้ข้อมูลเดียวกัน พร้อมจำนวนและเปอร์เซ็นต์ |
| DASH-07 | ต้องแสดงรายการล่าสุดของเดือนที่เลือกในรูปแบบ list/table ไม่ใช้กราฟ |
| DASH-08 | สีของค่าบวก/ลบต้องมีข้อความหรือไอคอนประกอบ ไม่ใช้สีอย่างเดียว |
| DASH-09 | ต้องมี empty states พร้อม action ที่นำไปเพิ่มบัญชี รายการ หรืองบได้ |

เงินเหลือสุทธิของเดือนคำนวณจาก `income - expense` โดยไม่รวม opening balance และ transfer

บัญชี active และ archived ที่แสดงบน Dashboard ต้องรวมยอดกลับได้เท่ากับยอดเงินรวมของ timestamp เดียวกัน โดยบัญชี archived ต้องไม่ปะปนกับกลุ่มบัญชี active

### 8.7 งบประมาณรายเดือน

| ID | Requirement |
|---|---|
| BUD-01 | ผู้ใช้ต้องตั้งวงเงินรายเดือนแยกตาม expense category ได้ |
| BUD-02 | งบรวมของเดือนต้องคำนวณจากผลรวมวงเงินทุกหมวด |
| BUD-03 | ต้องแสดงจำนวนที่ใช้แล้ว จำนวนที่เหลือ และเปอร์เซ็นต์ของแต่ละหมวด |
| BUD-04 | สถานะต้องเปลี่ยนเป็น warning เมื่อใช้ถึง 80% และ over-budget เมื่อเกิน 100% |
| BUD-05 | การเกินงบต้องไม่บล็อกการเพิ่ม expense |
| BUD-06 | งบที่ใช้ไม่หมดต้องไม่ทบไปเดือนถัดไป |
| BUD-07 | ผู้ใช้ต้องคัดลอกงบจากเดือนก่อนมายังเดือนใหม่ได้ |
| BUD-08 | ผู้ใช้แก้งบย้อนหลังได้ แต่ต้องได้รับคำเตือนก่อนยืนยัน |
| BUD-09 | ต้องแสดงเวลาแก้ไขล่าสุดของงบย้อนหลัง |
| BUD-10 | การแก้หรือลบ expense ต้องคำนวณสถานะงบใหม่ทันที |
| BUD-11 | MVP แจ้งเตือนงบภายในแอปเท่านั้น ไม่มี email หรือ push notification |
| BUD-12 | การคัดลอกงบจากเดือนก่อนต้องข้ามหมวดที่ archived และแจ้งจำนวนหมวดที่ถูกข้าม |

#### Acceptance criteria

- Expense ที่ย้ายหมวดหรือเดือนต้องถูกหักออกจากงบเดิมและเพิ่มไปยังงบใหม่
- Income, transfer, opening balance และ adjustment ไม่กระทบงบรายจ่าย
- การคัดลอกงบต้องไม่คัดลอกยอดใช้จริง
- การคัดลอกงบต้องไม่สร้าง budget item ให้หมวด archived และต้องแจ้งจำนวนหมวดที่ข้าม
- หมวดที่ไม่มี budget ต้องแสดงได้ว่า “ไม่ได้ตั้งงบ” โดยไม่ถือว่าเกินงบ

### 8.8 Reports

| ID | Requirement |
|---|---|
| REP-01 | ผู้ใช้ต้องเลือกช่วงเวลา เช่น 3, 6, 12 เดือน หรือช่วงวันที่ที่กำหนดเองได้ |
| REP-02 | ต้องแสดงรายรับรวม รายจ่ายรวม เงินเหลือสุทธิ และรายจ่ายเฉลี่ยต่อเดือนของช่วงที่เลือก |
| REP-03 | ต้องมีกราฟเปรียบเทียบรายรับ รายจ่าย และเงินเหลือสุทธิรายเดือน |
| REP-04 | ต้องมีกราฟรายจ่ายตามหมวดพร้อมจำนวนและเปอร์เซ็นต์ |
| REP-05 | ผู้ใช้ต้องกดหมวดเพื่อ drill down ไปยังธุรกรรมที่เกี่ยวข้องได้ |
| REP-06 | ต้องกรองตามช่วงวันที่ บัญชี หมวด และประเภทธุรกรรมได้ |
| REP-07 | ตารางรายละเอียดต้องใช้ filter state เดียวกับตัวเลขและกราฟ |
| REP-08 | Opening balance, transfer และ adjustment ต้องไม่ถูกรวมเป็น income หรือ expense |
| REP-09 | เงินคืนใน MVP ถูกรวมเป็น income และไม่ลด expense category เดิม |
| REP-10 | Preset 3, 6 และ 12 เดือนต้องหมายถึงเดือนปฏิทินที่จบแล้วล่าสุดตาม Asia/Bangkok; รายจ่ายเฉลี่ยต่อเดือนคำนวณจากรายจ่ายรวม ÷ จำนวนเดือนของ preset และต้องนับเดือนที่ไม่มีรายจ่ายเป็นศูนย์ |
| REP-11 | Custom date range ต้องคำนวณรายจ่ายเฉลี่ยต่อเดือนโดยประมาณด้วยสูตร `รายจ่ายรวม ÷ จำนวนวันตามปฏิทินในช่วงที่เลือกแบบ inclusive × 30.44` และแสดง label ว่า “เฉลี่ยต่อเดือนโดยประมาณ” |

### 8.9 Settings

| ID | Requirement |
|---|---|
| SET-01 | จัดการบัญชีและบัญชี archived ได้ |
| SET-02 | จัดการหมวดหมู่และหมวด archived ได้ |
| SET-03 | เลือก Light, Dark หรือ System theme ได้ |
| SET-04 | ดู username และ email ของผู้ใช้แบบ read-only และเปลี่ยนรหัสผ่านได้ |
| SET-05 | ต้องไม่มีเมนู invite, export/import หรือ bank connection ใน MVP |

### 8.10 การแก้ข้อมูลพร้อมกันหลายอุปกรณ์

| ID | Requirement |
|---|---|
| CON-01 | Mutable aggregate ได้แก่ account, category, transaction และ budget ต้องมี `version` เริ่มต้นที่ 1 |
| CON-02 | คำสั่ง update และ delete ต้องส่ง version ที่ client อ่านล่าสุดมาด้วย |
| CON-03 | API ต้องตรวจ version และเพิ่ม version แบบ atomic เมื่อแก้สำเร็จ; หากไม่ตรงต้องตอบ `409 RESOURCE_CONFLICT` โดยไม่เขียนทับข้อมูล |
| CON-04 | Conflict response ต้องมี `currentVersion` และข้อมูลล่าสุดที่ผู้ใช้มีสิทธิ์อ่าน เพื่อให้ UI เปรียบเทียบได้ |
| CON-05 | เมื่อเกิด conflict UI ต้องเก็บค่าฟอร์มที่ยังไม่บันทึก แจ้งว่าข้อมูลถูกแก้จากอุปกรณ์อื่น และให้ผู้ใช้โหลดข้อมูลล่าสุดก่อนตัดสินใจใหม่ |
| CON-06 | Reconciliation ต้องคำนวณ balance และสร้าง adjustment ภายใน database transaction เดียว พร้อมล็อก account aggregate ชั่วคราวเพื่อป้องกันธุรกรรมแทรกระหว่างคำนวณ |
| CON-07 | ทุกคำสั่ง create, update, delete, Undo และ reconciliation ที่กระทบยอดบัญชีต้องทำใน database transaction เดียวและล็อก account aggregate ทุกบัญชีที่ได้รับผลด้วยกลไกเดียวกันก่อนอ่านหรือเขียน state ที่เกี่ยวข้องกับ balance โดยถือล็อกไว้จน commit หรือ rollback |
| CON-08 | คำสั่งที่กระทบหลายบัญชีต้องล็อกตาม `account_id` จากน้อยไปมากเสมอ; transfer ต้องล็อกบัญชีต้นทางและปลายทาง ส่วนการย้าย transaction ต้องล็อกทั้งบัญชีเดิมและบัญชีใหม่ เพื่อป้องกัน deadlock |

#### Acceptance criteria

- สองอุปกรณ์ที่อ่าน transaction version เดียวกันสามารถแก้สำเร็จได้เพียงคำสั่งแรก คำสั่งที่สองต้องได้ `409 RESOURCE_CONFLICT`
- Conflict ต้องไม่ทำให้ค่าที่ผู้ใช้กรอกหายและต้องไม่เปลี่ยน balance, budget หรือ report
- Reconciliation ที่เกิดพร้อมกับการสร้างธุรกรรมในบัญชีเดียวกันต้องได้ยอดสุดท้ายที่สอดคล้องกัน โดยไม่มี adjustment จาก balance ที่ล้าสมัย
- Create/update/delete/Undo/reconciliation ที่เกิดพร้อมกันในบัญชีเดียวกันต้องให้ยอดสุดท้ายเท่ากับผลจากการประมวลผลคำสั่งทีละรายการในลำดับใดลำดับหนึ่ง
- Transfer สวนทางกันระหว่างบัญชีคู่เดียวกันต้องไม่เกิด deadlock และยอดรวมหลังทั้งสองคำสั่ง commit ต้องถูกต้อง

### 8.11 Validation rules

| ID | Requirement |
|---|---|
| VAL-01 | API เป็น source of truth ของ validation และ frontend ต้อง mirror กฎเดียวกันเพื่อ feedback ที่รวดเร็ว |
| VAL-02 | จำนวนเงินต้องอยู่ระหว่าง `฿0.01` ถึง `฿999,999,999,999.99`; API รับ `amountMinor` เป็น string ของจำนวนเต็ม `1` ถึง `99999999999999` |
| VAL-03 | ชื่อบัญชีหลัง trim ต้องยาว 1–80 ตัวอักษร และ unique แบบ case-insensitive ในกลุ่มบัญชี active ของผู้ใช้ |
| VAL-04 | ชื่อหมวดหลัง trim ต้องยาว 1–50 ตัวอักษร และ unique แบบ case-insensitive ในกลุ่มหมวด active ต่อ `user_id + transaction type` |
| VAL-05 | หมายเหตุต้องยาวไม่เกิน 500 ตัวอักษร; ค่าว่างหลัง trim ให้เก็บเป็น null ยกเว้น adjustment ที่บังคับระบุเหตุผล |
| VAL-06 | `Idempotency-Key` ต้องยาว 16–128 ตัวอักษรและตรงกับรูปแบบ `[A-Za-z0-9._~:-]+` |
| VAL-07 | `occurred_at` ต้องไม่ก่อน `tracking_start_date` ของบัญชีที่เกี่ยวข้อง และต้องไม่เกินเวลา server มากกว่า 5 นาที; transfer ใช้วันที่เริ่มติดตามที่ช้ากว่าของสองบัญชี |
| VAL-08 | Balance ติดลบเป็นข้อมูลที่ valid แต่ UI ต้องแสดง warning และห้ามเปลี่ยน warning เป็น validation error |
| VAL-09 | สีหมวดต้องเป็นรูปแบบที่ระบบรองรับ และ icon ต้องมาจาก allowlist ของแอป |
| VAL-10 | Validation failure ต้องตอบ `422 VALIDATION_ERROR` พร้อม `fieldErrors` โดยไม่แก้ข้อมูล |
| VAL-11 | Text input ต้องรองรับ Unicode, trim ช่องว่างหัวท้าย และ normalize เป็น Unicode NFC ก่อนตรวจ uniqueness |

## 9. Business rules และสูตรคำนวณ

### 9.1 จำนวนเงิน

- ฐานข้อมูลเก็บเงินเป็นจำนวนสตางค์ชนิด `BIGINT` เช่น `฿1,250.75` เก็บเป็น `125075`
- Go domain ใช้ `int64` หรือ named type ที่มีฐานเป็น `int64`
- API ส่ง `amountMinor` เป็น decimal string เพื่อไม่ชน JavaScript safe-integer limit
- ห้ามใช้ `float32`, `float64`, `parseFloat` หรือ floating-point arithmetic ในเส้นทางคำนวณเงิน
- UI แสดงรูปแบบ `฿1,250.00`
- MVP รองรับ THB เท่านั้น

### 9.2 สูตร balance

สำหรับบัญชีหนึ่งบัญชี ณ เวลา `T`:

```text
balance(T)
= opening_balance
+ income ที่เข้าบัญชีและ occurred_at <= T
- expense ที่ออกจากบัญชีและ occurred_at <= T
- transfer ที่ออกจากบัญชีและ occurred_at <= T
+ transfer ที่เข้าบัญชีและ occurred_at <= T
+ positive adjustment ของบัญชีและ occurred_at <= T
- negative adjustment ของบัญชีและ occurred_at <= T
```

รายการที่นำมาคำนวณต้องไม่เกิดก่อน `tracking_start_date` และต้องมี `deleted_at IS NULL`

สำหรับ Reconciliation ค่า `actualBalanceMinor` รับ decimal integer string ในช่วง signed `int64` (`-9223372036854775808` ถึง `9223372036854775807`) รวมศูนย์และค่าติดลบ ห้ามใช้ขอบเขต positive `amountMinor` ตรวจยอดจริง คำนวณ `difference = actual - balance(T)` ด้วย exact arithmetic หากส่วนต่างไม่เป็นศูนย์ต้องมี magnitude ไม่เกิน `99999999999999` มิฉะนั้นตอบ `422 VALIDATION_ERROR` และ rollback ทั้ง claim และ mutation โดยไม่แบ่งเป็นหลาย Adjustment

Reconciliation ไม่ตรึงยอดย้อนหลัง การแก้รายการย้อนหลังหรือ Undo ภายหลังเปลี่ยน balance ตาม Ledger ปกติ ลบ Adjustment แล้ว Reconcile ใหม่และ Undo รายการเก่าไม่ทำให้รายการใดถูกแทนที่อัตโนมัติ

### 9.3 สูตรรายเดือน

```text
monthly_net = total_income - total_expense
```

- Transfer, opening balance และ adjustment ไม่รวมในสูตร
- ขอบเขตเดือนคำนวณตาม Asia/Bangkok
- Refund ใน MVP นับเป็น income

### 9.4 Source of truth

- `accounts.current_balance` ต้องไม่มีหรือห้ามใช้เป็น source of truth
- Opening balance และ transactions ที่ `deleted_at IS NULL` เป็น source of truth สำหรับ balance
- Transaction queries ที่ตัดรายการ soft-deleted ออกเป็น source of truth สำหรับ Dashboard, Budget และ Reports
- สามารถเพิ่ม summary table, cache หรือ materialized view ภายหลังได้ แต่ต้องสร้างใหม่ได้จาก source of truth เสมอ

### 9.5 Atomicity

- Create, update และ delete transfer ต้องสำเร็จหรือยกเลิกทั้งรายการภายใน database transaction เดียว
- การแก้ transaction ที่กระทบหลายเดือน บัญชี หรือหมวด ต้องเห็นผลอย่างสอดคล้องหลัง commit
- การ soft-delete และ Undo ต้องเปลี่ยนสถานะรายการและตรวจ version ภายใน database transaction
- การ update/delete แบบ optimistic locking ต้องเพิ่ม version หรือคืน conflict โดยไม่มี partial write

## 10. UX/UI requirements

### 10.1 Visual direction

- Modern Minimal เรียบ สะอาด เป็นมิตร และน่าเชื่อถือ โดยข้อมูลสำคัญครบ
- พื้นหลังโทนกลาง สีน้ำเงินอ่อนเป็น primary accent การ์ดโค้งมนและมีเงาบาง ปุ่มทรง pill และปุ่มไอคอนวงกลม ตาม [UI Style Guide](ui-style-guide.md)
- ตัวเลขสำคัญมี visual hierarchy ชัดเจน
- ไม่ใช้ gamification หรือภาพประกอบจำนวนมาก
- รองรับ Light และ Dark ตาม system preference และ manual override

### 10.2 Mobile/iPad-first

- ปุ่มและพื้นที่สัมผัสต้องมีขนาดเหมาะสม อย่างน้อยตามเกณฑ์ WCAG 2.2 AA
- ฟอร์มเพิ่มรายการต้องใช้แป้นตัวเลขที่เหมาะกับจำนวนเงิน
- ขั้นตอนหลักต้องทำได้ด้วยมือเดียวบน Mobile เท่าที่เป็นไปได้
- iPad ใช้พื้นที่เพิ่มด้วย two-column layout หรือ master-detail เมื่อเหมาะสม
- Desktop ต้องใช้งานได้ครบและไม่ยืด content จนอ่านยาก

### 10.3 ภาษาและรูปแบบข้อมูล

- UI ใช้ภาษาไทย
- วันที่แสดงแบบไทยและใช้ปี ค.ศ. เช่น `27 ส.ค. 2026`
- เวลาแสดงตาม Asia/Bangkok
- API ใช้ stable error codes ส่วนข้อความที่แสดงใน UI เป็นภาษาไทย

### 10.4 Charts และ accessibility

- Category comparison ใช้ bar chart แนวตั้งเมื่อพื้นที่แสดงผลกว้างตั้งแต่ 768px และแนวนอนเมื่อแคบกว่า โดยใช้ข้อมูลเดียวกันตาม [UI Style Guide](ui-style-guide.md)
- Trend report ใช้ grouped bars สำหรับ income/expense และ line สำหรับ net เมื่ออ่านได้ชัด
- Chart ต้องมี text alternative, legend และค่าตัวเลขที่เข้าถึงได้โดยไม่พึ่ง hover
- สีเขียว/แดงต้องมีเครื่องหมาย ข้อความ หรือ icon ประกอบ
- Keyboard navigation และ visible focus ต้องใช้งานได้บน Desktop/iPad keyboard

## 11. Data model ระดับสูง

### 11.1 Auth และ system entities

- `users`
  - `username`
  - `email`
  - `password_hash`
  - `created_at`
- `sessions`
  - `user_id`
  - `token_hash`
  - `last_seen_at`
  - `expires_at`
- `auth_rate_limits` หรือ rate-limit state ที่เทียบเท่าสำหรับ Login และ Sign Up
- `idempotency_records`
  - `user_id`
  - `operation`
  - `idempotency_key`
  - `request_hash`
  - `resource_id` หรือ response metadata ที่จำเป็น
  - `expires_at`

### 11.2 Finance entities

- `accounts`
  - `user_id`
  - `name`
  - `type`
  - `opening_balance_minor`
  - `tracking_start_date`
  - `archived_at`
  - `version`
- `categories`
  - `user_id`
  - `type` (`income`/`expense`)
  - `name`
  - `color`
  - `icon`
  - `is_system_default`
  - `archived_at`
  - `version`
- `transactions`
  - `user_id`
  - `type`
  - `amount_minor`
  - `source_account_id`
  - `destination_account_id`
  - `category_id`
  - `note`
  - `occurred_at`
  - `deleted_at`
  - `undo_expires_at`
  - `undo_token_hash`
  - `created_at`
  - `updated_at`
  - `version`
- `budgets`
  - `user_id`
  - `month`
  - `created_at`
  - `updated_at`
  - `version`
- `budget_items`
  - `user_id`
  - `budget_id`
  - `category_id`
  - `limit_minor`
  - `updated_at`

### 11.3 Database constraints

- `amount_minor` ต้องอยู่ระหว่าง `1` ถึง `99999999999999`
- Income: destination required, source null, income category required
- Expense: source required, destination null, expense category required
- Transfer: source/destination required และต้องต่างกัน, category null
- Positive adjustment: destination required, source null, category null และ note ต้องไม่ว่าง
- Negative adjustment: source required, destination null, category null และ note ต้องไม่ว่าง
- `version >= 1` สำหรับ mutable aggregate และ update ต้องเพิ่ม version ทีละ 1
- Username ต้องเก็บเป็น lowercase, unique และผ่านรูปแบบกับ reserved-name rule ใน AUTH-11
- Email ต้อง unique แบบ case-insensitive ตาม AUTH-16 โดยไม่ใช้ provider-specific normalization
- Active account name ต้อง unique แบบ case-insensitive ต่อ user ด้วย partial unique index ที่ `archived_at IS NULL`
- Active category name ต้อง unique แบบ case-insensitive ต่อ `user_id + type` ด้วย partial unique index ที่ `archived_at IS NULL`
- Note ต้องยาวไม่เกิน 500 ตัวอักษร และชื่อบัญชี/หมวดต้องเป็นไปตาม VAL-03/VAL-04
- รายการ soft-deleted ต้องมี `deleted_at`, `undo_expires_at` และ `undo_token_hash` ที่สอดคล้องกัน
- `occurred_at` ต้องผ่านกฎ tracking start date และ server clock ใน VAL-07
- ทุก foreign key ต้องอ้าง entity ที่เป็นของ `user_id` เดียวกัน
- Budget ต้อง unique ต่อ `user_id + month`
- Budget item ต้อง unique ต่อ `budget_id + category_id`
- Idempotency record ต้อง unique ต่อ `user_id + operation + idempotency_key`
- ใช้ indexes ตาม `user_id`, `occurred_at`, account และ category สำหรับ transaction/report queries

### 11.4 เวลา

- `occurred_at`, `created_at`, `updated_at` เก็บเป็น `TIMESTAMPTZ` และ normalize เป็น UTC
- `tracking_start_date` และ budget month ใช้ชนิด date ที่ไม่ต้องมีเวลา
- การแบ่งวันและเดือนของผลิตภัณฑ์ใช้ Asia/Bangkok

## 12. Technical architecture

### 12.1 Stack

- Frontend: Next.js App Router + TypeScript
- Backend: Go + Echo
- Styling/components: Tailwind CSS + shadcn/ui
- Database: PostgreSQL
- Database access: SQLx พร้อม parameterized queries
- Contract generation: `tygo`
- Deployment: Docker containers และ reverse proxy

### 12.2 Monorepo

```text
finance-tracker/
├─ apps/
│  ├─ web/          # Next.js UI
│  └─ api/          # Go/Echo API, auth, domain และ SQLx
├─ infra/           # Docker, reverse proxy และ deployment config
└─ docs/
   ├─ product/      # PRD และ product workflows
   ├─ architecture/ # Technical architecture และ operations
   └─ database/     # Data model, schema และ ERD
```

Next.js และ Go เป็นสอง service ภายใน monorepo เดียว ไม่ใช่ process เดียว

### 12.3 Request routing

```text
Browser ── HTTPS ── Reverse Proxy
                       ├─ /api/* → Go/Echo
                       └─ /*     → Next.js
```

- Web และ API ต้องอยู่ภายใต้ origin เดียวกัน
- Go เป็นผู้รับผิดชอบ auth, session และ finance business logic ทั้งหมด
- Next.js ไม่เก็บ auth token ใน localStorage หรือ sessionStorage

### 12.4 API contract

- Go DTOs เป็น source of truth ของ request/response types
- `tygo` สร้าง TypeScript types ไปยัง frontend
- Frontend มี thin API client ที่เขียน endpoint functions เอง
- Generated files ห้ามแก้ด้วยมือ
- CI ต้องรัน code generation และ fail เมื่อ generated output ไม่ตรงกับ source
- Amount fields ใช้ decimal string ใน JSON เช่น `{ "amountMinor": "125075" }`
- Date/time ใช้ ISO 8601
- Error response อย่างน้อยมี `code`, `message`, `fieldErrors` และ `requestId`
- Client ต้องสร้าง `Idempotency-Key` ใหม่ก่อน submit user intent และใช้ key เดิมทุกครั้งที่ retry intent เดิม
- API ต้องตรวจ request hash ก่อน replay ผลลัพธ์เดิม เพื่อป้องกัน key เดิมถูกใช้กับ payload ใหม่
- Idempotency ไม่แทนที่ database constraints หรือ transaction isolation; ทั้งสองชั้นต้องทำงานร่วมกัน
- Mutable resource response ต้องมี `version`; update/delete request ต้องส่ง version ล่าสุดกลับมา
- Version mismatch ต้องตอบ `409 RESOURCE_CONFLICT` พร้อม `currentVersion` และ representation ล่าสุดที่ผู้ใช้มีสิทธิ์อ่าน
- Delete transaction response ต้องมี `undoToken` และ `undoExpiresAt`; token ที่ไม่ผ่าน request validation ตอบ `422 VALIDATION_ERROR` ส่วน token ที่ผ่าน validation แต่ไม่พบ Undo ที่ยังใช้งานได้ตอบ `410 UNDO_EXPIRED` แม้ Transaction และ Undo metadata ถูก cleanup แล้ว
- Validation failure ต้องตอบ `422 VALIDATION_ERROR` พร้อม field-level errors ตาม VAL-01 ถึง VAL-11

### 12.5 Database migrations

- Schema changes ต้องมี versioned migrations และทำงานได้ทั้ง local, test และ production
- Tool สำหรับ migrations เป็น implementation choice ที่ไม่บล็อก PRD
- Deployment ต้องรัน migration แบบควบคุมก่อนเปิด API version ใหม่

## 13. Security และ privacy

### 13.1 Password และ session

- Password ต้อง hash ด้วย Argon2id พร้อม unique salt ห้ามเก็บ plaintext หรือ reversible encryption
- Session ID ต้องไม่มีข้อมูลผู้ใช้ฝังอยู่ และต้องเก็บเฉพาะ SHA-256 hash ฝั่งฐานข้อมูล โดยใช้ raw token จาก cookie เพื่อคำนวณ hash ก่อน lookup
- Cookie ใช้ prefix `__Host-` เมื่อ deployment รองรับ และตั้ง `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`
- Login สำเร็จต้อง rotate session ID และ Sign Up ต้องสร้าง session ใหม่หลัง commit user สำเร็จ
- Response ที่มีข้อมูลส่วนตัวหรือ session ต้องใช้ cache-control ที่เหมาะสมและไม่ถูก public cache

### 13.2 Request protection

- HTTPS เท่านั้นใน production
- ใช้ CSRF protection กับ POST, PUT/PATCH และ DELETE
- ตรวจ `Origin`/Fetch Metadata ตามความสามารถของ Echo middleware
- ใช้ parameterized SQL ผ่าน SQLx ห้ามประกอบ query จาก raw user input
- Validate type, length, ownership และ business constraints ฝั่ง API เสมอ
- ตั้ง security headers เช่น HSTS, CSP, frame protection และ content-type protection ตาม deployment

### 13.3 Authorization

- ทุก finance query ต้อง scope ด้วย authenticated `user_id`
- ห้ามเชื่อถือ `user_id` จาก request body หรือ query string
- Administrator ไม่มีสิทธิ์อ่านข้อมูลการเงินของผู้ใช้ผ่าน product UI/API
- ต้องมี integration tests ที่พิสูจน์ว่า user หนึ่งอ่านหรือแก้ entity ของ user อื่นไม่ได้

### 13.4 Rate limiting

- Login endpoint ใช้ sliding-window/token-bucket หรือกลไกเทียบเท่า และตรวจ limit แยกตาม IP กับบัญชี ไม่ใช้เฉพาะคู่ IP+identifier อย่างเดียว
- Sign Up endpoint ต้องตรวจ limit แยกตาม IP
- Threshold ต้อง configurable ตาม environment
- การเปิดหรือปิด Sign Up ต้องควบคุมด้วย environment setting โดยไม่กระทบการ Login
- MVP ไม่ต้องมี CAPTCHA, MFA, device fingerprinting หรือ security notification

### 13.5 Logging

อนุญาตให้ log:

- request ID
- เวลา, endpoint, method, status code และ latency
- error code และ stack/context ที่จำเป็น
- security events ที่ไม่เปิดเผย credentials

ห้าม log:

- password หรือ password hash
- session ID, undo token หรือ cookie
- จำนวนเงิน หมายเหตุ และ request body ที่มีข้อมูลการเงิน
- เลขบัญชีเต็มหรือข้อมูลธนาคาร ซึ่งระบบไม่ควรเก็บอยู่แล้ว

### 13.6 Secrets management

- Database credentials, deployment tokens, cryptographic keys และ application secrets ต้องถูก inject ตอน runtime จาก secret store ของระบบ deployment
- ห้าม hardcode หรือ commit production secret ลง Git, Dockerfile, Docker image หรือ environment file ที่ track โดย Git
- Local development ใช้ environment file ที่ไม่ถูก track ได้ ส่วน test และ production ต้องใช้ secret คนละชุดและแยกสิทธิ์จากกัน
- Secret แต่ละตัวต้องให้สิทธิ์เท่าที่จำเป็น และต้องมีขั้นตอน rotate/revoke เมื่อสงสัยว่ารั่วโดยไม่ต้องแก้ source code
- Secret และค่าที่ derive จาก secret ต้องไม่ปรากฏใน application log, CI log หรือ error response

## 14. Non-functional requirements

### 14.1 Performance

- หน้าหลักควร usable ภายในประมาณ 2 วินาทีบนเครือข่ายมือถือทั่วไป
- API ทั่วไปควรมี p95 response time ไม่เกินประมาณ 500 ms สำหรับข้อมูลไม่เกิน 10,000 ธุรกรรมต่อผู้ใช้
- Report queries ต้อง aggregate ใน PostgreSQL ไม่โหลดธุรกรรมทั้งหมดมาคำนวณใน Go
- Pagination และ indexes ต้องใช้กับ transaction list และ report drill-down

### 14.2 Scale และ retention

- รองรับประวัติอย่างน้อย 5 ปีโดยไม่ต้องล้างข้อมูล
- การ archive ต้องรักษาประวัติและความสัมพันธ์ทั้งหมด
- UI-level export/restore อยู่นอก MVP แต่ production PostgreSQL ต้องมี operational backups

### 14.3 Reliability

- ธุรกรรมที่มีผลหลาย entity ต้องใช้ database transaction
- API ต้องไม่ตอบ success ก่อน commit สำเร็จ
- Error ต้องมี request ID สำหรับตรวจสอบ log
- Balance และ report ต้องสามารถสร้างใหม่จาก source-of-truth transactions ได้

### 14.4 Accessibility

- เป้าหมาย WCAG 2.2 ระดับ AA
- รองรับ keyboard, visible focus, screen-reader labels และ contrast ที่เพียงพอ
- Touch targets เหมาะกับ Mobile/iPad
- Charts ต้องมีข้อมูลในรูปแบบข้อความหรือตารางที่เข้าถึงได้

### 14.5 Compatibility

- รองรับ modern Safari บน iPhone/iPad เป็นแพลตฟอร์มหลัก
- รองรับ modern Chrome/Edge/Safari บน Desktop
- Layout ต้องใช้งานได้ครบทั้ง portrait และ landscape บน iPad

## 15. Testing strategy

### 15.1 Unit tests

- Money parsing/formatting และ conversion บาท ↔ สตางค์
- Balance formula ทุก transaction type
- Transfer ไม่เปลี่ยนยอดรวม
- Reconciliation คำนวณส่วนต่างและสร้าง positive/negative adjustment ได้ถูกต้อง
- Adjustment กระทบ balance แต่ไม่กระทบ income, expense, budget หรือ monthly net
- Monthly net และ timezone boundary
- Budget usage ที่ 80%, 100% และเกิน 100%
- Refund-as-income rule ของ MVP
- Archive/delete eligibility rules
- Validation boundary สำหรับจำนวนเงิน ชื่อ หมายเหตุ เวลา และ Unicode normalization
- Password boundary ที่ 11, 12, 128 และ 129 ตัวอักษร รวม Unicode และช่องว่าง
- Username normalization, pattern, reserved names และ email case-insensitive uniqueness
- สูตรรายจ่ายเฉลี่ยของ preset, เดือนที่ไม่มีรายการ และ custom range แบบ inclusive

### 15.2 Integration tests

- PostgreSQL migrations และ constraints
- SQLx queries สำหรับ create/read/update/delete
- Public Sign Up, environment toggle, duplicate-field errors และ atomic user/session creation
- Login ด้วย email หรือ username, session rotation, idle/absolute expiry และ password change
- Session ID generation อย่างน้อย 32 bytes, hash-only storage และ lookup ด้วย hash
- CSRF และ rate limiting แยกสำหรับ Login/Sign Up
- User ownership isolation
- Atomic transfer และ rollback เมื่อเกิด error
- Reconciliation และ adjustment constraints
- การล็อก opening balance/tracking start date หลังบัญชีมีธุรกรรม
- Idempotency atomic claim, concurrent replay, payload conflict, expiry และ rollback เมื่อ business mutation ล้มเหลว
- Optimistic locking, version increment และ `409 RESOURCE_CONFLICT` สำหรับ mutable aggregate
- Account aggregate locking สำหรับ create/update/delete/Undo/reconciliation และลำดับการล็อกหลายบัญชีที่ป้องกัน deadlock
- Soft-delete, Undo ภายใน 10 วินาที, `410 UNDO_EXPIRED` ก่อน/หลัง background cleanup และกรณี token ของ User อื่นไม่เปิดเผยการมีอยู่ของข้อมูล
- Archive/unarchive, active-name uniqueness, archived reference และ last-active-account invariant
- Validation constraints และ `422 VALIDATION_ERROR`
- Balance as-of และ report aggregates

### 15.3 End-to-end tests

- Sign Up → auto-login → onboarding → สร้างบัญชีแรก
- Login ด้วย email และ username รวมทั้ง generic failure path
- ปิด Sign Up ด้วย environment setting แล้วตรวจว่าผู้ใช้เดิมยัง Login ได้
- เพิ่ม income และตรวจ Dashboard
- เพิ่ม expense และตรวจ Budget
- โอนเงินและตรวจยอดทั้งสองบัญชี
- ระบุยอดจริงของบัญชี สร้าง adjustment และตรวจว่า Dashboard/Reports ไม่นับเป็นรายรับหรือรายจ่าย
- จำลอง response สูญหายและ request พร้อมกันด้วย Idempotency-Key เดิม แล้วตรวจว่า replay transaction ID เดิมและมีธุรกรรมเพียงรายการเดียว
- แก้ transaction เดียวกันจากสองอุปกรณ์และตรวจว่าอุปกรณ์ที่สองได้ conflict โดยค่าฟอร์มไม่หาย
- แก้วันที่/บัญชี/หมวดและตรวจผลย้อนหลัง
- ลบรายการ ตรวจว่าตัวเลขเปลี่ยนทันที ใช้ Undo ภายใน 10 วินาที และตรวจว่า expiry path ตอบ `410 UNDO_EXPIRED` เหมือนกันก่อนและหลัง cleanup
- ค้นหา กรอง เรียง และแบ่งหน้า
- ดู Dashboard เดือนเก่าและ balance ณ สิ้นเดือน
- เปิด Reports, เปลี่ยนช่วงเวลา และ drill down
- Archive/unarchive account/category, แก้รายการเก่าที่อ้าง archived entity และตรวจ last-active-account rule
- ตรวจ validation limits, future-date rejection และ negative-balance warning
- เปลี่ยน Light/Dark theme

### 15.4 Viewports ขั้นต่ำ

- Mobile portrait
- iPad portrait
- iPad landscape
- Desktop

## 16. Observability และ operations

- ใช้ structured logs พร้อม request ID
- มี health endpoint แยก readiness และ liveness ตาม deployment ที่รองรับ
- Database connection และ migration failure ต้องทำให้ readiness ไม่ผ่าน
- ต้องสามารถระบุ API error จาก request ID โดยไม่ต้องเปิดเผย finance payload
- Docker Compose สำหรับ local ต้องเปิด web, api และ PostgreSQL ได้ด้วยขั้นตอนที่บันทึกไว้
- Production ต้องสำรอง PostgreSQL อัตโนมัติอย่างน้อยวันละครั้ง โดยเข้ารหัสทั้งระหว่างส่งและขณะจัดเก็บ และเก็บ backup อย่างน้อย 30 วัน
- เป้าหมายการกู้คืนคือ `RPO` ไม่เกิน 24 ชั่วโมงและ `RTO` ไม่เกิน 8 ชั่วโมง
- ต้องทดสอบ restore ลงฐานข้อมูลว่างก่อนเปิด production และอย่างน้อยทุก 3 เดือน พร้อมบันทึกวัน ผลลัพธ์ ระยะเวลาที่ใช้ จำนวนบัญชี จำนวนธุรกรรม และผลการตรวจยอดที่สร้างใหม่จาก source-of-truth transactions
- Background cleanup ต้องทำงานอย่างน้อยวันละครั้งเพื่อลบ expired sessions, idempotency records ที่พ้น `expires_at` และ auth rate-limit state ที่พ้น window
- Security/application logs ใน production ต้องเก็บ 30 วันแล้วลบอัตโนมัติ โดยยังต้องปฏิบัติตามกฎห้าม log ข้อมูลอ่อนไหว
- Cleanup failure ต้องถูกบันทึกเป็น operational error และตรวจพบได้ผ่าน monitoring โดยไม่เปิดเผย token หรือ finance payload

## 17. ความเสี่ยงและแนวทางลดความเสี่ยง

| ความเสี่ยง | ผลกระทบ | แนวทางลดความเสี่ยง |
|---|---|---|
| ผู้ใช้ไม่บันทึกต่อเนื่อง | ข้อมูลไม่ครบและรายงานไม่มีประโยชน์ | ลดขั้นตอน เพิ่มปุ่ม `+` ทุกหน้า จำบัญชีล่าสุด และแสดงหมวดที่ใช้บ่อย |
| ยอดบัญชีเพี้ยนหลังแก้รายการ | สูญเสียความเชื่อถือ | ใช้ ledger-derived balance และทดสอบ create/update/delete/transfer อย่างเข้มงวด |
| Custom auth มีช่องโหว่ | ข้อมูลการเงินรั่ว | Argon2id, secure server session, CSRF, rate limit, security tests และ HTTPS |
| Public Sign Up ถูกใช้สร้างบัญชีจำนวนมาก | ใช้ทรัพยากรเกินจำเป็น | Rate limit ตาม IP, threshold ที่ปรับได้ และ environment setting สำหรับปิด Sign Up ชั่วคราว |
| ผู้ใช้กรอก email ที่ไม่ได้เป็นเจ้าของ | Email ถูกจองโดยไม่มีหลักฐาน ownership | ระบุว่า email ยังไม่ verified, ห้ามใช้ยืนยันตัวตน และเพิ่ม verification หลัง MVP |
| Next.js/Go contract ไม่ตรงกัน | Runtime error | Go DTO เป็น source of truth, `tygo` และ CI drift check |
| Report ช้าเมื่อข้อมูลมากขึ้น | UX แย่ | SQL aggregates, indexes, pagination และตรวจ query plans |
| ลบบัญชีหรือหมวดแล้วประวัติพัง | รายงานย้อนหลังผิด | Archive entity ที่ถูกใช้งานแล้ว และลบได้เฉพาะ entity ว่าง |
| Refund แสดงรายจ่ายหมวดเดิมสูงกว่าสุทธิ | การวิเคราะห์หมวดไม่สมบูรณ์ | แสดงข้อจำกัดใน MVP และทำ linked refund ใน post-MVP |
| Deploy สอง service ซับซ้อนขึ้น | ตั้งค่าหรือ debug ยาก | Monorepo, Docker Compose, same-origin reverse proxy และ health checks |

## 18. ลำดับการพัฒนาที่แนะนำ

### Phase 1 — Foundation

- Monorepo, Docker และ PostgreSQL
- Go/Echo service, migrations และ SQLx
- Next.js, Tailwind, shadcn/ui และ theme
- Public Sign Up, login ด้วย email/username, session, CSRF และ rate limiting
- `tygo` generation และ thin API client

### Phase 2 — Core ledger

- Default categories และ onboarding
- Accounts, opening balance, reconciliation, adjustment และ archive rules
- Income, expense, transfer และ transaction list
- Derived balance และ as-of queries

### Phase 3 — Planning and insights

- Dashboard รายเดือน
- Budget และ threshold states
- Reports, filters, charts และ drill-down

### Phase 4 — Hardening and release

- Responsive/accessibility pass
- Unit, integration และ end-to-end coverage
- Performance/query validation
- Security review และ log redaction
- Production Docker/reverse proxy/backup documentation

## 19. Definition of Done สำหรับ MVP

MVP ถือว่าพร้อมใช้งานเมื่อ:

- Requirement P0 และ acceptance criteria ในเอกสารนี้ผ่านครบ
- Critical E2E flows ผ่านบน Mobile, iPad และ Desktop viewports
- Balance, transfer, adjustment, budget และ report tests ผ่านโดยไม่มี known correctness defect
- Idempotency และ reconciliation tests ผ่านโดยไม่มี duplicate transaction หรือยอดคลาดเคลื่อน
- Concurrency, Undo, archive/unarchive และ validation tests ผ่านครบทั้ง success/error paths
- Public Sign Up สร้าง user/session แบบ atomic, เปิด–ปิดได้ด้วย environment setting และพาไป Onboarding โดยไม่ต้อง Login ซ้ำ
- Login ด้วย email หรือ username, Auth/session/CSRF/rate-limit tests และ user-isolation tests ผ่าน
- Session ID ถูกสร้างอย่างปลอดภัยและเก็บเฉพาะ hash; MVP ไม่มี password reset/recovery หรือ reset token
- ไม่มี password, token หรือ finance payload ปรากฏใน logs
- ไม่มี production secret ใน Git-tracked files หรือ Docker image และ production injects secrets ตอน runtime
- Background cleanup และ log retention policy ถูกตั้งเวลาและทดสอบ success/failure path แล้ว
- Production ทำงานผ่าน HTTPS และ same-origin reverse proxy
- Database migrations ทำงานบนฐานข้อมูลใหม่ได้
- Production PostgreSQL มี automated encrypted backup ที่เก็บอย่างน้อย 30 วัน และผ่านการ restore ลงฐานข้อมูลว่างภายใน `RTO` โดยตรวจ login, จำนวนบัญชี, จำนวนธุรกรรม และยอดที่สร้างใหม่แล้ว
- หน้าใช้งานหลักผ่าน accessibility และ performance checks ตามเป้าหมาย
- Known limitations และ post-MVP scope ถูกบันทึกไว้ชัดเจน

## 20. Post-MVP backlog (ยังไม่จัดลำดับ)

- Invite, role, shared workspace และข้อมูลร่วมกัน
- Credit cards, statement cycle และ debt tracking
- Recurring transactions และ duplicate action
- CSV import/export และ full backup/restore UI
- Linked refunds และ partial refunds
- Transfer fee ในฟอร์มเดียว
- Savings Goals และ investment tracking
- PWA, offline queue และ push notification
- Email verification, password reset/recovery, recovery code, MFA, passkey และ CAPTCHA
- การเปลี่ยน username/email, การลบบัญชีผู้ใช้ และ Terms/Privacy consent tracking
- Receipts และ attachments
- Bank integrations
- Multi-currency และ localization
- Forecasting หรือ AI-assisted insights

## 21. Implementation choices ที่ยังไม่บล็อกการพัฒนา

- ผู้ให้บริการ hosting และ managed PostgreSQL
- Library สำหรับ database migrations
- Chart library
- ค่า threshold ที่แน่นอนของ Login และ Sign Up rate limit
- รูปแบบ ID ภายใน ตราบใดที่ไม่เปิดช่อง object enumeration และคง user isolation

## 22. เอกสารอ้างอิงทางเทคนิค

- [Next.js App Router](https://nextjs.org/docs/app)
- [Next.js installation defaults](https://nextjs.org/docs/app/getting-started/installation)
- [Echo documentation](https://echo.labstack.com/docs/quick-start)
- [Echo CSRF middleware](https://echo.labstack.com/middleware/csrf/)
- [PostgreSQL numeric types](https://www.postgresql.org/docs/current/datatype-numeric.html)
- [PostgreSQL money type](https://www.postgresql.org/docs/current/datatype-money.html)
- [tygo — Go to TypeScript type generation](https://github.com/gzuidhof/tygo)
- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- [OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)
