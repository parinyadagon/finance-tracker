# DEC-0003 — คำนวณ Balance จาก Ledger

- ID: `DEC-0003`
- Status: `accepted`
- Date: `2026-08-27`
- Category: `database`
- Source: [PRD v1.0](../product/prd-thai.md), Sections 8.3 และ 9

Record นี้ backfill จาก PRD v1.0 ซึ่งกำหนดให้ balance มาจาก opening balance และ transactions ที่ยังไม่ถูก soft-delete แทนการใช้ mutable `accounts.current_balance` เพื่อให้ยอดปัจจุบันและยอดย้อนหลังคำนวณซ้ำได้อย่างสอดคล้องหลัง create, update, delete, transfer หรือ reconciliation

## Considered Options

- ปฏิเสธการใช้ mutable `current_balance` เป็น source of truth
- อนุญาต summary table, cache หรือ materialized view ในอนาคตได้เฉพาะเมื่อสร้างใหม่จาก ledger source of truth ได้

## Consequences

- Balance queries ต้องรองรับการคำนวณ ณ เวลาที่กำหนด
- Dashboard, Budget และ Reports ต้องตัด soft-deleted transactions ออกจาก derived views
