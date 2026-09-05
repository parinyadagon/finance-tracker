# DEC-0008 — ใช้ Pragmatic DDD และ Hexagonal Modular Monolith ใน Go API

- ID: `DEC-0008`
- Status: `accepted`
- Date: `2026-09-04`
- Category: `architecture`
- Source: [Backend Architecture](../architecture/backend-architecture.md)

Domain ของระบบคือ Finance Tracking โดยมี Ledger Accuracy เป็น Core Subdomain, Budgeting และ Reporting & Insights เป็น Supporting Subdomains และ Authentication เป็น Generic Subdomain ขณะเดียวกันโปรเจกต์พัฒนาโดย Solo Dev จึงเสนอให้จัด Go API เป็น capability-first Modular Monolith ใช้ DDD กับกฎที่มีผลต่อความถูกต้องของการเงิน และใช้ Hexagonal Architecture แยก domain กับ application logic ออกจาก HTTP และ PostgreSQL โดยยังคงเป็น process เดียวและใช้ฐานข้อมูลเดียว

แนวทางนี้ต่อยอดจาก [DEC-0002](0002-nextjs-go-monorepo.md), [DEC-0003](0003-ledger-derived-balances.md) และ [DEC-0005](0005-go-dtos-as-api-contract.md) โดยไม่เปลี่ยนขอบเขตสอง services, ledger source of truth หรือ API contract ที่ยอมรับแล้ว

## Considered Options

- **Layer-first monolith** — เริ่มต้นง่ายกว่า แต่ทำให้ business capability และ ownership boundaries กระจายข้าม technical layers เมื่อกฎเพิ่มขึ้น
- **Full tactical DDD พร้อม CQRS และ domain events** — แยกความรับผิดชอบได้เข้ม แต่เพิ่ม abstraction และภาระดูแลเกินความจำเป็นของ MVP
- **Microservices แยกตาม bounded context** — แยก deployment ได้ แต่เพิ่ม distributed transactions, observability และ operational overhead ที่ยังไม่มีเหตุผลรองรับ

## Consequences

- Source code ของ Go API ต้องจัดตาม `auth`, `ledger`, `budget`, `reporting` และ `platform` ก่อนแบ่งตาม technical layer ภายในแต่ละ module
- Dependency ต้องไหลจาก adapters เข้าหา application และ domain โดย domain ไม่ขึ้นกับ Echo, SQLx หรือ PostgreSQL
- Authentication ส่งต่อเฉพาะ `UserID`; Context การเงินไม่แชร์ `User` domain model
- Budgeting อ่านยอด Expense จริงผ่าน Ledger query port และไม่เก็บ mutable usage ซ้ำ
- แต่ละ module เขียนเฉพาะข้อมูลที่ตนเป็นเจ้าของ ส่วน Reporting อ่านข้าม table ได้เฉพาะใน PostgreSQL adapter เพื่อสร้าง read model แบบ read-only โดยต้องกรอง `user_id`, ตัด soft-deleted records และรักษาความหมายตาม Ledger
- Ledger application services รับผิดชอบ transaction boundary, idempotency และ account locking สำหรับ Transfer, Reconciliation และการแก้ธุรกรรมที่ PRD กำหนดให้ atomic
- Platform, Onboarding และ Settings ไม่เป็น Bounded Context ใน MVP
- หลีกเลี่ยง microservices, Event Sourcing, event bus/outbox, full CQRS และ generic repositories จนกว่าจะมี use case ที่พิสูจน์ต้นทุนและประโยชน์ได้
