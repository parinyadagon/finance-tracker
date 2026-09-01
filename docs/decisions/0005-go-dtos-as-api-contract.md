# DEC-0005 — ใช้ Go DTOs เป็น API Contract Source

- ID: `DEC-0005`
- Status: `accepted`
- Date: `2026-08-27`
- Category: `architecture`
- Source: [PRD v1.0](../product/prd-thai.md), Sections 12.1 และ 12.4

Record นี้ backfill จาก PRD v1.0 ซึ่งกำหนดให้ Go DTOs เป็น source of truth ของ request/response types และใช้ `tygo` สร้าง TypeScript types ให้ frontend เพื่อลดความเสี่ยงที่ contract ของ Next.js และ Go ไม่ตรงกัน โดย frontend ยังคงมี thin API client สำหรับ endpoint functions

## Consequences

- Generated TypeScript files ห้ามแก้ด้วยมือ
- CI ต้องรัน generation และ fail เมื่อ generated output ไม่ตรงกับ Go DTOs
- Wire-format rules เช่น decimal-string amounts, ISO 8601 timestamps และ error envelope ยังคงกำหนดใน API contract
