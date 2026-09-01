# DEC-0002 — ใช้ Next.js และ Go เป็นสอง Services ใน Monorepo

- ID: `DEC-0002`
- Status: `accepted`
- Date: `2026-08-27`
- Category: `architecture`
- Source: [PRD v1.0](../product/prd-thai.md), Section 12

Record นี้ backfill จาก PRD v1.0 ซึ่งเลือก Next.js App Router สำหรับ web UI และ Go/Echo สำหรับ API, authentication และ finance domain rules โดยให้ทั้งสองเป็นคนละ service ใน monorepo เดียวและเปิดผ่าน same-origin reverse proxy

## Consequences

- Repository ต้องรองรับ web, API และ infrastructure ภายใต้ lifecycle เดียวกัน
- Deployment ต้องมีสอง services และ route `/api/*` ไปยัง Go ส่วน route อื่นไปยัง Next.js
- Go API เป็นเจ้าของ authentication, session และ finance business logic
