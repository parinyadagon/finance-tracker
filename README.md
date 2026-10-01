# Finance Tracker

Finance Tracker คือโครงการออกแบบเว็บแอปติดตามการเงินที่เปิดให้ผู้ใช้ทั่วไปลงทะเบียนเอง โดยแยกข้อมูลการเงินของแต่ละผู้ใช้ออกจากกัน และเน้นการบันทึกข้อมูลด้วยตนเอง ความถูกต้องของยอด และการดูภาพรวมได้สะดวกบนมือถือ, iPad และ Desktop

## สถานะโครงการ

มี Full Stack Foundation ที่หน้า `/system-status` สำหรับตรวจ `Browser → Next.js → Go API → PostgreSQL` ทั้ง Dev และ Docker Preview แล้ว ส่วน Authentication, business migrations และฟีเจอร์การเงินยังไม่ได้ implement ดูรายละเอียดใน [README ของ Backend](apps/backend/README.md), [README ของ Frontend](apps/frontend/README.md) และผลตรวจใน [Local Development](infra/README.md#ผลตรวจและ-github-actions)

ขอบเขตที่ได้รับการออกแบบแล้วครอบคลุมการยืนยันตัวตน, บัญชีการเงินหลายบัญชี, รายรับ, รายจ่าย, การโอนเงิน, การปรับยอด, หมวดหมู่, งบประมาณรายเดือน, Dashboard, Reports ตลอดจนแนวทางด้านความถูกต้องของ ledger, concurrency และ operations

## เริ่มใช้งาน

ทำตาม [คู่มือเริ่ม Full Stack บน Windows](infra/README.md#เริ่มใช้งานบน-windows) สำหรับ prerequisites, คำสั่ง Dev/Preview และ checks

## เอกสาร

| เอกสาร | เนื้อหา |
|---|---|
| [Documentation Index](docs/README.md) | สารบัญเอกสารทั้งหมดและลำดับการอ่านที่แนะนำ |
| [Product Requirements Document](docs/product/prd-thai.md) | เป้าหมาย ขอบเขต requirements, business rules และ acceptance criteria ของ MVP |
| [Design Guide](DESIGN.md) | คู่มือ UX/UI สำหรับนักพัฒนาและ coding agents รวมค่าดีไซน์และตัวอย่าง components |
| [UI Style Guide](docs/product/ui-style-guide.md) | สี Light/Dark, typography, spacing, components และ responsive presentation ที่ยืนยันแล้ว |
| [Domain Glossary](docs/product/domain-glossary.md) | คำศัพท์กลางทางธุรกิจที่ใช้ร่วมกันในเอกสาร API และ source code |
| [Product Workflows](docs/product/workflows/README.md) | User flows, Mermaid diagrams และ styled diagrams ของ workflow หลัก |
| [Decision Log](docs/decisions/README.md) | เหตุผลและ trade-off ของการตัดสินใจสำคัญข้าม product และ technical concerns |
| [Architecture](docs/architecture/README.md) | Context Map, concurrency, failure handling และ operations |
| [Backend Architecture](docs/architecture/backend-architecture.md) | Strategic Domain Model และแนวทาง Pragmatic DDD, Hexagonal Architecture กับ Modular Monolith สำหรับ Go API |
| [Frontend Architecture](docs/architecture/frontend-architecture.md) | Target Architecture ของ Next.js Web สำหรับ rendering, data flow, state, security และ testing |
| [Backend README](apps/backend/README.md) | โครงสร้าง Backend ที่มีอยู่, dependencies และ API/configuration |
| [Frontend README](apps/frontend/README.md) | สถานะ Frontend, คำสั่งรันและตรวจ Next.js |
| [Local Development](infra/README.md) | วิธีรัน Full Stack Dev/Preview บน Windows, HTTPS, checks และสถานะ validation |
| [Database Design](docs/database/database-design.md) | การแปลง Aggregate เป็น PostgreSQL tables, constraints, ownership และ index baseline |
| [Database ERD](docs/database/erd/README.md) | ความสัมพันธ์ของ Aggregate persistence และ supporting state |

## ลำดับการอ่านที่แนะนำ

### สำหรับผู้ชม Portfolio

1. เริ่มจาก [PRD](docs/product/prd-thai.md) เพื่อเข้าใจปัญหา เป้าหมาย และขอบเขตผลิตภัณฑ์
2. ดู [Product Workflows](docs/product/workflows/README.md) เพื่อสำรวจเส้นทางใช้งานและการตัดสินใจสำคัญ
3. อ่าน [Architecture](docs/architecture/README.md) เพื่อดูแนวคิดด้านความถูกต้อง ความน่าเชื่อถือ และการดูแลระบบ

### สำหรับนักพัฒนา

1. อ่าน [Documentation Index](docs/README.md) เพื่อดูโครงสร้างเอกสาร
2. ใช้ [PRD](docs/product/prd-thai.md) เป็น source of truth ของ requirements และ business rules
3. อ่าน [Domain Glossary](docs/product/domain-glossary.md) เพื่อใช้คำศัพท์ทางธุรกิจให้ตรงกัน
4. อ่าน [Backend Architecture](docs/architecture/backend-architecture.md) เพื่อดู Strategic Domain Model, Context Map และ package boundaries
5. อ่าน [Frontend Architecture](docs/architecture/frontend-architecture.md) เพื่อดู rendering, capability boundaries, API transport และ state ownership
6. อ่าน [Decision Log](docs/decisions/README.md) เพื่อเข้าใจเหตุผลและ trade-off ที่กำหนดแนวทาง
7. อ่าน workflow ที่เกี่ยวข้องก่อนลงรายละเอียดด้าน database
8. อ่าน [Database Design](docs/database/database-design.md) และ [Database ERD](docs/database/erd/README.md) ก่อนสร้าง migrations
9. อ่าน [AGENTS.md](AGENTS.md) สำหรับกติกาการทำงานภายใน repository
