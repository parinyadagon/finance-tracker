# Backend

Go API ของ Finance Tracker ปัจจุบันมี Backend Foundation: configuration, PostgreSQL connection pool ผ่าน SQLx/pgx, JSON health endpoints, request ID, structured logging, panic recovery และ graceful shutdown พร้อม Air สำหรับ Dev และ Docker image สำหรับ Preview

Health endpoints เชื่อมกับ [Frontend](../frontend/README.md) ผ่านหน้า `/system-status` แล้ว Backend ยังไม่มี Authentication, business tables, migrations, TypeScript generation หรือฟีเจอร์การเงิน โครงสร้าง business modules ใน [Backend Architecture](../../docs/architecture/backend-architecture.md) เป็นแนวทางสำหรับงานภายหลัง ส่วน [PRD](../../docs/product/prd-thai.md) เป็น source of truth ของ requirements และ business rules

## โครงสร้างที่มีอยู่

| ตำแหน่ง | หน้าที่ |
|---|---|
| [cmd/api](cmd/api/main.go) | Composition root: อ่าน configuration, ประกอบ dependencies และจัดการ HTTP server กับการปิด process |
| [cmd/smoke](cmd/smoke/main.go) | โปรแกรมตรวจ HTTPS ผ่าน Caddy โดยตรวจ root CA, hostname, Web/assets, health responses และ routing |
| [internal/platform/config](internal/platform/config/config.go) | อ่านและตรวจ environment configuration |
| [internal/platform/health](internal/platform/health/health.go) | ตรวจความพร้อมของฐานข้อมูลด้วย timeout |
| [internal/platform/httpapi](internal/platform/httpapi/httpapi.go) | Echo routes, Go DTO, error responses และ middleware |
| [internal/platform/postgres](internal/platform/postgres/postgres.go) | สร้าง SQLx connection pool ผ่าน pgx stdlib โดยไม่บังคับต่อฐานข้อมูลตอน startup |
| [tools](tools/go.mod) | Go module แยกสำหรับเครื่องมือพัฒนา ปัจจุบันใช้ Air |
| [.air.toml](.air.toml) | กติกาการ watch source และ compile/restart API ใน Dev |
| [Dockerfile](Dockerfile) | Build Go binary และสร้าง runtime image ที่ใช้ผู้ใช้ non-root |

ชื่อโฟลเดอร์คือ `apps/backend` แต่ Go module ยังคงเป็น `finance-tracker/apps/api` ตาม [go.mod](go.mod) ส่วน entrypoint คือ `cmd/api`, binary คือ `api` (`api.exe` บน Windows) และ URL ใช้ `/api/*` การเปลี่ยนชื่อโฟลเดอร์ไม่ได้เปลี่ยนชื่อเหล่านี้

## เริ่มใช้งานและตรวจโค้ด

ทำตาม [ขั้นตอนเริ่มใช้งานบน Windows](../../infra/README.md#เริ่มใช้งานบน-windows) สำหรับ prerequisites, Dev, Preview และคำสั่ง checks ส่วน [ผลตรวจและ GitHub Actions](../../infra/README.md#ผลตรวจและ-github-actions) ระบุขอบเขต validation ที่ยืนยันแล้ว คู่มือเดียวกันรวม HTTPS, certificate, การหยุดระบบ และ troubleshooting

## Dependencies และ tools

ถ้าคุ้นกับ Node.js ให้มอง [go.mod](go.mod) หลักเป็นส่วนที่ประกาศ dependencies ของ API เช่น Echo, SQLx และ pgx ส่วน [tools/go.mod](tools/go.mod) มีหน้าที่คล้าย **devDependencies** สำหรับเครื่องมือที่ช่วยพัฒนา ปัจจุบันคือ Air ที่คอย compile/restart API

โปรเจกต์แยกส่วนนี้เป็นสอง modules จึงมี `go.mod` และ `go.sum` ของแต่ละชุด โดย `go.sum` เก็บ checksum สำหรับตรวจ dependencies ที่ดาวน์โหลด การแยก `tools` ช่วยให้ dependencies ของ Air อยู่ต่างหากจาก module ของ API และ Dockerfile ไม่คัดลอก module นี้เข้า build

ไม่ต้องติดตั้ง Air แบบ global เอง คำสั่ง `dev` เรียก `go tool -modfile=tools/go.mod air -c .air.toml` จากโฟลเดอร์ Backend ให้อยู่แล้ว Go จะดาวน์โหลดเวอร์ชันที่ตรึงไว้เมื่อยังไม่มีใน cache การใช้งานครั้งแรกจึงต้องมีอินเทอร์เน็ตและอาจใช้เวลา รวมถึงการดาวน์โหลด Go toolchain ตามเวอร์ชันใน module เมื่อจำเป็น

## Health endpoints และ configuration

| Endpoint | พฤติกรรม |
|---|---|
| `GET /api/health/live` | ตอบ `200 {"status":"ok"}` โดยไม่เรียกฐานข้อมูล |
| `GET /api/health/ready` | Ping PostgreSQL ด้วย timeout 1 วินาที; ตอบ `200 {"status":"ok"}` หรือ `503 SERVICE_NOT_READY` |

Readiness ตรวจการเชื่อม PostgreSQL เท่านั้น ยังไม่ตรวจ schema หรือ migrations Configuration ที่ผิดรูปแบบทำให้เริ่มระบบไม่สำเร็จ แต่หาก configuration ถูกต้องและฐานข้อมูลติดต่อไม่ได้ process ยังทำงาน โดย readiness ฟื้นได้เมื่อฐานข้อมูลกลับมา

| Environment | การใช้งาน |
|---|---|
| `HTTP_ADDR` | ที่อยู่ HTTP listener; ค่าเริ่มต้น `127.0.0.1:8080` สำหรับ Dev ส่วน Preview กำหนด `0.0.0.0:8080` ภายใน container |
| `DATABASE_URL` | ต้องเป็น PostgreSQL URL ที่มี host, user และ database; Bash entrypoint/Compose จัดให้ |
| `TEST_DATABASE_URL` | ใช้เฉพาะ PostgreSQL integration test; `check --database` ตั้งให้จาก credentials ของ Dev |

ค่าจริงและการตรวจรูปแบบอยู่ใน [config.go](internal/platform/config/config.go) โดย readiness timeout 1 วินาทีและ shutdown timeout 10 วินาทีเป็นค่าที่กำหนดในโค้ด ไม่ใช่ environment options

API responses มี `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` และ `X-Request-ID` ที่ server สร้างใหม่ต่อ request ทั้ง success และ errors ดู DTO และ middleware ใน [httpapi.go](internal/platform/httpapi/httpapi.go) ตัวอย่าง readiness failure:

```json
{
  "code": "SERVICE_NOT_READY",
  "message": "Service Unavailable",
  "fieldErrors": {},
  "requestId": "server-generated-id"
}
```

Error responses ใช้ข้อความทั่วไปโดยไม่เปิดเผย credentials, connection string หรือ raw driver errors โดย error code สำหรับ route/method/panic คือ `NOT_FOUND`, `METHOD_NOT_ALLOWED` และ `INTERNAL_ERROR` ตามลำดับ หาก API process หยุดสนิท Caddy อาจตอบ proxy error ซึ่งเป็น infrastructure response

JSON logs บันทึก request ID, route ที่รู้จัก, HTTP status และระยะเวลา โดยไม่บันทึก raw URL, query, headers, driver errors หรือ connection string Panic recovery ไม่ส่ง panic message/stack ให้ client เมื่อได้รับ interrupt/SIGTERM API จะหยุดรับ request ใหม่และรอ request ที่กำลังทำงานไม่เกิน shutdown timeout

## เอกสารที่เกี่ยวข้อง

- [AGENTS.md ที่ root](../../AGENTS.md): กติกาสำหรับ coding agents ทั้ง repository
- [Backend Architecture](../../docs/architecture/backend-architecture.md): แนวทางสถาปัตยกรรมและขอบเขต modules สำหรับการพัฒนาต่อ
- [PRD](../../docs/product/prd-thai.md) และ [Domain Glossary](../../docs/product/domain-glossary.md): requirements, business rules และคำศัพท์กลาง
- [Documentation Index](../../docs/README.md): สารบัญเอกสารของโครงการ
