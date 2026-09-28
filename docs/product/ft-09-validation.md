# FT-09D — Full-stack validation และตรวจรับ FT-09

วันที่ตรวจ: 28 กันยายน 2026 · Issue: [PAR-163](https://linear.app/parinyadagon/issue/PAR-163) · Parent: [PAR-124 / FT-09](https://linear.app/parinyadagon/issue/PAR-124)

สถานะ: automated validation บน Windows/Chromium ผ่านแล้ว; ยังรอ PR review และเจ้าของตรวจรับก่อนปิด FT-09D/FT-09 การมีผลตรวจนี้ไม่ได้หมายความว่าทุก requirement ของบัญชีหรือ MVP implement ครบ

## ขอบเขตและหลักฐาน

[PRD](prd-thai.md) เป็น source of truth ส่วน [Account Lifecycle workflow](workflows/05-account-lifecycle/README.md) และ [Database Design](../database/database-design.md) อธิบายเป้าหมายที่กว้างกว่า FT-09 ซึ่งตรวจเฉพาะบัญชีที่ยังไม่มีธุรกรรม

E2E รันผ่าน HTTPS Preview, Go API และ PostgreSQL จริง โดยต่อ [account-management-fixture.ts](../../apps/frontend/test/e2e/account-management-fixture.ts) กับ [account-validation-fixture.ts](../../apps/frontend/test/e2e/account-validation-fixture.ts) ใน [Auth scenario](../../apps/frontend/test/e2e/sign-up.spec.ts) เดิมเพื่อรักษา Sign Up rate-limit fixture

| พฤติกรรมที่ตรวจ | Requirement ที่เกี่ยวข้อง | หลักฐานและข้อจำกัด |
|---|---|---|
| Onboarding → เพิ่มบัญชีธนาคาร/e-Wallet → แก้ทุก field → reload | ONB-02, ONB-03, ONB-05, ACC-01, ACC-02, ACC-10 | ตรวจ request/response, fields ที่แสดง, version เพิ่มครั้งเดียว, จำนวนบัญชีคงเดิมหลังแก้ และบัญชีอื่นไม่เปลี่ยน |
| ยอดตั้งต้นแบบ signed minor units และ Dashboard balance | ACC-03, ACC-05, ACC-17 | เริ่มด้วย −1,250.75 บาท เพิ่ม 1,250.75 บาท แล้วแก้เป็น 2,000.25 บาท; ยอดรวมใหม่ 749.50 บาท Dashboard ยังมีเฉพาะ balance จึงยังตรวจ Income aggregation/Reports หลังมีธุรกรรมไม่ได้ |
| สองอุปกรณ์อ่าน version เดียวกัน | CON-01–05 | ใช้ browser contexts แยกกันพร้อมสำเนา valid session; context แรกบันทึกสำเร็จ context ที่สองได้ 409 พร้อม currentVersion/currentAccount, draft คงอยู่, ห้าม submit จนโหลดล่าสุด และ retry ส่ง version ใหม่ |
| ชื่อซ้ำและ payload ผิด | กฎชื่อบัญชีและ validation ใน PRD | UI แสดง name error และคืน focus โดยเก็บ draft; duplicate PATCH, invalid calendar date และ non-integer minor units ถูกปฏิเสธ; รายการและ version ใน DB ไม่เปลี่ยน |
| ผลบันทึกไม่แน่ชัดและ retry | failure semantics ของ workflow | POST commit จริงแล้ว route ตัด response; status read พบ account ID เดิมเพียงหนึ่งรายการ ไม่มี automatic replay ส่วน request ที่ abort ก่อนถึง API ต้องตรวจสถานะก่อน retry; status read ที่จำลอง 503 ยังไม่เปิด submit |
| สองผู้ใช้และ account gate | ข้อมูลแยกต่อ user_id, ONB-02 | ผู้ใช้ที่ไม่มีบัญชีอ่านได้ `[]`, หน้าจัดการ redirect ไป Onboarding และเพิ่มบัญชีทั่วไปได้ `ONBOARDING_REQUIRED`; cross-owner PATCH ได้ safe `404 NOT_FOUND` โดยไม่มีข้อมูลล่าสุดรั่ว ทั้งสองคนใช้ชื่อบัญชีเดียวกันได้ และ snapshot ของเจ้าของเดิมไม่เปลี่ยน |
| Keyboard และ viewport | ข้อกำหนด UX/accessibility ที่เกี่ยวข้อง | Fixture เดิมตรวจ labels, focus, keyboard activation, validation และ horizontal overflow ที่ 390×844, 768×1024, 1024×768, 1440×900; viewport Chromium ไม่ใช่ผลทดสอบ Safari/อุปกรณ์จริง |

API guard หลัง `first_used_at` มี PostgreSQL integration tests ผ่านในรอบนี้ แต่ใช้ fixture จำลองการใช้งาน เพราะยังไม่มี Transaction API/UI ส่วน archive/unarchive/delete, reconciliation, balance as-of, Budget, Reports และ Dashboard เต็มยังไม่ implement และไม่ได้ตรวจรับใน FT-09

## ผล checks และ TDG

คำสั่งและผลจริง รวมสิ่งที่ข้าม/ยังไม่ได้รัน อยู่ใน [Local Development: ผลตรวจ FT-09D](../../infra/README.md#ผลตรวจ-ft-09d--28-กันยายน-2026)

- Backend unit coverage baseline จาก `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out` คือ 61.3% statement coverage; baseline นี้ยังไม่ได้เปิด PostgreSQL integration fixture
- Frontend ยังไม่มี coverage provider ตาม TDG.md; ใช้ผล Vitest/E2E แทนการกล่าวอ้างเปอร์เซ็นต์ coverage
- TDG helper มี SHA-256 `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรง digest ที่ skill กำหนด จึงไม่ execute helper; อ่าน specification และเขียน assertions ก่อนตรวจ implementation ที่มีอยู่
- รอบแรกผ่าน flow แก้บัญชี แต่ Auth fixture ล้มเหลวหลัง database checks recreate Caddy ระหว่างรัน E2E; รอบใหม่แยก lifecycle ออกจาก browser tests และผ่านครบ ไม่ถือ failure ของ fixture นี้เป็นหลักฐานว่าเจอ defect ของบัญชี
- Assertions ใหม่ผ่าน implementation เดิม จึงไม่มี production code fix ในงานนี้ Commit ใช้ Conventional Commits ตาม AGENTS.md

## Checklist ที่ยังต้องตรวจรับ

- [x] Automated checks และ enabled HTTPS Preview E2E ผ่านตามขอบเขตข้างต้น
- [x] ตรวจ README, PRD, workflow และ database docs; แก้สถานะ UI และ runtime grants ที่คลาดเคลื่อน พร้อมตรวจ relative links
- [ ] PR ของ FT-09D ได้รับ review; ตรวจหลักฐานของ FT-09A–C ประกอบก่อนปิด parent
- [ ] เจ้าของทดลองเพิ่มบัญชีทั้งสามประเภท รวมยอดบวก/ศูนย์/ติดลบ แก้ทุก field และ reload แล้วตรวจยอดรวม
- [ ] เจ้าของทดลอง conflict สองหน้าต่าง ตรวจ draft/ข้อมูลล่าสุดและยืนยันผล
- [ ] บันทึกผลตรวจรับของเจ้าของใน Linear ก่อนเปลี่ยน FT-09D และ parent FT-09 เป็น Done

Linux full CI/race และ Safari/อุปกรณ์จริงยังไม่ได้รันในรอบ local นี้ ไม่ใช้ผลจาก PR ก่อนหน้าแทนผลของ branch FT-09D
