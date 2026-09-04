# DEC-0006 — เปิด Public Registration โดยแยกข้อมูลต่อผู้ใช้

- ID: `DEC-0006`
- Status: `accepted`
- Date: `2026-09-02`
- Category: `product`
- Source: [PRD v1.1](../product/prd-thai.md), Sections 3–8
- Supersedes: [DEC-0001](0001-single-owner-private-first-mvp.md)

MVP เปิดให้ผู้ใช้ทั่วไปลงทะเบียนผ่านหน้าเว็บและเข้าสู่ Onboarding ได้ทันที โดยข้อมูลการเงินทุกส่วนต้องแยกตาม authenticated `user_id` และยังไม่มี invite, role, shared workspace หรือข้อมูลร่วมกัน การเปิด Sign Up ควบคุมได้ด้วย environment setting เพื่อจำกัดผลกระทบเมื่อเกิด abuse โดยไม่ปิดการ Login ของผู้ใช้เดิม

## Considered Options

- Private single-owner ที่สร้างผ่าน CLI — ลดขอบเขต auth แต่ผู้ใช้ทั่วไปเริ่มใช้งานเว็บเองไม่ได้
- Public registration พร้อมพื้นที่ข้อมูลแยกต่อผู้ใช้ — เพิ่ม registration security และ isolation tests แต่ตอบโจทย์การเข้าใช้งานเว็บโดยตรง
- Shared workspace ตั้งแต่ MVP — รองรับ collaboration แต่เพิ่ม role, invitation และ authorization rules เกินขอบเขตที่ยืนยันแล้ว

## Consequences

- Username และ email ต้อง unique ตาม normalization rules และใช้ Login ได้ผ่าน identifier ช่องเดียว
- Sign Up ต้องมี rate limit ตาม IP, field-level duplicate errors และ atomic user/session creation
- Finance queries และ constraints ทุกส่วนต้องบังคับ user isolation; Administrator ไม่มีสิทธิ์อ่านข้อมูลการเงินผ่าน product UI/API
- Owner-creation CLI และ single-owner precondition ถูกถอดออก
