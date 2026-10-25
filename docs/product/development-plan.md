# แผนพัฒนา Finance Tracker MVP — กันยายน 2026

สถานะ FT-14 วันที่ 7 ตุลาคม 2026: มี implementation Delete/Undo และ cleanup แล้ว ผลตรวจและ checklist เจ้าของอยู่ใน [FT-14 validation](ft-14-validation.md); ยังไม่ถือว่า owner acceptance ผ่าน วันที่เป้าหมายด้านล่างเป็นแผนเดิม

วันที่วางแผน: 2026-09-08 · เป้าหมายเปิดใช้งาน: **2026-09-30**

เจ้าของยืนยันเป้าหมายและลำดับ milestone ผ่านการหารือแล้ว งานย่อยด้านล่างเป็น backlog สำหรับเริ่มพัฒนา **ทุกงานยังเป็น `todo`** ณ วันที่จัดทำเอกสาร การมีแผนหรือ checklist ไม่ได้หมายความว่าฟีเจอร์มี implementation แล้ว

[PRD ภาษาไทย](prd-thai.md) เป็น source of truth ของขอบเขต MVP, business rules และ acceptance criteria แผนนี้จัดลำดับงานโดยไม่ลด requirements หรือเพิ่มขอบเขต Post-MVP

## เป้าหมายและข้อจำกัด

- ส่งมอบ MVP ครบตาม PRD และพร้อมเปิดใช้งานจริงภายใน 30 กันยายน 2026
- Milestone แรกตรวจรับบน Dev/Preview: สมัคร/เข้าสู่ระบบ → สร้างบัญชีการเงิน → เพิ่ม/แก้ไขรายรับ–รายจ่าย → ลบพร้อม Undo → ดูรายการและยอดคงเหลือ
- Agent พัฒนาและรัน checks เป็นหลัก เจ้าของตัดสินใจ ทดลองใช้ และตรวจรับเป็นรอบ
- เจ้าของมีเวลาวันจันทร์–ศุกร์วันละ 3–4 ชั่วโมง และเสาร์–อาทิตย์วันละ 8–10 ชั่วโมง
- Server มี 2 CPU, RAM 4 GB และ SSD 100 GB ใช้ร่วมกับ PostgreSQL และโปรเจกต์อื่น แนวทางคือใช้ PostgreSQL instance เดิมโดยแยก database และ user ของ Finance Tracker
- เวอร์ชัน PostgreSQL, ทรัพยากรที่เหลือ, รูปแบบ reverse proxy, domain, วิธีเข้าถึง server และปลายทาง backup ยังต้องตรวจใน `FT-01` ก่อนกำหนด deployment configuration จริง

นับวันที่ 8–30 กันยายนแบบรวมวันต้นและวันท้าย มีวันธรรมดา 17 วันและวันหยุด 6 วัน รวมเวลาของเจ้าของ **99–128 ชั่วโมง** แผนใช้ฐาน 99 ชั่วโมงและเก็บเวลาที่มากกว่านั้นเป็นเวลาสำรอง หากเริ่มหลังวันที่ 8 ให้คำนวณเวลาคงเหลือใหม่

ชั่วโมงในแผนเป็นความพร้อมของเจ้าของสำหรับทำงานร่วมกันและตรวจรับ ไม่ใช่ประมาณการ effort ของแต่ละฟีเจอร์ ประเมินระยะเวลาพัฒนาใหม่จากผลส่งมอบจริงในจุดตรวจวันที่ 13, 18 และ 25 กันยายน

## สถานะที่ตรวจจาก repository

| ส่วน | สถานะปัจจุบัน |
|---|---|
| Backend | มี configuration, PostgreSQL pool, schema-aware health, Auth persistence migrations, CSRF/cookie request protection, Sign Up/Login/Logout/Change Password, current-session lookup, PostgreSQL rate-limit guard, generated contracts และ Ledger API สำหรับเตรียมหมวด สร้างบัญชีแรก เพิ่ม/แก้บัญชีหลัง Onboarding อ่าน active accounts, create Income/Expense/Transfer พร้อม idempotency, อ่าน/แก้ Income/Expense/Transfer พร้อม version conflict และอ่านรายการล่าสุด/derived balance; API archive/delete บัญชี และ Adjustment create ยังไม่มี; Delete/Undo และ cleanup เพิ่มใน FT-14 แล้วตาม [Backend README](../../apps/backend/README.md) |
| Frontend | มี Next.js, `/system-status`, shared transports, typed errors, CSRF bootstrap, theme, Auth/App shells, Sign Up/Login/Logout, Settings/Change Password, public/protected route layouts, Onboarding, Dashboard เริ่มต้น หน้าดู/เพิ่ม/แก้ active accounts และ Income form/network retry กับรายการล่าสุดขั้นต่ำของ FT-10D; FT-11B เพิ่ม Expense form/network retry และบัญชีล่าสุด/หมวดใช้บ่อยแล้ว; Transaction list เต็มและหน้าแก้ Income/Expense มี implementation แล้ว; FT-14 เพิ่ม Delete/Undo; FT-16 เพิ่ม Transfer form/retry และเปลี่ยนประเภท Income/Expense/Transfer แล้วตาม [FT-16 validation](ft-16-validation.md) ผ่าน full local checks และ actual HTTPS โดยยังรอ owner acceptance ส่วน Budget/Reports และ account lifecycle ยังไม่มีตาม [Frontend README](../../apps/frontend/README.md) |
| Infrastructure | มี Dev/Preview, local HTTPS และ production deployment foundation; release จริงต้องผ่าน workflow/HTTPS health ส่วน operational backup ยังต้องพัฒนา ดู [Local Development](../../infra/README.md) |
| CI | มี [workflow](../../.github/workflows/ci.yml) สำหรับ Windows/Linux checks กับ PostgreSQL/HTTPS Preview integration และ [production workflow](../../.github/workflows/production.yml) ที่รับ Go-live จากการ Publish stable GitHub Release; ผลของ release แต่ละรอบต้องยืนยันจาก GitHub Actions จริง |

การจัดทำแผนตรวจเอกสาร โครงสร้างโค้ด และ Git state เท่านั้น ผล build/test เดิมให้ดูแหล่งอ้างอิงข้างต้น

FT-12 แยกเป็น [FT-12A / PAR-189](https://linear.app/parinyadagon/issue/PAR-189) → [FT-12B / PAR-190](https://linear.app/parinyadagon/issue/PAR-190) → [FT-12C / PAR-191](https://linear.app/parinyadagon/issue/PAR-191) ภายใต้ parent PAR-127; FT-12A เพิ่ม list/filter-options Backend APIs และ generated contracts พร้อม migration 7 แล้วตาม [Backend README](../../apps/backend/README.md) กับ [ผล validation](ft-12a-validation.md) FT-12B เชื่อม list UI/URL state บน feature branch เดียวกันแล้วตาม [Frontend README](../../apps/frontend/README.md) และ [ผล validation FT-12B](ft-12b-validation.md); ผลตรวจรวมและ checklist เจ้าของอยู่ใน [FT-12C validation](ft-12-validation.md) การยืนยันผลรวมและปิด parent ยังอยู่ FT-12C ไม่ถือว่า FT-12 เสร็จทั้งชุด

FT-13 แยกเป็น [FT-13A / PAR-192](https://linear.app/parinyadagon/issue/PAR-192) → [FT-13B / PAR-193](https://linear.app/parinyadagon/issue/PAR-193) → [FT-13C / PAR-194](https://linear.app/parinyadagon/issue/PAR-194) ใต้ parent PAR-128; FT-13A เพิ่ม detail/edit Income/Expense Backend APIs และ generated contracts แล้วตาม [Backend README](../../apps/backend/README.md) กับ [FT-13A validation](ft-13a-validation.md) หน้าจอแก้ไขและการตรวจรับรวมยังอยู่ B/C ไม่ถือว่า FT-13 เสร็จทั้งชุด

## หลักการแตกงานและตรวจรับ

1. ใช้ลำดับ **Milestone → งานย่อย → checklist** โดยงานย่อยมีผลลัพธ์เดียวที่ตรวจรับได้
2. งานฟีเจอร์รวม migrations ที่ต้องใช้, Go DTO/API, UI, tests และเอกสารที่เกี่ยวข้องใน logical change เดียวกัน ส่วนงาน foundation มี consumer ที่ระบุชัด ไม่สร้างโครงว่างล่วงหน้า
3. งานควรเล็กพอให้เจ้าของ review ได้หนึ่งรอบหลังเลิกงาน หากใหญ่เกินไปให้แตกเป็น `FT-NN.1`, `FT-NN.2` ตามพฤติกรรมที่ส่งมอบได้ และรักษา dependency/เกณฑ์ตรวจรับของงานแม่
4. ทำงานที่ dependency ผ่านแล้วก่อน งานในช่วงเดียวกันไม่จำเป็นต้องรันพร้อมกัน แผนไม่ได้ตั้งสมมติฐานว่ามีทีมพัฒนาหลายคน
5. งานเดียวอาจมีหลาย atomic commits ตาม [AGENTS.md](../../AGENTS.md) แต่ทุก commit ต้องอยู่ในสภาพที่ review ได้ และไม่ทิ้ง source, tests หรือเอกสารที่ขัดกัน
6. ทุก UI slice ตรวจ responsive, loading, empty/error state และ accessibility ที่เกี่ยวข้องตั้งแต่พัฒนา ช่วงท้ายตรวจผลร่วมกันทั้งแอป
7. ทุก mutation ตรวจ validation, ownership และ failure paths ตั้งแต่เริ่มใช้ โดยอ้างกฎจาก PRD และ [workflows](workflows/README.md)
8. เลือกคำสั่ง checks จาก [Local Development](../../infra/README.md) ตามส่วนที่แก้ บันทึกสิ่งที่ผ่านจริง สิ่งที่ข้าม และสิ่งที่ยังไม่ได้รัน

สถานะงานใช้ `todo → in-progress → review → done`; ใช้ `blocked` เมื่อมี dependency หรือข้อมูลที่จำเป็นขาดอยู่ การเปลี่ยนเป็น `done` ต้องมี implementation/ผลตรวจตามชนิดงาน พร้อมผลตรวจรับของเจ้าของสำหรับสิ่งที่ต้องทดลองใช้

## ปฏิทินส่งมอบ

| ช่วง | เวลาฐานของเจ้าของ | งานเป้าหมาย | จุดตรวจรับ |
|---|---:|---|---|
| 8–11 ก.ย. | 12 ชม. | `FT-01`–`FT-04`, เริ่ม `FT-05` และเตรียม `FT-26` | รู้ข้อจำกัด server, ทดลองส่งระบบ foundation ขึ้นปลายทาง และเริ่ม Auth ได้ |
| 12–13 ก.ย. | 16 ชม. | `FT-05`–`FT-09` | สมัคร/เข้าสู่ระบบ ปรับรหัสผ่าน และสร้างบัญชีการเงินแรกได้ |
| 14–18 ก.ย. | 15 ชม. | `FT-10`–`FT-15`, เริ่ม `FT-27` เมื่อ dependencies พร้อม | จบ milestone แรกบน Dev/Preview |
| 19–20 ก.ย. | 16 ชม. | `FT-16`–`FT-19` | Ledger ครบทั้ง Transfer, Reconciliation และ lifecycle |
| 21–25 ก.ย. | 15 ชม. | `FT-20`–`FT-25`, จบ `FT-26`–`FT-27` | ฟีเจอร์ MVP ครบ พร้อมระบบ backup/cleanup สำหรับทดสอบ release |
| 26–27 ก.ย. | 16 ชม. | `FT-28`–`FT-32` | ตรวจระบบรวมและซ้อม release/restore พร้อมบันทึกผล |
| 28–30 ก.ย. | 9 ชม. | `FT-33`–`FT-34` | แก้ข้อบกพร่อง ตรวจรับ และเปิดใช้งานเมื่อผ่าน Definition of Done |
| **รวม** | **99 ชม.** | | |

งาน operations ที่เริ่มระหว่างพัฒนานับรวมในงบเวลาของช่วงนั้น ไม่ใช่งานเพิ่มเติมที่อยู่นอก 99 ชั่วโมง ช่วง 26–30 กันยายนรวม 25 ชั่วโมงสำหรับตรวจระบบ แก้ข้อบกพร่อง และเปิดใช้งาน โดย tests ของแต่ละฟีเจอร์ทำไปก่อนหน้านั้นแล้ว

หลังวันที่ 25 หยุดเพิ่มขอบเขตฟีเจอร์และเน้นแก้ข้อบกพร่อง หาก checkpoint ไม่ผ่าน ให้รายงานงานคงเหลือ เหตุที่ติด และผลต่อเป้าหมายวันที่ 30 ทันที การปรับขอบเขตหรือวันส่งมอบเป็นการตัดสินใจของเจ้าของ และต้องไม่เรียกระบบว่า MVP พร้อมใช้งานหากยังไม่ผ่าน PRD ส่วน 19

## งานย่อย

คอลัมน์ “รอก่อน” ระบุ dependency ที่ต้องผ่านเพื่อให้งานนั้นตรวจรับได้ การสำรวจหรือเตรียมสิ่งที่ไม่ขึ้นกับ dependency ทำล่วงหน้าได้ แต่ห้ามอ้างว่าเสร็จแล้วก่อนเชื่อมและตรวจครบ

### A. เตรียมเส้นทางพัฒนาและ deployment — 8–11 ก.ย.

อ้างอิง [Local Development](../../infra/README.md), [Backend Architecture](../architecture/backend-architecture.md), [Frontend Architecture](../architecture/frontend-architecture.md) และ PRD ส่วน 12, 13, 16

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-01` | สำรวจ shared server และเตรียมข้อมูลส่งมอบ: OS/runtime, PostgreSQL version, CPU/RAM/disk ที่เหลือ, proxy/domain, access, backup destination และ repository ปลายทาง | — | มีบันทึก topology/ทรัพยากรและข้อมูลที่ยังขาด ระบุวิธีแยกโปรเจกต์และพื้นที่ทดสอบ restore โดยไม่รบกวนข้อมูลเดิม; ข้อมูลเข้าถึงจัดการผ่านช่องทางที่เหมาะสม |
| `FT-02` | เตรียม build/CI และทดลอง deploy foundation เชื่อม PostgreSQL เดิมด้วย database/user แยก | `FT-01` | ยืนยัน pipeline ที่รันจริงและ health ผ่าน HTTPS ของปลายทาง ใช้ runtime secrets แยก environment; build บนเครื่องพัฒนาหรือ CI และ deploy artifact โดยไม่เพิ่มภาระ build บน shared server; ตรวจผลต่อโปรเจกต์เดิม |
| `FT-03` | วาง Auth persistence, migration runner และ generated contract pipeline สำหรับ consumer แรก | — | Migrations ของ `users`, `sessions`, security/rate-limit state ที่เลือกใช้ทำงานบน DB ว่างและรันซ้ำได้ตาม version; readiness ตรวจ schema ที่ API ต้องใช้; Go DTO generation เชื่อม health transport เดิมเป็น consumer แรกและมี drift check ก่อนเพิ่ม Auth contracts ในงานถัดไป |
| `FT-04` | วาง Auth request boundary และ UI shell ที่หน้า Auth/Onboarding จะใช้: transports, CSRF, cookie policy, error model, session lookup, rate-limit guard, responsive shell และ theme | `FT-03` | ทดสอบ request protection และ safe error contract ได้ทั้ง server/browser runtime; shell มีภาษาไทยและ theme ตาม PRD; public/protected route boundary พร้อมให้ `FT-05`–`FT-08` เชื่อมใช้งาน |

ใน `FT-03` ใช้ [Database Design](../database/database-design.md) เป็น baseline เพิ่มเฉพาะ schema ที่ consumer ต้องใช้ รักษาลำดับ prerequisite migrations เมื่อเพิ่ม Finance entities และอัปเดตเอกสารตาม implementation จริง

### B. Auth และข้อมูลตั้งต้น — 12–13 ก.ย.

อ้างอิง `AUTH-*`, `ONB-*`, `ACC-*`, `CAT-*`, `SET-04` และ workflows [Auth](workflows/02-authentication-session/README.md), [Password Change](workflows/03-password-change/README.md), [Onboarding](workflows/04-onboarding/README.md)

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-05` | สมัครสมาชิกครบ DB → API → UI พร้อม validation, password hashing, session creation และ Sign Up toggle | `FT-04` | สมัครแล้วได้รับ session; toggle/ข้อมูลซ้ำ/validation/rate-limit/rollback paths ผ่าน ไม่เกิด user หรือ session บางส่วน; ยังไม่ถือว่า Onboarding ครบจน `FT-08` ผ่าน |
| `FT-06` | Login, Logout และ session lifecycle รวม protected routes | `FT-05` | Login ได้ทั้ง email/username, expiry/rotation/logout และ generic failure ผ่าน; request หลัง session ใช้ไม่ได้ถูกปฏิเสธ; UI reset state ตาม session boundary |
| `FT-07` | โปรไฟล์แบบ read-only และเปลี่ยนรหัสผ่าน | `FT-06` | แสดง username/email และเปลี่ยนรหัสผ่านตาม PRD; session เดิมทั้งหมดใช้ต่อไม่ได้; validation และ security-event tests ผ่าน |
| `FT-08` | Onboarding: เตรียมหมวดหมู่ต่อผู้ใช้ สร้างบัญชีการเงินแรก และหน้าภาพรวมเริ่มต้น | `FT-06` | ผู้ใช้ใหม่ไปถึงหน้าภาพรวมหลังสร้างบัญชี; หมวดเริ่มต้นไม่ซ้ำเมื่อ retry; ยอดตั้งต้นแสดงได้และไม่เป็น income; มี user-isolation tests บน finance entity แรก |
| `FT-09` | เพิ่ม/อ่าน/แก้บัญชีการเงินที่ยังไม่มีธุรกรรม พร้อม Money/Date-Time adapters และ version | `FT-08` | สร้างหลายบัญชีได้ แสดงชื่อ/ประเภท/ยอดตั้งต้นและเวลาได้ตรงตาม PRD; validation, ownership และ stale-version path ผ่าน; lifecycle หลังมีธุรกรรมตรวจเพิ่มใน `FT-18` |

**Checkpoint 13 ก.ย.:** เจ้าของทดลองสมัคร Login/Logout เปลี่ยนรหัสผ่าน และสร้างบัญชีการเงิน พร้อมตรวจผล foundation deployment ของ `FT-02` ประเมินเวลาที่เหลือจากงานที่ผ่านจริง

### C. บันทึกประจำวันและ milestone แรก — 14–18 ก.ย.

อ้างอิง `TXN-*`, `CON-*`, PRD ส่วน 9 และ workflows [Income/Expense](workflows/07-create-income-expense/README.md), [Transaction List](workflows/13-transaction-list/README.md), [Edit](workflows/09-edit-transaction/README.md), [Delete/Undo](workflows/10-delete-undo/README.md)

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-10` | เพิ่ม Income พร้อม transaction persistence, idempotency และ account-lock protocol รวมรายการ/ยอดพื้นฐานให้ตรวจผลได้ | `FT-09` | บันทึกแล้วเห็นรายการและยอด; duplicate retry, payload conflict, rollback และ concurrent create ผ่าน; ownership constraints ใช้จริงตั้งแต่ migration แรกของธุรกรรม |
| `FT-11` | เพิ่ม Expense และพฤติกรรมฟอร์มบันทึกบน Mobile | `FT-10` | รายจ่ายใช้หมวดถูกประเภทและลด balance ถูกต้อง; validation/negative-balance warning ผ่าน; ฟอร์มจำบัญชีล่าสุดและจัดหมวดที่ใช้บ่อยตาม PRD พร้อมทดสอบ retry ของ Expense |
| `FT-12` | Transaction list: ค้นหา กรอง เรียง แบ่งหน้า และ URL state | `FT-11` | ตัวกรองใช้ร่วมกันได้ เปิด URL ซ้ำแล้วได้ state เดิม; pagination/sort เสถียรและ query แยกผู้ใช้; ตรวจเวลาและวันที่ขอบเขต |
| `FT-13` | แก้ Income/Expense แบบ atomic พร้อม version conflict และรักษาค่าฟอร์ม | `FT-12` | ย้ายจำนวน/บัญชี/หมวด/เวลา/ประเภทที่รองรับแล้วได้ถูกต้อง; stale update ไม่เขียนทับและค่าฟอร์มไม่หาย; ผลต่อบัญชีเดิม/ใหม่และ locks ผ่าน tests; Transfer ต่อใน `FT-16` |
| `FT-14` | ลบธุรกรรมพร้อม confirmation, Undo และ cleanup หลังหมดอายุ | `FT-13` | ลบแล้วรายการ/ยอดเปลี่ยนทันที Undo ภายใน 10 วินาทีคืนได้; expiry/token/ownership/cleanup race และ error contract ก่อน–หลัง cleanup ผ่าน; ไม่สร้าง trash UI |
| `FT-15` | ตรวจรับ milestone แรกบน Dev/Preview | `FT-02`, `FT-07`, `FT-14` | เจ้าของทดลองครบตั้งแต่ Sign Up ถึงแก้/ลบ/Undo; ทดสอบ isolation ด้วยสองผู้ใช้และเทียบยอดจากชุดข้อมูลที่ตรวจด้วยมือได้; บันทึก defects และผล checks จริง |

**Checkpoint 18 ก.ย.:** milestone แรกต้องทดลองใช้ได้ครบตามขอบเขตที่ตกลง และไม่มียอดผิดหรือรายการซ้ำที่ทราบอยู่ การผ่านช่วงนี้ยังไม่ใช่การผ่าน MVP ทั้งหมด

### D. Ledger ครบขอบเขต — 19–20 ก.ย.

อ้างอิง workflows [Financial Account Lifecycle](workflows/05-account-lifecycle/README.md), [Category Lifecycle](workflows/06-category-lifecycle/README.md), [Transfer](workflows/08-transfer/README.md), [Reconciliation](workflows/11-reconciliation/README.md) และ [Concurrency](../architecture/diagrams/15-idempotency-concurrency/README.md)

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-16` | Transfer รวม create, เปลี่ยนประเภทธุรกรรม, delete/Undo และผลต่อรายการ/ยอด | `FT-13`, `FT-14` | บัญชีต้นทาง/ปลายทางเปลี่ยนพร้อมกันและยอดรวมคงเดิม; การแปลงชนิดคง transaction ID; retry, rollback และโอนสวนทางผ่าน; delete/Undo คืนทั้ง logical transaction |
| `FT-17` | Reconciliation และ Adjustment | `FT-13`, `FT-14` | รองรับส่วนต่างบวก/ลบและ no-op; คำนวณจาก fresh balance หลัง lock; concurrent mutation/retry ผ่าน; แก้เหตุผลและลบ/reconcile ใหม่ตาม PRD โดยไม่ปนเป็น income/expense |
| `FT-18` | Financial Account lifecycle หลังมีธุรกรรม: edit guards, archive/unarchive และ delete eligibility | `FT-09`, `FT-16`, `FT-17` | กฎบัญชี active สุดท้าย, ชื่อชน, archived references, ยอดตั้งต้น/วันที่เริ่มติดตาม และคำเตือนครบ; ประวัติและยอดคงเดิม; mutation พร้อมกันไม่ทำให้ invariant หลุด |
| `FT-19` | Category lifecycle: สร้าง ปรับแต่ง archive/unarchive และ delete eligibility | `FT-11`, `FT-13`, `FT-14` | หมวดระบบและ uniqueness ถูกบังคับ; รายการใหม่/เก่ารองรับ archived references ตาม PRD; validation และ concurrent category/transaction mutation ผ่าน; budget interaction ตรวจร่วมกับ `FT-21`–`FT-22` |

FT-17A/B มี Backend/UI แล้ว. C เพิ่มเครื่องมือตรวจรับ 54 cases กับ independent money/row/version oracle และ native lock/failure proofs ตาม [FT-17 validation](ft-17-validation.md). Parent ยังเปิดจน current evidence และ owner aggregate acceptance ครบ ไม่ใช้การมี source tests หรือ green CI ขณะพัก runtime แทนการตรวจรับ

### E. Dashboard, Budget และ Reports — 21–25 ก.ย.

อ้างอิง `DASH-*`, `BUD-*`, `REP-*`, `SET-*` และ workflows [Budget](workflows/12-budget/README.md), [Dashboard/Reports](workflows/14-dashboard-reports/README.md)

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-20` | Dashboard รายเดือนและ balance as-of จาก read models | `FT-16`, `FT-17`, `FT-18`, `FT-19` | summary, หมวดรายจ่าย, รายการล่าสุดและยอดบัญชีตรงกับชุดข้อมูลอ้างอิง; แยก active/archived และตรวจเดือนเก่า/ขอบเขต Asia/Bangkok; empty states ใช้งานได้ |
| `FT-21` | ตั้ง/แก้ Monthly Budget พร้อม usage และ threshold states | `FT-19` | วงเงินและยอดใช้จริงแยกถูกต้อง; ไม่มีงบ/ถึงเกณฑ์/เกินงบแสดงตรง PRD; version conflict และ expense edit/delete/Undo กระทบ usage ถูกต้อง; เกินงบไม่บล็อกรายจ่าย |
| `FT-22` | คัดลอก Budget และแก้งบย้อนหลัง | `FT-21` | ข้าม archived categories และแจ้งผล; ไม่คัดลอกยอดใช้จริง; คำเตือน/เวลาที่แก้ย้อนหลังและ conflict paths ผ่าน |
| `FT-23` | Reports พร้อมช่วงเวลา ตัวกรอง chart/table และ drill-down | `FT-12`, `FT-20` | ตัวเลข/กราฟ/รายการใช้ filter เดียวกัน; สูตร preset/custom range และเดือนที่ไม่มีข้อมูลตรง PRD; ไม่รวม Transfer/Adjustment เป็นรายรับ–รายจ่าย; chart มีทางอ่านข้อความหรือตาราง |
| `FT-24` | เก็บ Settings, navigation และ UX ให้สอดคล้องทั้งแอป | `FT-07`, `FT-18`, `FT-19`, `FT-20`, `FT-22`, `FT-23` | ทุกหน้าที่ PRD กำหนดเข้าถึงได้ตาม Mobile/iPad/Desktop navigation; theme, session reset, loading/error/empty state สอดคล้อง; ไม่มีเมนู Post-MVP ที่ทำให้เข้าใจผิด |
| `FT-25` | ตรวจความครบของ functional requirements และผลทางการเงินข้ามฟีเจอร์ | `FT-15`, `FT-24` | จับคู่ทุก requirement กลุ่ม `AUTH/ONB/ACC/CAT/TXN/DASH/BUD/REP/SET/CON` กับ implementation และผลทดสอบ; ตรวจ edit/delete/Undo/archived references กับ Dashboard/Budget/Reports ร่วมกัน; defects มีงานติดตามชัดเจน |

**Checkpoint 25 ก.ย.:** ตั้งเป้าฟีเจอร์ครบและ `FT-26`–`FT-27` พร้อมสำหรับ release validation ตรวจรายการคงเหลือก่อนเข้าสู่ช่วงทดสอบรวม โดย Definition of Done ฉบับเต็มยังต้องผ่านงาน F–G

### F. Operations ที่ทำระหว่างพัฒนา — เริ่มช่วงแรก จบก่อน 26 ก.ย.

อ้างอิง PRD ส่วน 13, 16 และ [Operations Workflow](../architecture/diagrams/16-operations/README.md)

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-26` | เตรียม automated encrypted backup, retention และขั้นตอน restore | `FT-02`, `FT-03` | ตั้งเวลา/ปลายทาง/สิทธิ์และตรวจการเข้ารหัสตาม PRD; เก็บอย่างน้อย 30 วัน; ทดสอบ backup failure และ restore ข้อมูลตัวอย่างลงฐานข้อมูลแยก โดยไม่นับว่าเป็นการซ้อมข้อมูลครบระบบใน `FT-31` |
| `FT-27` | จัดเวลา cleanup, log retention และตรวจพบ operational failures | `FT-06`, `FT-10`, `FT-14` | expiry cleanup ของ sessions/idempotency/rate-limit state และงาน Undo ทำงานตาม policy ของแต่ละชนิด; security/application log retention ครบ; success/failure path และการแจ้งปัญหาตรวจได้โดยไม่ log ข้อมูลอ่อนไหว |

### G. ตรวจระบบ แก้ข้อบกพร่อง และเปิดใช้งาน — 26–30 ก.ย.

อ้างอิง PRD ส่วน 14–16 และ **ส่วน 19: Definition of Done** การตรวจช่วงนี้รวบรวมหลักฐานจาก tests ที่มีอยู่และเพิ่มเฉพาะช่องว่างที่ยังไม่ครอบคลุม

| ID | งานและขอบเขต | รอก่อน | เกณฑ์ตรวจรับเฉพาะงาน |
|---|---|---|---|
| `FT-28` | Critical E2E และ accessibility/compatibility ของทั้งแอป | `FT-25` | ตรวจ Mobile portrait, iPad portrait/landscape และ Desktop; มีผลตรวจ keyboard/focus/labels/contrast และ Safari/iPad ตาม PRD; แยก automated results จาก manual results |
| `FT-29` | Performance และ resource validation บน shared server | `FT-25` | ทดสอบข้อมูลตัวแทนตาม PRD ตรวจ API/UI performance, query plans, indexes, connection pool และ CPU/RAM/disk รวมกับโปรเจกต์เดิม; บันทึกปัญหาและปรับจากค่าที่วัดจริง |
| `FT-30` | Security/privacy review ของเส้นทาง deployment จริง | `FT-25`, `FT-27` | ตรวจ final HTTP responses, session/cookie/CSRF/rate-limit, secrets และ log redaction พร้อมผล ownership tests; ปิดข้อบกพร่องที่ขัด PRD ก่อน release |
| `FT-31` | ซ้อม backup/restore ด้วยข้อมูลครบทุกฟีเจอร์ | `FT-25`, `FT-26` | Restore ลงฐานข้อมูลว่างที่แยกจากโปรเจกต์เดิม; ตรวจ login, จำนวนบัญชี/ธุรกรรมและยอดที่คำนวณใหม่; บันทึกวัน ผล ระยะเวลา และหลักฐาน RPO/RTO ตาม PRD พร้อมวิธีซ้อมครั้งถัดไป |
| `FT-32` | ซ้อม release candidate และเขียน runbook ตามขั้นตอนที่ตรวจจริง | `FT-25`, `FT-26`, `FT-27` | migrations ทำงานก่อน API ใหม่และ readiness สะท้อน schema; ตรวจ HTTPS, health, background jobs, monitoring และขั้นตอน rollback/forward-fix ที่เข้ากับ migrations; ไม่มีคำสั่งที่ยังไม่เคยตรวจถูกอ้างว่าใช้ได้ |
| `FT-33` | แก้ defects จาก release validation และตรวจซ้ำตามผลกระทบ | `FT-28`, `FT-29`, `FT-30`, `FT-31`, `FT-32` | แยกแต่ละ defect เป็นงานลูกพร้อม reproduction และเกณฑ์ผ่าน; rerun checks ที่ได้รับผลกระทบ; ไม่มี known correctness/security defect หรือ P0 ที่ยังไม่ผ่าน |
| `FT-34` | ตรวจรับ Definition of Done และเปิดใช้งานจริง | `FT-33` | เจ้าของทดลอง flow หลักและตรวจหลักฐาน PRD ส่วน 19 ครบ; deploy แล้ว smoke/health และงาน operations ผ่าน; บันทึก release, known limitations ที่ไม่ขัด P0 และวิธีดูแลระบบ |

ข้อบกพร่องที่พบแก้ได้ทันทีระหว่าง `FT-28`–`FT-32`; dependency ของ `FT-33` หมายถึงเงื่อนไขปิดรายการตรวจ release ทั้งหมด ไม่ได้บังคับให้รอทุกการตรวจจบจึงเริ่มแก้

## ความครอบคลุม requirements

ตารางนี้ระบุเจ้าของงานในแผน รายละเอียดกฎและ acceptance criteria ให้อ่าน [PRD](prd-thai.md) โดยตรง ระหว่าง implement ให้แทนช่วงรหัสด้วยหลักฐานระดับ requirement ใน `FT-25` และ `FT-34`

| กลุ่มใน PRD | งานหลักที่รับผิดชอบ |
|---|---|
| `AUTH-01`–`AUTH-21` | `FT-03`–`FT-07`, `FT-30` |
| `ONB-01`–`ONB-05` | `FT-05`, `FT-08`, `FT-20` |
| `ACC-01`–`ACC-17` | `FT-08`–`FT-09`, `FT-10`–`FT-18`, `FT-20` |
| `CAT-01`–`CAT-12` | `FT-08`, `FT-11`, `FT-13`, `FT-16`, `FT-19`, `FT-21`–`FT-22` |
| `TXN-01`–`TXN-28` | `FT-10`–`FT-17`, `FT-20`–`FT-23`, `FT-27` |
| `DASH-01`–`DASH-09` | `FT-08` สำหรับหน้าตั้งต้น, `FT-20` สำหรับขอบเขตเต็ม |
| `BUD-01`–`BUD-12` | `FT-21`–`FT-22`, `FT-25` |
| `REP-01`–`REP-11` | `FT-23`, `FT-25`, `FT-29` |
| `SET-01`–`SET-05` | `FT-04`, `FT-07`, `FT-18`–`FT-19`, `FT-24` |
| `CON-01`–`CON-08` | `FT-09`–`FT-14`, `FT-16`–`FT-19`, `FT-21`–`FT-22`, `FT-25` |
| ส่วน 9–12: business rules, data/API contract และ architecture | งานที่เป็นเจ้าของ entity/flow ทุกงาน ร่วมกับ `FT-03`–`FT-04` และ `FT-25` |
| ส่วน 13: security/privacy | `FT-02`–`FT-07`, ทุก finance slice, `FT-26`–`FT-27`, `FT-30` |
| ส่วน 14–15: non-functional requirements และ testing | ทุก feature slice, `FT-25`, `FT-28`–`FT-30` |
| ส่วน 16: operations | `FT-01`–`FT-03`, `FT-14`, `FT-26`–`FT-27`, `FT-31`–`FT-32`, `FT-34` |
| ส่วน 19: Definition of Done | `FT-34` รวมหลักฐานจากทุกงาน |

## Checklist ที่ใช้กับงานย่อยแต่ละงาน

- [ ] ระบุ user-visible outcome หรือผลลัพธ์ infrastructure ที่ต้องส่งมอบหนึ่งเรื่อง
- [ ] อ่าน PRD/workflow/architecture ที่เกี่ยวข้อง และตรวจสถานะ dependency จริง
- [ ] ระบุสิ่งที่อยู่ในงานและสิ่งที่จะต่อในงานถัดไป โดยไม่ถือว่างานถัดไปเสร็จแล้ว
- [ ] เพิ่ม schema/API/UI เฉพาะที่ผลลัพธ์นั้นต้องใช้ พร้อมรักษา contract ระหว่างฝั่ง
- [ ] ทดสอบ success, validation และ failure/concurrency paths ที่เกี่ยวข้อง
- [ ] อัปเดตเอกสาร implementation และ generated output ที่ต้องสอดคล้องกัน
- [ ] บันทึกคำสั่งและผลตรวจจริง รวมสิ่งที่ข้ามหรือยังไม่ได้รัน
- [ ] ตรวจ diff ไม่ให้ปนงานอื่น แล้วให้เจ้าของทดลองใช้หรือตรวจหลักฐานตามชนิดงาน

## งานแรกที่หยิบทำ

เริ่ม `FT-01` เพื่อยืนยันข้อจำกัดของ server และข้อมูล deployment ขณะเดียวกันงาน local ที่ไม่รอ server คือ `FT-03` เตรียม Auth persistence/migrations และ contract pipeline ให้ consumer แรก จากนั้นเดินตาม dependencies ไป `FT-04` และ `FT-05` จนมี Sign Up ที่ทดลองผ่าน UI ได้

ก่อนเริ่มแต่ละงานให้อัปเดตสถานะจริงและแตกงานลูกเฉพาะเมื่อจำเป็น แผนฉบับนี้บันทึก baseline และ backlog; สถานะ implementation ปัจจุบันให้ยึดตาราง “สถานะที่ตรวจจาก repository” และ README ของแต่ละส่วน ไม่อนุมานว่างานถัดไปเสร็จจากรายการในแผน

## การติดตามงานบน Linear

สร้าง [Finance Tracker MVP](https://linear.app/parinyadagon/project/finance-tracker-mvp-94c9741686e3) ในทีม Parinyadagon แล้วเมื่อ 2026-09-08 ประกอบด้วย 34 issues และ 5 milestones เป้าหมายวันที่ 13, 18, 20, 25 และ 30 กันยายน ทุก issue เริ่มที่ Todo และเชื่อม dependency ตามตารางงานย่อยไว้แล้ว

ใช้ Linear ติดตามสถานะงานรายวันและ blockers ส่วนเอกสารนี้เก็บ baseline ของแผนและ dependency ที่ตกลงไว้ หากเปลี่ยนขอบเขตหรือลำดับส่งมอบให้อัปเดตเอกสารด้วย PRD ยังคงเป็น source of truth ของ requirements

Linear ใช้รหัสของทีม `PAR-*` จึงเก็บรหัส `FT-*` ไว้ในชื่อและรายละเอียด issue เพื่อเชื่อมกับแผน โดยไม่ได้เปลี่ยนรหัสงานในเอกสาร

| Linear issue | รหัสในแผน |
|---|---|
| [PAR-116](https://linear.app/parinyadagon/issue/PAR-116/ft-01-%E0%B8%AA%E0%B8%B3%E0%B8%A3%E0%B8%A7%E0%B8%88-shared-server-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%82%E0%B8%AD%E0%B8%A1%E0%B8%A5-deployment) | `FT-01` |
| [PAR-117](https://linear.app/parinyadagon/issue/PAR-117/ft-02-%E0%B9%80%E0%B8%95%E0%B8%A3%E0%B8%A2%E0%B8%A1-ci-%E0%B9%81%E0%B8%A5%E0%B8%B0-deploy-foundation) | `FT-02` |
| [PAR-118](https://linear.app/parinyadagon/issue/PAR-118/ft-03-%E0%B8%A7%E0%B8%B2%E0%B8%87-auth-persistence-migrations-%E0%B9%81%E0%B8%A5%E0%B8%B0-generated-contracts) | `FT-03` |
| [PAR-119](https://linear.app/parinyadagon/issue/PAR-119/ft-04-%E0%B9%80%E0%B8%95%E0%B8%A3%E0%B8%A2%E0%B8%A1-auth-request-boundary-%E0%B9%81%E0%B8%A5%E0%B8%B0-ui-shell) | `FT-04` |
| [PAR-120](https://linear.app/parinyadagon/issue/PAR-120/ft-05-%E0%B8%AA%E0%B8%A1%E0%B8%84%E0%B8%A3%E0%B8%AA%E0%B8%A1%E0%B8%B2%E0%B8%8A%E0%B8%81%E0%B8%9E%E0%B8%A3%E0%B8%AD%E0%B8%A1%E0%B8%AA%E0%B8%A3%E0%B8%B2%E0%B8%87-session-%E0%B9%81%E0%B8%9A%E0%B8%9A-atomic) | `FT-05` |
| [PAR-121](https://linear.app/parinyadagon/issue/PAR-121/ft-06-login-logout-%E0%B9%81%E0%B8%A5%E0%B8%B0-session-lifecycle) | `FT-06` |
| [PAR-122](https://linear.app/parinyadagon/issue/PAR-122/ft-07-%E0%B9%82%E0%B8%9B%E0%B8%A3%E0%B9%84%E0%B8%9F%E0%B8%A5%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B9%80%E0%B8%9B%E0%B8%A5%E0%B8%A2%E0%B8%99%E0%B8%A3%E0%B8%AB%E0%B8%AA%E0%B8%9C%E0%B8%B2%E0%B8%99) | `FT-07` |
| [PAR-123](https://linear.app/parinyadagon/issue/PAR-123/ft-08-onboarding-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%9A%E0%B8%8D%E0%B8%8A%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%87%E0%B8%99%E0%B9%81%E0%B8%A3%E0%B8%81) | `FT-08` |
| [PAR-124](https://linear.app/parinyadagon/issue/PAR-124/ft-09-%E0%B9%80%E0%B8%9E%E0%B8%A1%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B9%81%E0%B8%81%E0%B8%9A%E0%B8%8D%E0%B8%8A%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%87%E0%B8%99%E0%B8%81%E0%B8%AD%E0%B8%99%E0%B8%A1%E0%B8%98%E0%B8%A3%E0%B8%81%E0%B8%A3%E0%B8%A3%E0%B8%A1) | `FT-09` |
| [PAR-125](https://linear.app/parinyadagon/issue/PAR-125/ft-10-%E0%B9%80%E0%B8%9E%E0%B8%A1-income-%E0%B8%9E%E0%B8%A3%E0%B8%AD%E0%B8%A1-idempotency-%E0%B9%81%E0%B8%A5%E0%B8%B0-account-locking) | `FT-10` |
| [PAR-126](https://linear.app/parinyadagon/issue/PAR-126/ft-11-%E0%B9%80%E0%B8%9E%E0%B8%A1-expense-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%9F%E0%B8%AD%E0%B8%A3%E0%B8%A1%E0%B8%9A%E0%B8%99%E0%B8%97%E0%B8%81%E0%B8%9A%E0%B8%99-mobile) | `FT-11` |
| [PAR-127](https://linear.app/parinyadagon/issue/PAR-127/ft-12-%E0%B8%84%E0%B8%99%E0%B8%AB%E0%B8%B2-%E0%B8%81%E0%B8%A3%E0%B8%AD%E0%B8%87-%E0%B9%80%E0%B8%A3%E0%B8%A2%E0%B8%87-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B9%81%E0%B8%9A%E0%B8%87%E0%B8%AB%E0%B8%99%E0%B8%B2%E0%B8%98%E0%B8%A3%E0%B8%81%E0%B8%A3%E0%B8%A3%E0%B8%A1) | `FT-12` |
| [PAR-128](https://linear.app/parinyadagon/issue/PAR-128/ft-13-%E0%B9%81%E0%B8%81-incomeexpense-%E0%B8%9E%E0%B8%A3%E0%B8%AD%E0%B8%A1-version-conflict) | `FT-13` |
| [PAR-129](https://linear.app/parinyadagon/issue/PAR-129/ft-14-%E0%B8%A5%E0%B8%9A%E0%B8%98%E0%B8%A3%E0%B8%81%E0%B8%A3%E0%B8%A3%E0%B8%A1%E0%B8%9E%E0%B8%A3%E0%B8%AD%E0%B8%A1-undo-%E0%B9%81%E0%B8%A5%E0%B8%B0-cleanup) | `FT-14` |
| [PAR-130](https://linear.app/parinyadagon/issue/PAR-130/ft-15-%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88%E0%B8%A3%E0%B8%9A-milestone-%E0%B9%81%E0%B8%A3%E0%B8%81%E0%B8%9A%E0%B8%99-devpreview) | `FT-15` |
| [PAR-131](https://linear.app/parinyadagon/issue/PAR-131/ft-16-transfer-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%9B%E0%B8%A5%E0%B8%A2%E0%B8%99%E0%B8%9B%E0%B8%A3%E0%B8%B0%E0%B9%80%E0%B8%A0%E0%B8%97%E0%B8%98%E0%B8%A3%E0%B8%81%E0%B8%A3%E0%B8%A3%E0%B8%A1) | `FT-16` |
| [PAR-132](https://linear.app/parinyadagon/issue/PAR-132/ft-17-reconciliation-%E0%B9%81%E0%B8%A5%E0%B8%B0-adjustment) | `FT-17` |
| [PAR-133](https://linear.app/parinyadagon/issue/PAR-133/ft-18-financial-account-lifecycle-%E0%B9%81%E0%B8%A5%E0%B8%B0-archived-references) | `FT-18` |
| [PAR-134](https://linear.app/parinyadagon/issue/PAR-134/ft-19-category-lifecycle-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%AB%E0%B8%A1%E0%B8%A7%E0%B8%94%E0%B8%A3%E0%B8%B0%E0%B8%9A%E0%B8%9A) | `FT-19` |
| [PAR-135](https://linear.app/parinyadagon/issue/PAR-135/ft-20-dashboard-%E0%B8%A3%E0%B8%B2%E0%B8%A2%E0%B9%80%E0%B8%94%E0%B8%AD%E0%B8%99%E0%B9%81%E0%B8%A5%E0%B8%B0-balance-as-of) | `FT-20` |
| [PAR-136](https://linear.app/parinyadagon/issue/PAR-136/ft-21-monthly-budget-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%AA%E0%B8%96%E0%B8%B2%E0%B8%99%E0%B8%B0%E0%B8%A2%E0%B8%AD%E0%B8%94%E0%B9%83%E0%B8%8A%E0%B8%88%E0%B8%A3%E0%B8%87) | `FT-21` |
| [PAR-137](https://linear.app/parinyadagon/issue/PAR-137/ft-22-%E0%B8%84%E0%B8%94%E0%B8%A5%E0%B8%AD%E0%B8%81-budget-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B9%81%E0%B8%81%E0%B8%87%E0%B8%9A%E0%B8%A2%E0%B8%AD%E0%B8%99%E0%B8%AB%E0%B8%A5%E0%B8%87) | `FT-22` |
| [PAR-138](https://linear.app/parinyadagon/issue/PAR-138/ft-23-reports-filters-%E0%B9%81%E0%B8%A5%E0%B8%B0-drill-down) | `FT-23` |
| [PAR-139](https://linear.app/parinyadagon/issue/PAR-139/ft-24-%E0%B9%80%E0%B8%81%E0%B8%9A-settings-navigation-%E0%B9%81%E0%B8%A5%E0%B8%B0-ux-%E0%B9%83%E0%B8%AB%E0%B8%84%E0%B8%A3%E0%B8%9A) | `FT-24` |
| [PAR-140](https://linear.app/parinyadagon/issue/PAR-140/ft-25-%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88-functional-requirements-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%9C%E0%B8%A5%E0%B8%97%E0%B8%B2%E0%B8%87%E0%B8%81%E0%B8%B2%E0%B8%A3%E0%B9%80%E0%B8%87%E0%B8%99%E0%B8%82%E0%B8%B2%E0%B8%A1%E0%B8%9F%E0%B9%80%E0%B8%88%E0%B8%AD%E0%B8%A3) | `FT-25` |
| [PAR-141](https://linear.app/parinyadagon/issue/PAR-141/ft-26-%E0%B9%80%E0%B8%95%E0%B8%A3%E0%B8%A2%E0%B8%A1-automated-encrypted-backup-%E0%B9%81%E0%B8%A5%E0%B8%B0-restore) | `FT-26` |
| [PAR-142](https://linear.app/parinyadagon/issue/PAR-142/ft-27-%E0%B8%95%E0%B8%87%E0%B9%80%E0%B8%A7%E0%B8%A5%E0%B8%B2-cleanup-log-retention-%E0%B9%81%E0%B8%A5%E0%B8%B0-monitoring) | `FT-27` |
| [PAR-143](https://linear.app/parinyadagon/issue/PAR-143/ft-28-%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88-critical-e2e-accessibility-%E0%B9%81%E0%B8%A5%E0%B8%B0-safariipad) | `FT-28` |
| [PAR-144](https://linear.app/parinyadagon/issue/PAR-144/ft-29-%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88-performance-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%97%E0%B8%A3%E0%B8%9E%E0%B8%A2%E0%B8%B2%E0%B8%81%E0%B8%A3-shared-server) | `FT-29` |
| [PAR-145](https://linear.app/parinyadagon/issue/PAR-145/ft-30-%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88-securityprivacy-%E0%B8%9A%E0%B8%99-deployment-%E0%B8%88%E0%B8%A3%E0%B8%87) | `FT-30` |
| [PAR-146](https://linear.app/parinyadagon/issue/PAR-146/ft-31-%E0%B8%8B%E0%B8%AD%E0%B8%A1-backuprestore-%E0%B8%94%E0%B8%A7%E0%B8%A2%E0%B8%82%E0%B8%AD%E0%B8%A1%E0%B8%A5%E0%B8%84%E0%B8%A3%E0%B8%9A%E0%B8%97%E0%B8%81%E0%B8%9F%E0%B9%80%E0%B8%88%E0%B8%AD%E0%B8%A3) | `FT-31` |
| [PAR-147](https://linear.app/parinyadagon/issue/PAR-147/ft-32-%E0%B8%8B%E0%B8%AD%E0%B8%A1-release-candidate-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B9%80%E0%B8%82%E0%B8%A2%E0%B8%99-runbook) | `FT-32` |
| [PAR-148](https://linear.app/parinyadagon/issue/PAR-148/ft-33-%E0%B9%81%E0%B8%81-release-defects-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88%E0%B8%8B%E0%B8%B3%E0%B8%95%E0%B8%B2%E0%B8%A1%E0%B8%9C%E0%B8%A5%E0%B8%81%E0%B8%A3%E0%B8%B0%E0%B8%97%E0%B8%9A) | `FT-33` |
| [PAR-149](https://linear.app/parinyadagon/issue/PAR-149/ft-34-%E0%B8%95%E0%B8%A3%E0%B8%A7%E0%B8%88%E0%B8%A3%E0%B8%9A-definition-of-done-%E0%B9%81%E0%B8%A5%E0%B8%B0%E0%B9%80%E0%B8%9B%E0%B8%94%E0%B9%83%E0%B8%8A%E0%B8%87%E0%B8%B2%E0%B8%99%E0%B8%88%E0%B8%A3%E0%B8%87) | `FT-34` |
