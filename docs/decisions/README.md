# Decision Log

Decision log นี้เก็บเหตุผลของการตัดสินใจสำคัญข้าม product, architecture, database, security และ repository โดยไม่ทำหน้าที่แทน PRD, database migrations หรือ implementation source of truth

## เมื่อใดควรบันทึก

สร้าง decision record เมื่อเข้าเกณฑ์ครบทั้งสามข้อ:

1. ย้อนกลับยากหรือมีต้นทุนเปลี่ยนแปลงสูง
2. คนที่เห็นผลลัพธ์ภายหลังอาจไม่เข้าใจว่าทำไมจึงเลือกแนวทางนี้
3. มีทางเลือกและ trade-off จริงที่นำไปสู่การตัดสินใจ

ไม่ต้องบันทึกการเลือกที่เปลี่ยนกลับได้ง่าย, configuration ทั่วไป หรือ library ที่ไม่มีผลผูกมัดระยะยาว

## Status

- `proposed` — อยู่ระหว่างพิจารณา; agent ใช้ status นี้เมื่อเจ้าของยังไม่ได้ยืนยัน
- `accepted` — เจ้าของยืนยันแล้วและเป็นแนวทางที่ใช้อยู่
- `deprecated` — ไม่ใช้แล้วและไม่มี decision ใหม่มาแทน
- `superseded by DEC-NNNN` — ถูกแทนที่ด้วย decision record ใหม่

Decision ที่ `accepted` แล้วแก้ได้เฉพาะ typo หรือลิงก์ หากเปลี่ยนสาระให้สร้าง record หมายเลขใหม่และ mark record เดิมว่า superseded

## Index

| ID | Date | Status | Category | Decision |
|---|---|---|---|---|
| `DEC-0001` | `2026-08-27` | `superseded by DEC-0006` | `product` | [จำกัด MVP เป็น private single-owner](0001-single-owner-private-first-mvp.md) |
| `DEC-0002` | `2026-08-27` | `accepted` | `architecture` | [ใช้ Next.js และ Go เป็นสอง services ใน monorepo](0002-nextjs-go-monorepo.md) |
| `DEC-0003` | `2026-08-27` | `accepted` | `database` | [คำนวณ balance จาก ledger](0003-ledger-derived-balances.md) |
| `DEC-0004` | `2026-08-27` | `superseded by DEC-0007` | `security` | [ใช้ server-side owner sessions](0004-server-side-owner-sessions.md) |
| `DEC-0005` | `2026-08-27` | `accepted` | `architecture` | [ใช้ Go DTOs เป็น API contract source](0005-go-dtos-as-api-contract.md) |
| `DEC-0006` | `2026-09-02` | `accepted` | `product` | [เปิด public registration โดยแยกข้อมูลต่อผู้ใช้](0006-public-registration-with-isolated-data.md) |
| `DEC-0007` | `2026-09-02` | `accepted` | `security` | [ใช้ server-side user sessions โดยยังไม่มี recovery](0007-server-side-user-sessions-without-recovery.md) |
| `DEC-0008` | `2026-09-04` | `accepted` | `architecture` | [ใช้ Pragmatic DDD และ Hexagonal Modular Monolith ตาม Finance Tracking Context Map](0008-pragmatic-ddd-hexagonal-modular-monolith.md) |
| `DEC-0009` | `2026-09-24` | `accepted` | `repository` | [ใช้ Published GitHub Release เป็น Production Go-live Gate](0009-published-release-production-gate.md) |
| `DEC-0010` | `2026-10-11` | `proposed` | `architecture` | [ทดลอง runtime schema จาก Go DTO โดยรักษา compatibility](0010-generated-schema-compatibility-pilot.md) |

## การเพิ่ม Decision Record

1. หาเลขสูงสุดในโฟลเดอร์นี้แล้วเพิ่มหนึ่ง โดยห้าม renumber records เดิม
2. สร้างไฟล์ `NNNN-kebab-case-slug.md` และเพิ่มรายการในตาราง Index
3. ใช้ `proposed` จนกว่าเจ้าของจะยืนยัน; agent ห้ามเปลี่ยนเป็น `accepted` เอง
4. ลิงก์ไปยัง source document แทนการคัดลอก requirements หรือกฎรายละเอียด
5. หาก decision เปลี่ยน requirement หรือ behavior ให้อัปเดต source documents และ diagrams ที่เกี่ยวข้องใน atomic commit เดียวกัน

## Template

```md
# DEC-NNNN — ชื่อการตัดสินใจ

- ID: `DEC-NNNN`
- Status: `proposed`
- Date: `YYYY-MM-DD`
- Category: `product | architecture | database | security | repository`
- Source: `relative/path/to/source.md` (เปลี่ยนเป็น Markdown link ที่มี target จริง)

อธิบาย context, สิ่งที่ตัดสินใจ และเหตุผลใน 1–3 ประโยค

## Considered Options

เพิ่มเฉพาะเมื่อทางเลือกที่ไม่ถูกเลือกควรถูกจดจำ

## Consequences

เพิ่มเฉพาะเมื่อมีผลกระทบที่ไม่ชัดเจนจาก decision หลัก
```
