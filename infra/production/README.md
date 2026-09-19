# Production Deployment Foundation

โฟลเดอร์นี้เก็บ deployment contract ของ Finance Tracker สำหรับ shared Linux server ตาม [Shared Server Deployment](../../docs/architecture/shared-server-deployment.md) ไม่รวม secret, host address หรือรายละเอียด workload อื่น

## ส่วนประกอบ

| ไฟล์ | หน้าที่ |
|---|---|
| [compose.yaml](compose.yaml) | รัน one-shot migrator, Go API และ Next.js Web จาก immutable GHCR digests โดยไม่ publish service ports |
| [Caddyfile](Caddyfile) | site block สำหรับ HSTS และ same-origin routing: `/api/*` ไป API และ path อื่นไป Web โดย preserve upstream security/cache headers |
| [bootstrap.sh](bootstrap.sh) | สร้าง external networks, database/roles, runtime secret file และ restricted deploy key แบบ idempotent |
| [deploy-ssh.sh](deploy-ssh.sh) | Forced-command allowlist ที่รับเฉพาะ `deploy-v1` พร้อม commit SHA และ image digests ที่รูปแบบถูกต้อง |
| [deploy.sh](deploy.sh) | Pull images, รัน forward-only migrations, cut over containers, ตรวจ public HTTPS และ rollback application release เมื่อไม่ healthy |
| [check.sh](check.sh) | รวม Bash syntax, behavior tests และ optional Compose validation |

ไฟล์ `*_test.sh` ใช้ fake boundaries สำหรับ success/failure/concurrency และ isolated PostgreSQL 17 สำหรับตรวจ role privileges จริง Generated runtime files เช่น `.runtime.env`, `.current.env` และ temporary registry configuration ถูก Git ignore

## Server bootstrap

Bootstrap เป็นงานของ server operator และต้องรันจาก deployment directory ที่จำกัดสิทธิ์ โดยต้องระบุชื่อ PostgreSQL/Caddy containers, PostgreSQL admin role และ Ed25519 public key ที่สร้างเฉพาะ CI:

```bash
./bootstrap.sh <postgres-container> <caddy-container> <postgres-admin-role> <deploy-public-key-file>
```

สคริปต์ทำสิ่งต่อไปนี้โดยไม่ restart shared containers:

- สร้าง `finance-tracker-edge` และ `finance-tracker-data` พร้อม ownership label แล้ว attach shared Caddy/PostgreSQL ด้วย aliases ที่กำหนด
- สร้าง database `finance_tracker`, roles `finance_tracker_runtime`/`finance_tracker_migrator` และ `AUTH_RATE_LIMIT_HMAC_SECRET` แบบ random ใน `.runtime.env` mode `600` พร้อมค่า `AUTH_SIGNUP_ENABLED=true`, `AUTH_SIGNUP_RATE_LIMIT_ATTEMPTS=5` และ `AUTH_SIGNUP_RATE_LIMIT_WINDOW=1h`; installation เดิมที่ขาด Auth keys จะได้เฉพาะ key ที่ขาดโดยไม่ rotate database credentials หรือเขียนทับ operational overrides
- จำกัด runtime role ไม่ให้ทำ DDL; migrator ได้ `CREATE` เฉพาะ schema ที่ migrations ใช้ และ migrations เป็นผู้ grant สิทธิ์รายตาราง
- เพิ่ม public key ใน `authorized_keys` ด้วย `restrict` และ forced command; key นี้เปิด shell หรือเรียกคำสั่งอื่นไม่ได้

Rate-limit HMAC secret ใช้ active value เดียว การ rotate ทำให้ IP/account เดิมได้ `key_hash` namespace ใหม่และ active counters เริ่มใหม่ทันที Rows ที่สร้างด้วย secret เดิมยังอยู่จนพ้น `expires_at` และรอ cleanup แต่ API ไม่ทำ dual-read ระหว่าง secrets จึงต้องบันทึกเวลาและเหตุผลของการ rotate ใน operational record

ทุก Compose project ที่เป็นเจ้าของ shared Caddy/PostgreSQL ต้องประกาศ external network ที่ตัวเองใช้อย่าง explicit ก่อน lifecycle operation ครั้งถัดไป ส่วน Caddy site block ต้องผ่าน `caddy validate` ก่อน reload/recreate และต้องเก็บ rollback copy นอก Git

## GitHub Actions delivery

[Full-stack CI](../../.github/workflows/ci.yml) publish/deploy เฉพาะ `push` ไป `main` ที่มี source หรือ production delivery change และทำงานหลัง Windows/Linux checks กับ PostgreSQL/Playwright/Docker HTTPS integration ผ่านแล้ว:

1. Build API/Web สำหรับ `linux/amd64` บน GitHub-hosted runner
2. Push ไป GHCR ด้วย tag ที่เป็น commit SHA และส่งต่อ immutable manifest digest
3. ใช้ ephemeral `GITHUB_TOKEN` สำหรับ pull ในแต่ละรอบ โดย deploy script ลบ temporary Docker credential directory ตอนจบ
4. เรียก restricted `deploy-v1` ผ่าน SSH; server รัน migrations ก่อนเปลี่ยน application containers
5. ตรวจ `/api/health/live`, `/api/health/ready` และ `/system-status` ผ่าน public HTTPS ก่อนบันทึก release ปัจจุบัน

หาก migration ล้มเหลว active application release จะไม่เปลี่ยน หาก start/health ล้มเหลวจะเริ่ม API/Web จาก `.current.env` เดิมอีกครั้ง หรือหยุด candidate เมื่อยังไม่มี release เดิม Schema migrations เป็น forward-only จึงไม่ rollback schema; application version ก่อนหน้าต้องยังอ่าน schema ที่ migration ใหม่สร้างได้

Workflow อ่าน repository secrets ต่อไปนี้ โดยไม่ส่ง database credentials ออกจาก server:

| Secret | ขอบเขต |
|---|---|
| `PROD_SSH_HOST` / `PROD_SSH_USER` | ปลายทาง SSH |
| `PROD_SSH_PRIVATE_KEY` | CI-only private key ที่คู่ public ถูกบังคับ forced command |
| `PROD_SSH_KNOWN_HOSTS` | Host key ที่ตรวจเทียบกับ trusted server ก่อนบันทึก |

Private repository ปัจจุบันใช้ Actions repository secrets เพราะ account plan ไม่รองรับ required reviewers/protected environment สำหรับ private repository Deployment job จึงจำกัดด้วย event/branch condition, prerequisite jobs, immutable inputs และ forced-command key แทน แต่ไม่มี manual environment approval หรือ branch protection guarantee หาก plan รองรับในอนาคตควรย้าย secrets เข้า protected `production` environment และกำหนด required checks โดยไม่เปลี่ยน server contract

## Validation

ตรวจส่วนที่ไม่ต้องใช้ shared server ได้จาก Linux/Git Bash:

```bash
bash infra/production/check.sh --compose
bash infra/production/bootstrap_integration_test.sh
```

บน Windows `bash infra/app.sh check` ใช้ Git Bash ตรวจ syntax ส่วน Linux integration CI รัน behavior/Compose/PostgreSQL tests เนื่องจาก file permissions, `flock` และ runtime target เป็น Linux ผล deploy จริงต้องยืนยัน workflow run, public TLS/health, container digests, shared-container identities และ baseline ของ workload เดิมใน operational record ก่อนถือว่า release นั้นผ่าน
