# Local Development

คู่มือนี้เป็นจุดรวม prerequisites, คำสั่ง Dev/Preview/checks, HTTPS, lifecycle และ troubleshooting ของ Full Stack ส่วนรายละเอียดโค้ดอยู่ใน [README ของ Backend](../apps/backend/README.md) และ [README ของ Frontend](../apps/frontend/README.md)

## ไฟล์ infrastructure

| ไฟล์ | หน้าที่ |
|---|---|
| [app.sh](app.sh) | Bash entrypoint กลางสำหรับ Git Bash บน Windows |
| [compose.yaml](compose.yaml) | Dev/Preview profiles, PostgreSQL สองชุด, Preview images และ Caddy ร่วมกัน |
| [Caddyfile](Caddyfile) | HTTPS และ same-origin routing ไปยัง Next.js/Go |
| [postgres-init.sh](postgres-init.sh) | สร้าง application roles โดยไม่สร้าง business tables |
| [ci-smoke.sh](ci-smoke.sh) | Full-stack integration fixture สำหรับ Linux CI |

## โหมดและ network

| ส่วน | Dev | Preview |
|---|---|---|
| URL หลัก | `http://127.0.0.1:3000/system-status` | `https://preview.finance-tracker.localhost:8443/system-status` |
| Next.js | รันบนเครื่องที่ `127.0.0.1:3000` | `web-preview:3000` ใน Docker ไม่มี published port |
| Go API | Air บนเครื่องที่ `127.0.0.1:8080` | `api-preview:8080` ใน Docker ไม่มี published port |
| PostgreSQL | `127.0.0.1:5433`, database/user `finance_dev` | เฉพาะ Docker network, database/user `finance_preview` |
| Source changes | Next.js/Air reload อัตโนมัติ | ต้องเรียก `preview` เพื่อ rebuild images |
| ข้อมูล | volume `postgres-dev-data` | volume `postgres-preview-data` |

Compose project ใช้ชื่อเดิม `finance-tracker-backend` เพื่อรักษา PostgreSQL และ Caddy volumes ที่มีอยู่ Caddy publish เฉพาะ `127.0.0.1:8443`; PostgreSQL dev publish `127.0.0.1:5433` ส่วน Preview ไม่ publish API, Web หรือฐานข้อมูลออกจาก Docker

Caddy ส่ง `/api/*` ไป Go API โดยคง path เดิม และส่ง path อื่นไป Next.js Dev เชื่อมกลับไปที่ `host.docker.internal:3000/8080` ส่วน Preview ใช้ Docker service names ภายใน network ค่า server-only `API_INTERNAL_URL` คือ `http://127.0.0.1:8080` ใน Dev และ `http://api-preview:8080` ใน Preview

Preview API และ Web ใช้ผู้ใช้ non-root, root filesystem แบบ read-only, ไม่มี Linux capabilities และมี writable temporary mounts เฉพาะที่ runtime ต้องใช้

## เริ่มใช้งานบน Windows

เปิด **Git Bash จาก Git for Windows** ที่ repository root โดยต้องมี Bash 4+, Go ที่รองรับ automatic toolchain download, Node.js 22.17.0+, pnpm 10.30.3 และ Docker Desktop ที่เปิด Linux engine แล้ว Go module จะเลือก toolchain 1.27.1 ตามไฟล์ของโปรเจกต์ เครื่องมือ OpenSSL, `timeout`, `ps` และ `cygpath` มากับ Git Bash ส่วน `taskkill.exe` และ `certutil.exe` เป็นของ Windows

คำสั่ง `bash` จาก PowerShell อาจชี้ไป WSL คนละ environment ให้ใช้ Git Bash กับ Go/Node บน Windows โดยตรง:

```bash
bash infra/app.sh init
bash infra/app.sh dev
```

`init` สร้าง `infra/.env.local` ด้วย random credentials และไม่เขียนทับไฟล์เดิม `dev` ติดตั้ง Frontend dependencies จาก lockfile แล้วเริ่ม PostgreSQL, Caddy, Air และ Next.js ใน foreground เปิด URL หลักที่ [http://127.0.0.1:3000/system-status](http://127.0.0.1:3000/system-status)

Dev logs แสดงรวมใน terminal โดยเก็บไฟล์ `dev-api.log`, `dev-web.log` และ `dev-docker.log` ไว้ใน `infra/.state/` ซึ่ง Git ignore หากอยู่ในโฟลเดอร์ `infra` แล้ว ใช้ `bash app.sh <command>`

เปิด Git Bash อีกหน้าสำหรับ Preview หรือ checks:

```bash
bash infra/app.sh preview
bash infra/app.sh check --database
bash infra/app.sh smoke
```

คำสั่งที่จัดการ Docker ตรวจ Engine ก่อนทำงาน คำสั่งเริ่ม service ตรวจพอร์ต `3000`, `8080`, `5433` และ `8443` ตามส่วนที่ใช้ `init` และ `check` ที่ไม่มี `--database` รันได้โดยไม่ต้องเปิด Docker

| คำสั่งหลัง `bash infra/app.sh` | ผล |
|---|---|
| `help` | แสดง commands/options ทั้งหมด |
| `init` | เตรียม local credentials เท่านั้น |
| `infra` | เริ่ม Caddy กับ PostgreSQL dev โดยไม่รัน Go/Next.js |
| `dev` | เริ่ม Full Stack Dev และป้องกัน runner ซ้ำใน checkout เดียวกัน |
| `preview` | build/start Frontend, API, PostgreSQL preview และ Caddy |
| `logs` | ติดตาม Docker service logs |
| `check` | ตรวจ gofmt, vet, Go tests/build และ Frontend lint/standalone build |
| `check --database` | checks เดิมพร้อม integration test โดย PostgreSQL dev ต้องทำงานอยู่ |
| `smoke --mode dev` | ตรวจ certificate จริง, Web/assets, API JSON และ routing ของ Dev |
| `smoke --mode preview` | ตรวจแบบเดียวกันสำหรับ Preview |
| `smoke` | ตรวจทั้งสองโหมดซึ่งต้องทำงานพร้อมกัน |
| `db-stop --mode dev\|preview` | หยุดเฉพาะฐานข้อมูลเพื่อทดลอง readiness |
| `db-start --mode dev\|preview` | เริ่มฐานข้อมูลเดิมและรอจนพร้อม |
| `stop-dev` | หยุด Air/Go/Next.js ที่ runner เป็นเจ้าของและ PostgreSQL dev |
| `stop-preview` | หยุด Frontend/API/PostgreSQL preview โดยไม่กระทบ Dev |
| `down` | หยุดทั้งสองโหมดและ Caddy โดยเก็บ database/CA volumes |
| `cert-export` | export เฉพาะ public Caddy root certificate |
| `trust` | export และ trust root certificate ใน Windows Current User |

`Ctrl+C` ใน terminal ของ `dev` ปิด Air/Go, Next.js และ log followers แต่คง Docker infrastructure ให้ใช้ต่อ `stop-dev` จากอีก terminal หยุด runner และฐานข้อมูล Dev สคริปต์เก็บ PID พร้อมเวลาเริ่มและหยุดเฉพาะ process tree ที่ตัวเองสร้าง ไม่ค้นหาและปิดทุก process จากชื่อ executable

## HTTPS และ local CA

Dev ใช้ HTTP เป็น URL หลักจึงไม่ต้องติดตั้ง certificate หากต้องการเปิด Dev HTTPS หรือ Preview ใน browser ให้เลือก trust CA เอง:

```bash
bash infra/app.sh trust
```

`trust` export เฉพาะ root certificate ไป `infra/.state/caddy-root.crt` แล้ว import เข้า Windows Current User Root Private keys ยังคงอยู่ใน Docker volume `caddy-data` คำสั่ง `down` ไม่ถอน trust และไม่ลบ volume

Root CA มีสิทธิ์ออก certificate ได้กว้างกว่าชื่อโดเมนของโปรเจกต์ ผู้ที่เข้าถึง private key ใน Docker volume ได้จึงอาจออก certificate ที่เครื่องนี้เชื่อถือ ให้จำกัดสิทธิ์เข้าถึง Docker และไม่ export private key หากเลิกใช้งานให้ลบ certificate นี้จาก Current User Trusted Root Certification Authorities และลบ Caddy volume เมื่อไม่ต้องรักษา CA เดิมแล้ว

Go smoke client export public CA มาใช้เฉพาะ process และตรวจ chain กับ hostname จริง โดย dial `127.0.0.1:8443` พร้อม TLS SNI จึงไม่ใช้ `InsecureSkipVerify` หรือ `-k` Playwright ยอมรับ local CA เฉพาะ browser test และไม่เปลี่ยน Windows trust store

ไฟล์ `.env.local` และ `.state/` ถูก ignore จาก Git ต้องรักษา credentials ให้ตรงกับ database volumes เดิม การเปลี่ยนค่าใน `.env.local` ไม่ได้เปลี่ยนรหัสผ่านของ PostgreSQL ที่ initialize ไปแล้ว

## ทดลอง PostgreSQL หยุดและฟื้น

ขณะ Dev หรือ Preview ทำงาน ให้เรียกอีก terminal:

```bash
bash infra/app.sh db-stop --mode preview
bash infra/app.sh db-start --mode preview
```

เมื่อฐานข้อมูลหยุด Liveness ยังตอบ `200`, Readiness ตอบ `503` และหน้า `/system-status` แสดงว่า API ยังทำงานแต่ PostgreSQL ไม่พร้อม หลัง `db-start` ให้กด “ตรวจอีกครั้ง” เพื่อเห็น readiness ฟื้น ไม่มี polling อัตโนมัติ

## แก้ปัญหาที่พบบ่อย

| อาการ | วิธีตรวจและแก้ |
|---|---|
| `bash` เปิด WSL หรือหา Go/Node/Docker ไม่เจอ | เปิด Git Bash แล้วตรวจ `command -v bash go node pnpm docker` |
| Docker Engine unavailable | เปิด Docker Desktop รอ Linux engine พร้อม แล้วเรียก command เดิม |
| Local port ... is in use | หยุดโปรแกรมเจ้าของพอร์ต; สคริปต์ไม่ยึดหรือเปลี่ยนพอร์ตเอง |
| Dev runner มีอยู่แล้ว | ใช้ terminal เดิมหรือเรียก `stop-dev` ก่อนเปิดใหม่ |
| Credentials ไม่ถูกต้อง | ตรวจ `.env.local`; อย่าสร้างรหัสใหม่ทับชุดที่ volumes เดิมใช้ |
| `smoke` ติดต่อไม่ได้ | เปิดโหมดที่เลือกก่อน และระบุ `--mode dev` หรือ `--mode preview` |
| Browser เตือน certificate | ตรวจ hostname แล้วเรียก `trust` เฉพาะเมื่อต้องการเปิด HTTPS ด้วย browser |
| Preview ไม่เห็น source ล่าสุด | เรียก `preview` อีกครั้งเพื่อ rebuild images |

## ผลตรวจและ GitHub Actions

ผล local วันที่ 7 กันยายน 2026 ตรวจด้วย Git Bash, Go project toolchain, Node.js 22.17.0, pnpm 10.30.3 และ Docker Desktop:

| การตรวจ | ผล |
|---|---|
| Frontend ESLint, TypeScript/Next.js build และ standalone output | ผ่าน |
| Go formatting, vet, unit/PostgreSQL integration tests และ build | ผ่าน |
| Compose configuration, Bash syntax, ShellCheck และ workflow actionlint | ผ่าน |
| API/Web multi-stage Docker builds, non-root และ read-only filesystems | ผ่าน |
| Certificate chain/hostname, Web, Next.js asset และ API envelope ผ่าน Caddy | ผ่านทั้ง Dev/Preview |
| Playwright บน Dev HTTP และ Preview HTTPS | ผ่านทั้งฐานข้อมูลพร้อม, หยุด และฟื้น |
| เปิดสองโหมดพร้อมกันและหยุดแยกโหมด | ผ่าน; อีกโหมดยังตอบและ process ที่เป็นเจ้าของถูกปิด |
| Linux `go test -race` พร้อม PostgreSQL integration | ผ่านใน Go Linux container |
| Full CI fixture บน GitHub Actions | ยังไม่รัน; repository ยังไม่มี Git remote |

[ci.yml](../.github/workflows/ci.yml) เตรียมสำหรับ push, pull request และ manual dispatch โดยตรวจ Go/Frontend บน Windows กับ Linux และใช้ Linux integration job สำหรับ race detector, PostgreSQL lifecycle, Docker builds, verified HTTPS, Playwright และ graceful shutdown

[ci-smoke.sh](ci-smoke.sh) ใช้ Compose project ชั่วคราวชื่อ `finance-tracker-ci-<run-id>-<attempt>` และลบเฉพาะ fixture volumes ของ CI ตอนจบ ไม่ใช้ชื่อ local project ผลตรวจ local ไม่แทนผล workflow จนกว่า GitHub Actions จะรันจริง
