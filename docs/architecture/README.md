# Architecture

หมวดนี้รวบรวมภาพรวมและ diagrams เชิงเทคนิคของ Finance Tracker โดยรายละเอียดสถาปัตยกรรมหลักยังอ้างอิงจาก [PRD ภาษาไทย](../product/prd-thai.md)

## เอกสารหลัก

| หัวข้อ | เนื้อหา |
|---|---|
| [Backend Architecture](backend-architecture.md) | Strategic Domain Model, Context Map และแนวทาง Pragmatic DDD, Hexagonal Architecture กับ Modular Monolith ภายใน Go API |
| [Frontend Architecture](frontend-architecture.md) | Target Architecture ของ Next.js Web: rendering, capability boundaries, API transport, state, security, error handling และ testing สำหรับ MVP |
| [Backend Development](../../infra/README.md) | Foundation ที่ implement แล้ว: Go API, Git Bash บน Windows, Docker preview, HTTPS, คู่มือคำสั่งและสถานะ validation |

## Diagrams

| หัวข้อ | เนื้อหา |
|---|---|
| [Idempotency และ Concurrency](diagrams/15-idempotency-concurrency/README.md) | Retry, conflict handling, optimistic locking และ account lock ordering |
| [Operations](diagrams/16-operations/README.md) | Deployment health, cleanup, retention, backup และ restore |

เมื่อมีเอกสาร architecture เพิ่ม ให้เพิ่มในโฟลเดอร์นี้ก่อน และค่อยแยกโฟลเดอร์ย่อยเมื่อเอกสารในหัวข้อนั้นมีจำนวนมากขึ้น
