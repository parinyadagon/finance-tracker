# Architecture

[FT-19A validation](../product/ft-19a-validation.md) บันทึก Category lifecycle Backend/API, PostgreSQL race/rollback, contracts และ HTTPS โดยแยก owner acceptance และ UI/Budget

[Auth และ Platform response validation](auth-platform-response-validation.md) รวม response inventory, compatibility และการตรวจ PAR-225 โดยยังรอ owner acceptance ผลรวม.

หมวดนี้รวบรวมภาพรวมและ diagrams เชิงเทคนิคของ Finance Tracker โดยรายละเอียดสถาปัตยกรรมหลักยังอ้างอิงจาก [PRD ภาษาไทย](../product/prd-thai.md)

## เอกสารหลัก

| หัวข้อ | เนื้อหา |
|---|---|
| [Backend Architecture](backend-architecture.md) | Strategic Domain Model, Context Map และแนวทาง Pragmatic DDD, Hexagonal Architecture กับ Modular Monolith ภายใน Go API |
| [Backend internal conventions](backend-internal-conventions.md) | ชื่อไฟล์ production, tests และการจัด shared helpers ภายใน `internal` |
| [Frontend Architecture](frontend-architecture.md) | Target Architecture ของ Next.js Web: rendering, capability boundaries, API transport, state, security, error handling และ testing สำหรับ MVP |
| [Transaction Detail validation](transaction-detail-validation.md) | Inventory ของ GET/PATCH/Undo/conflict, pinned historical baseline และผลตรวจ PAR-222 |
| [Schema generation pilot](schema-generation-pilot.md) | Go DTO → JSON Schema → standalone validator, deterministic drift gate และ compatibility matrix ของ PAR-221 และ production adoption ของ Detail ใน PAR-222 กับ Account ใน PAR-224 |
| [Shared Server Deployment](shared-server-deployment.md) | ผลสำรวจ `FT-01`, directory migration, production deploy foundation, isolation และ backup destination |
| [Local Development](../../infra/README.md) | Foundation ที่ implement แล้ว: Next.js, Go API, PostgreSQL, Git Bash, Docker Preview, HTTPS และสถานะ validation |

[Transaction response validation](transaction-response-validation.md) ระบุ inventory, relational boundary checks และ compatibility ของ PAR-223 สำหรับ Transaction responses ที่เหลือ.

## Diagrams

| หัวข้อ | เนื้อหา |
|---|---|
| [Idempotency และ Concurrency](diagrams/15-idempotency-concurrency/README.md) | Retry, conflict handling, optimistic locking และ account lock ordering |
| [Operations](diagrams/16-operations/README.md) | Deployment health, cleanup, retention, backup และ restore |

เมื่อมีเอกสาร architecture เพิ่ม ให้เพิ่มในโฟลเดอร์นี้ก่อน และค่อยแยกโฟลเดอร์ย่อยเมื่อเอกสารในหัวข้อนั้นมีจำนวนมากขึ้น
