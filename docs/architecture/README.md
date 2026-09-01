# Architecture

หมวดนี้รวบรวมภาพรวมและ diagrams เชิงเทคนิคของ Finance Tracker โดยรายละเอียดสถาปัตยกรรมหลักยังอ้างอิงจาก [PRD ภาษาไทย](../product/PRD_THAI.md)

## Diagrams

| หัวข้อ | เนื้อหา |
|---|---|
| [Idempotency และ Concurrency](diagrams/15-idempotency-concurrency/README.md) | Retry, conflict handling, optimistic locking และ account lock ordering |
| [Operations](diagrams/16-operations/README.md) | Deployment health, cleanup, retention, backup และ restore |

เมื่อมีเอกสาร architecture เพิ่ม ให้เพิ่มในโฟลเดอร์นี้ก่อน และค่อยแยกโฟลเดอร์ย่อยเมื่อเอกสารในหัวข้อนั้นมีจำนวนมากขึ้น
