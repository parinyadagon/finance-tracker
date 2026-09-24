# DEC-0009 — ใช้ Published GitHub Release เป็น Production Go-live Gate

- ID: `DEC-0009`
- Status: `accepted`
- Date: `2026-09-24`
- Category: `repository`
- Source: [Production Deployment Foundation](../../infra/production/README.md)

ให้ `main` เป็น integration branch ที่รัน CI โดยไม่ deploy ใช้ ephemeral Preview CI เป็น staging gate และถือการ Publish stable GitHub Release โดย repository owner เป็นการอนุมัติ Go-live ของ commit ที่ tag ชี้อยู่ ชื่อ tag ไม่ถูกบังคับรูปแบบ ส่วน manual production workflow เปิดได้เฉพาะ maintenance mode

## Considered Options

- เพิ่ม long-lived `develop` branch: ไม่เลือกเพราะเพิ่ม merge/divergence overhead โดยไม่ได้เพิ่ม environment gate ที่ชัดกว่า
- Deploy ทุก push เข้า `main`: ไม่เลือกเพราะทำให้การ merge integration code ถูกตีความเป็น Go-live
- Deploy เมื่อ push tag: ไม่เลือกเพราะ tag อื่นอาจถูกสร้างเพื่อวัตถุประสงค์ที่ไม่ใช่ production

## Consequences

- Draft release, prerelease, branch push และ tag push ไม่เปลี่ยน production
- GitHub Release ถูก Publish ก่อน deployment จบ จึงต้องใช้ Actions run และ server release record เป็นหลักฐานว่า Go-live สำเร็จ
- Preview CI เป็น environment ชั่วคราวและไม่แทนการตรวจ shared server, public TLS หรือ rollback หลัง cutover
