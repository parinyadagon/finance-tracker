# Finance Tracker Documentation

เอกสารของโปรเจกต์แบ่งเป็น 4 หมวดหลัก เพื่อให้ค้นหาและดูแลได้ง่าย

| หมวด | เนื้อหา |
|---|---|
| [Product](product/prd-thai.md) | PRD, requirements, [คำศัพท์กลางของโดเมน](product/domain-glossary.md) และ [product workflows](product/workflows/README.md) |
| [Decision Log](decisions/README.md) | เหตุผลและ trade-off ของการตัดสินใจสำคัญข้ามหมวด |
| [Architecture](architecture/README.md) | [Backend architecture](architecture/backend-architecture.md), concurrency และ operations |
| [Database](database/README.md) | [Database Design: MVP v1](database/database-design.md), schema constraints และ [ERD](database/erd/README.md) |

## ลำดับการอ่านที่แนะนำ

1. เริ่มจาก [PRD ภาษาไทย](product/prd-thai.md)
2. อ่าน [คำศัพท์กลางของโดเมน](product/domain-glossary.md) เพื่อใช้ชื่อและความหมายให้ตรงกัน
3. อ่าน [Backend Architecture](architecture/backend-architecture.md) เพื่อดู Strategic Domain Model, Context Map และขอบเขต module
4. เปิด [Decision Log](decisions/README.md) เพื่อเข้าใจเหตุผลและ trade-off ของแนวทางสำคัญ
5. ดู [Product Workflows](product/workflows/README.md) เพื่อเข้าใจ user flow
6. อ่าน [Database Design: MVP v1](database/database-design.md) และ [ERD](database/erd/README.md) สำหรับการแปลง Aggregate เป็น persistence model
