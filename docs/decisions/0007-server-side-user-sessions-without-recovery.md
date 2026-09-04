# DEC-0007 — ใช้ Server-side User Sessions โดยยังไม่มี Recovery

- ID: `DEC-0007`
- Status: `accepted`
- Date: `2026-09-02`
- Category: `security`
- Source: [PRD v1.1](../product/prd-thai.md), Sections 8.1 และ 13
- Supersedes: [DEC-0004](0004-server-side-owner-sessions.md)

MVP คง server-side sessions ใน PostgreSQL และ secure cookie สำหรับผู้ใช้ที่ลงทะเบียนเอง แต่ไม่มี email verification, password reset หรือ recovery ทุกช่องทาง การเปลี่ยนรหัสผ่านทำได้เฉพาะเมื่อยังมี authenticated session และต้องยกเลิก sessions เดิมทั้งหมด

## Considered Options

- Email verification และ email reset ใน MVP — ให้ recovery ที่คุ้นเคยแต่เพิ่ม email delivery, token lifecycle และ operational scope
- Recovery codes — ไม่พึ่ง email แต่เพิ่มภาระให้ผู้ใช้จัดเก็บรหัสและเพิ่ม credential lifecycle
- ไม่มี recovery ใน MVP — ขอบเขตเล็กที่สุด แต่ผู้ใช้ที่ลืมรหัสผ่านและไม่มี session จะกลับเข้าบัญชีไม่ได้

## Consequences

- Password ต้องยาว 12–128 ตัวอักษรและ hash ด้วย Argon2id
- Database เก็บเฉพาะ SHA-256 hash ของ session ID; ไม่มี reset-token table หรือ cleanup path
- Username และ email เป็น read-only ใน MVP และ email ยังไม่ใช่หลักฐานยืนยันตัวตน
- Email verification, recovery, reset และการเปลี่ยน identifiers อยู่ใน post-MVP
