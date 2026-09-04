# DEC-0004 — ใช้ Server-side Owner Sessions

- ID: `DEC-0004`
- Status: `superseded by DEC-0007`
- Date: `2026-08-27`
- Category: `security`
- Source: [PRD v1.0](../product/prd-thai.md), Sections 8.1, 12.3 และ 13
- Superseded by: [DEC-0007](0007-server-side-user-sessions-without-recovery.md)

Record นี้ backfill จาก PRD v1.0 ซึ่งเลือกเก็บ sessions ฝั่ง PostgreSQL และส่ง session ID ผ่าน secure cookie โดยไม่เก็บ auth token ใน `localStorage` หรือ `sessionStorage` เพื่อให้ server ควบคุม expiry, revocation, logout และการยกเลิก session หลังเปลี่ยนหรือ reset password ได้

## Consequences

- Database เก็บเฉพาะ SHA-256 hash ของ session ID และ reset token
- Production cookies ต้องใช้ `Secure`, `HttpOnly`, `SameSite=Strict` และ `Path=/`
- State-changing requests ต้องมี CSRF protection และ password reset ต้องยกเลิก sessions เดิมแบบ atomic
