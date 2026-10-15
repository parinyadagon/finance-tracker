# Production Deployment Foundation

โฟลเดอร์นี้เก็บ deployment contract ของ Finance Tracker สำหรับ shared Linux server ตาม [Shared Server Deployment](../../docs/architecture/shared-server-deployment.md) ไม่รวม secret, host address หรือรายละเอียด workload อื่น

## ส่วนประกอบ

| ไฟล์ | หน้าที่ |
|---|---|
| [compose.yaml](compose.yaml) | รัน one-shot migrator, Go API และ Next.js Web จาก immutable GHCR digests โดยไม่ publish service ports |
| [Caddyfile](Caddyfile) | site block สำหรับ HSTS และ same-origin routing: `/api/*` ไป API และ path อื่นไป Web โดย preserve upstream security/cache headers |
| [bootstrap.sh](bootstrap.sh) | สร้าง external networks, database/roles, runtime secret file และ restricted deploy key แบบ idempotent |
| [deploy-ssh.sh](deploy-ssh.sh) | Forced-command allowlist ที่รับเฉพาะ `deploy-v2` พร้อม commit SHA, image digests และ `maintenance|live` ที่รูปแบบถูกต้อง |
| [deploy.sh](deploy.sh) | Pull images, รัน forward-only migrations, cut over containers, ตรวจ public HTTPS/access mode และ rollback application release เมื่อไม่ healthy |
| [release-contract-version](release-contract-version) | Marker ที่ production workflow ใช้ปฏิเสธ tag ซึ่งเก่ากว่า release contract ปัจจุบัน |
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

[Full-stack CI](../../.github/workflows/ci.yml) รัน checks และ Preview integration ผ่าน manual dispatch หรือเมื่อ Production Delivery เรียกสำหรับ release และ maintenance โดยไม่รันอัตโนมัติเมื่อ push หรือเปิด pull request Workflow นี้ไม่ publish image หรือเปลี่ยน production ส่วน [Production Delivery](../../.github/workflows/production.yml) มีสอง authorization paths:

- การ Publish stable GitHub Release ใช้ tag ชื่อใดก็ได้เป็น Go-live authorization; draft, prerelease, การ push tag และการ push `main` ไม่ deploy
- Manual dispatch จาก `main` พร้อมข้อความ `MAINTENANCE` deploy ได้เฉพาะ maintenance mode

ทั้งสอง path จำกัด actor เป็น repository owner ตรวจว่า commit อยู่ในประวัติ `main` และมี release contract version ปัจจุบัน แล้วเรียก reusable Preview CI ก่อนดำเนินการดังนี้:

1. Build API/Web สำหรับ `linux/amd64` จาก pinned commit และ push ไป GHCR ด้วย commit SHA
2. ส่ง immutable manifest digests กับ `maintenance|live` ผ่าน restricted `deploy-v2` SSH command
3. รัน migrations แล้ว cut over API/Web โดย candidate release บันทึก access mode และ Sign Up state
4. ตรวจ health กับ `/system-status`; maintenance ต้องปิดหน้า Web/API เป็น `503` ส่วน live ต้องเปิดหน้า Web และรายงาน Sign Up เป็น enabled
5. บันทึก `.current.env` เมื่อ healthy; rollback ใช้ image digests, access mode และ Sign Up state ของ release เดิม

### เปลี่ยนจาก deploy-v1 เป็น deploy-v2

การ merge workflow ใหม่นี้เข้า `main` ไม่ deploy production ก่อนใช้ Production Delivery ครั้งแรก operator ต้องสำรอง production bundle เดิม ติดตั้ง `compose.yaml`, `deploy.sh`, `deploy-ssh.sh` และ `release-contract-version` ชุดเดียวกับ `main` ลง deployment directory แล้วรัน validation โดยยังไม่ Publish Release หลัง server contract พร้อมจึงเรียก manual workflow จาก `main` ด้วย `MAINTENANCE` เพื่อวาง application release แรกที่บันทึก access mode ครบ จากนั้น stable GitHub Release ที่ Publish จึงใช้เปิด `live` ได้ ห้าม Publish Release ระหว่างที่ server ยังรับเฉพาะ `deploy-v1`

หาก migration ล้มเหลว active application release จะไม่เปลี่ยน หาก start/health ล้มเหลวจะเริ่ม API/Web จาก `.current.env` เดิมอีกครั้ง หรือหยุด candidate เมื่อยังไม่มี release เดิม Schema migrations เป็น forward-only จึงไม่ rollback schema; application version ก่อนหน้าต้องยังอ่าน schema ที่ migration ใหม่สร้างได้

Workflow อ่าน repository secrets ต่อไปนี้ โดยไม่ส่ง database credentials ออกจาก server:

| Secret | ขอบเขต |
|---|---|
| `PROD_SSH_HOST` / `PROD_SSH_USER` | ปลายทาง SSH |
| `PROD_SSH_PRIVATE_KEY` | CI-only private key ที่คู่ public ถูกบังคับ forced command |
| `PROD_SSH_KNOWN_HOSTS` | Host key ที่ตรวจเทียบกับ trusted server ก่อนบันทึก |

Private repository ปัจจุบันใช้ Actions repository secrets เพราะ account plan ไม่รองรับ required reviewers/protected environment สำหรับ private repository Deployment job จึงจำกัดด้วย release/manual event, repository-owner check, prerequisite jobs, immutable inputs และ forced-command key แทน แต่ไม่มี manual environment approval หรือ branch protection guarantee หาก plan รองรับในอนาคตควรย้าย secrets เข้า protected `production` environment และกำหนด required checks โดยไม่เปลี่ยน server contract GitHub Release ที่ Publish แล้วจะยังอยู่หาก deploy ล้มเหลว ส่วน Actions run และ `.current.env` เป็นหลักฐานว่า production เปลี่ยนสำเร็จจริงหรือ rollback แล้ว

## Validation

ตรวจส่วนที่ไม่ต้องใช้ shared server ได้จาก Linux/Git Bash:

```bash
bash infra/production/check.sh --compose
bash infra/production/bootstrap_integration_test.sh
```

บน Windows `bash infra/app.sh check` ใช้ Git Bash ตรวจ syntax ส่วน Linux integration CI รัน behavior/Compose/PostgreSQL tests เนื่องจาก file permissions, `flock` และ runtime target เป็น Linux ผล deploy จริงต้องยืนยัน workflow run, public TLS/health, container digests, shared-container identities และ baseline ของ workload เดิมใน operational record ก่อนถือว่า release นั้นผ่าน
