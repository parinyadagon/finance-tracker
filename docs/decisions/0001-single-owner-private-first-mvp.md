# DEC-0001 — จำกัด MVP เป็น Private Single-owner

- ID: `DEC-0001`
- Status: `superseded by DEC-0006`
- Date: `2026-08-27`
- Category: `product`
- Source: [PRD v1.0](../product/prd-thai.md), Sections 3–6
- Superseded by: [DEC-0006](0006-public-registration-with-isolated-data.md)

Record นี้ backfill จาก PRD v1.0 ซึ่งกำหนดให้ MVP มี owner account เพียงบัญชีเดียว ไม่มี public Sign Up, invite, role หรือ shared workspace เพื่อลด domain scope ตามหลัก private-first ขณะเดียวกันข้อมูลการเงินยังต้องมี `user_id` เพื่อบังคับ ownership boundary และรองรับข้อมูลแยกตามผู้ใช้ในอนาคต

## Consequences

- สร้าง owner ผ่าน server-side CLI เท่านั้น
- UI และ API ไม่มี public account-creation flow
- Finance entities ต้อง scope ด้วย authenticated `user_id` แม้ MVP มีผู้ใช้เดียว
