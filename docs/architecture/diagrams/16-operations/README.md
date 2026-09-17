# 16 — Operations

## วัตถุประสงค์

อธิบาย production startup, runtime secrets, health checks, scheduled cleanup, log retention และ backup/restore ที่ทำให้ระบบพร้อมกู้คืนโดยไม่เปิดเผยข้อมูลการเงิน

**Requirements:** AUTH-02, AUTH-07, AUTH-12, TXN-24, TXN-27–28 และ PRD §§13.5–13.6, 14.2–14.3, 16, 19

## Styled HTML

- [Deployment and Health Flow](deployment-health-flow.html)
- [Rate-limit Secret Rotation Flow](rate-limit-secret-rotation-flow.html)
- [Daily Cleanup and Log Retention](daily-cleanup-log-retention-flow.html)
- [Backup and Restore Flow](backup-restore-flow.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`, `Background Job`
- Production ใช้ HTTPS, same-origin reverse proxy และ managed/runtime secret injection
- UI-level export/restore อยู่นอก MVP

## Deployment และ Health Flow

```mermaid
flowchart TD
    Deploy[เริ่ม deployment] --> Inject[ระบบ deployment inject secrets ตอน runtime]
    Inject --> Migrate[รัน versioned database migrations แบบควบคุม]
    Migrate --> MigrationOK{Migration สำเร็จหรือไม่}
    MigrationOK -- ไม่สำเร็จ --> NotReady[Readiness ไม่ผ่านและไม่เปิด API version ใหม่]
    MigrationOK -- สำเร็จ --> Start[เริ่ม Go API และ Next.js Web]
    Start --> DBCheck{Database connection พร้อมหรือไม่}
    DBCheck -- ไม่พร้อม --> NotReady
    DBCheck -- พร้อม --> Ready[Readiness ผ่าน]
    Start --> Live[Liveness ตรวจ process health]
    Ready --> Traffic[Reverse proxy ส่ง production traffic]
    Traffic --> Observe[Structured logs พร้อม request ID โดยไม่มี finance payload/token]
```

## Rate-limit HMAC Secret Rotation

```mermaid
flowchart TD
    Active([API ใช้ HMAC secret ปัจจุบัน]) --> Rotate[Operator rotate secret และบันทึก operational record]
    Rotate --> Validate[API startup ตรวจ secret ใหม่ 64 lowercase hex]
    Validate --> Namespace[Canonical key เดิมสร้าง key_hash namespace ใหม่]
    Namespace --> Fresh[Active counters เริ่ม window ใหม่]
    Namespace --> Old[Rows จาก secret เดิมไม่ match และรอ expiry/cleanup]
```

## Daily Cleanup และ Log Retention

```mermaid
flowchart TD
    Schedule[Background Job ทำงานอย่างน้อยวันละครั้ง] --> Sessions[หา expired sessions]
    Sessions --> Idempotency[หา idempotency records ที่พ้น expires_at]
    Idempotency --> Attempts[หา Login/Sign Up rate-limit state ที่พ้น window]
    Attempts --> Transactions[หา soft-deleted transactions ที่พ้น undo_expires_at]
    Transactions --> Delete[ลบ records และ undo metadata ที่หมดอายุภายใน database transaction ที่เหมาะสม]
    Delete --> Success{Cleanup สำเร็จหรือไม่}
    Success -- ใช่ --> Metric[บันทึก operational result โดยไม่ใส่ token/payload]
    Success -- ไม่ใช่ --> Alert[บันทึก operational error และส่ง monitoring alert]
    LogSchedule[Log retention policy] --> Keep30[เก็บ security/application logs 30 วัน]
    Keep30 --> PurgeLogs[ลบ logs เกิน retention อัตโนมัติ]
```

## Backup และ Restore Flow

```mermaid
flowchart TD
    BackupSchedule[Backup PostgreSQL อย่างน้อยวันละครั้ง] --> Encrypt[เข้ารหัสระหว่างส่งและขณะจัดเก็บ]
    Encrypt --> Retain[เก็บ backup อย่างน้อย 30 วัน]
    Retain --> Verify[ตรวจว่า backup job สำเร็จและตรวจพบ failure ได้]
    Verify --> RestoreDue{ก่อน production หรือครบ 3 เดือนหรือยัง}
    RestoreDue -- ยัง --> BackupSchedule
    RestoreDue -- ถึงกำหนด --> EmptyDB[เตรียมฐานข้อมูลว่างสำหรับ restore test]
    EmptyDB --> Restore[Restore backup]
    Restore --> LoginCheck[ตรวจ User login และ data isolation]
    LoginCheck --> CountCheck[ตรวจจำนวน accounts และ transactions]
    CountCheck --> Rebuild[สร้าง balances ใหม่จาก opening balance และ source-of-truth transactions]
    Rebuild --> Match{ยอดตรงและเสร็จภายใน RTO 8 ชั่วโมงหรือไม่}
    Match -- ใช่ --> Record[บันทึกวัน ผล ระยะเวลา จำนวนข้อมูล และยอดตรวจสอบ]
    Match -- ไม่ใช่ --> Incident[แจ้ง operational failure และแก้ก่อนถือว่าพร้อม production]
    Record --> RPO[ยืนยัน RPO ไม่เกิน 24 ชั่วโมง]
```

## Secrets, Logging และ Failure Rules

- Production secrets ห้ามอยู่ใน Git-tracked files, Dockerfile/Image, application logs, CI logs หรือ error response
- Local environment file ที่ไม่ track ใช้ได้; test/production ใช้ secret คนละชุดและ least privilege
- Secret ต้อง rotate/revoke ได้โดยไม่แก้ source code
- การ rotate `AUTH_RATE_LIMIT_HMAC_SECRET` ใช้ active secret เดียวและตั้งใจ reset active rate-limit counters; ไม่ dual-read secret เดิม และ rows เดิมรอ expiry/cleanup
- Readiness ไม่ผ่านเมื่อ database connection หรือ migration ไม่พร้อม; liveness แยกจาก readiness
- Logs เก็บ request ID, method, endpoint, status, latency และ safe error context เท่านั้น
- ห้าม log password/hash, session/undo token, cookie, amount, note หรือ finance request body
- Cleanup ต้อง purge soft-deleted transactions และ undo metadata ที่พ้น `undo_expires_at`
- Cleanup/backup/restore failure ต้องตรวจพบได้ผ่าน monitoring

## Postconditions

- Expired operational records และ logs ไม่ถูกเก็บเกิน policy โดยไม่จำเป็น
- Backup พร้อมกู้คืนตาม RPO 24 ชั่วโมงและ RTO 8 ชั่วโมง
- Restore test พิสูจน์ว่า login, entity counts และ reconstructed balances ถูกต้อง

## Acceptance Checklist

- [ ] Production injects secrets ตอน runtime และไม่มี production secret ใน tracked files/image
- [ ] Readiness/liveness แยกกันและ migration failure ไม่รับ traffic
- [ ] Cleanup daily ครอบคลุม session, idempotency, auth rate limits และ soft-deleted transactions/undo metadata ที่หมดอายุ
- [ ] Logs ถูกลบหลัง 30 วันและไม่เก็บ sensitive payload
- [ ] Encrypted daily backup เก็บ 30 วัน
- [ ] Restore test ก่อน production และทุก 3 เดือนผ่าน RPO/RTO พร้อมหลักฐานตรวจยอด
