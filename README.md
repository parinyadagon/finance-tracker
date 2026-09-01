# Finance Tracker

Finance Tracker คือโครงการออกแบบเว็บแอปติดตามการเงินส่วนบุคคลแบบ private-first สำหรับเจ้าของระบบเพียงคนเดียวในขอบเขต MVP โดยเน้นการบันทึกข้อมูลด้วยตนเอง ความถูกต้องของยอด และการดูภาพรวมได้สะดวกบนมือถือ, iPad และ Desktop

## สถานะโครงการ

Repository นี้อยู่ในช่วงออกแบบผลิตภัณฑ์และจัดทำเอกสาร ยังไม่มี source code หรือคำสั่งสำหรับติดตั้ง รัน และทดสอบระบบ

ขอบเขตที่ได้รับการออกแบบแล้วครอบคลุมการยืนยันตัวตน, บัญชีการเงินหลายบัญชี, รายรับ, รายจ่าย, การโอนเงิน, การปรับยอด, หมวดหมู่, งบประมาณรายเดือน, Dashboard, Reports ตลอดจนแนวทางด้านความถูกต้องของ ledger, concurrency และ operations

## เอกสาร

| เอกสาร | เนื้อหา |
|---|---|
| [Documentation Index](docs/README.md) | สารบัญเอกสารทั้งหมดและลำดับการอ่านที่แนะนำ |
| [Product Requirements Document](docs/product/prd-thai.md) | เป้าหมาย ขอบเขต requirements, business rules และ acceptance criteria ของ MVP |
| [Product Workflows](docs/product/workflows/README.md) | User flows, Mermaid diagrams และ styled diagrams ของ workflow หลัก |
| [Decision Log](docs/decisions/README.md) | เหตุผลและ trade-off ของการตัดสินใจสำคัญข้าม product และ technical concerns |
| [Architecture](docs/architecture/README.md) | เอกสารด้าน concurrency, failure handling และ operations |
| [Database](docs/database/README.md) | จุดรวมเอกสาร data model, constraints, migrations และ ERD |

## ลำดับการอ่านที่แนะนำ

### สำหรับผู้ชม Portfolio

1. เริ่มจาก [PRD](docs/product/prd-thai.md) เพื่อเข้าใจปัญหา เป้าหมาย และขอบเขตผลิตภัณฑ์
2. ดู [Product Workflows](docs/product/workflows/README.md) เพื่อสำรวจเส้นทางใช้งานและการตัดสินใจสำคัญ
3. อ่าน [Architecture](docs/architecture/README.md) เพื่อดูแนวคิดด้านความถูกต้อง ความน่าเชื่อถือ และการดูแลระบบ

### สำหรับนักพัฒนา

1. อ่าน [Documentation Index](docs/README.md) เพื่อดูโครงสร้างเอกสาร
2. ใช้ [PRD](docs/product/prd-thai.md) เป็น source of truth ของ requirements และ business rules
3. อ่าน workflow ที่เกี่ยวข้องก่อนลงรายละเอียดด้าน architecture และ database
4. อ่าน [AGENTS.md](AGENTS.md) สำหรับกติกาการทำงานภายใน repository
