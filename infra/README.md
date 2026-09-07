# Backend Development

คู่มือนี้รวม prerequisites, คำสั่ง Dev/Preview/checks, HTTPS, การหยุดระบบ, troubleshooting และผล validation ส่วนขอบเขต implementation, โครงสร้างโค้ด, dependencies และ API/configuration อยู่ใน [README ของ Backend](../apps/backend/README.md)

## ไฟล์ infrastructure

| ไฟล์ | หน้าที่ |
|---|---|
| [backend.sh](backend.sh) | Bash entrypoint สำหรับ Git Bash บน Windows |
| [compose.yaml](compose.yaml) | Dev/Preview profiles, Caddy ร่วมกัน และเวอร์ชัน images ของ PostgreSQL/Caddy |
| [Caddyfile](Caddyfile) | HTTPS และการส่งต่อ `/api/*` โดยคง path |
| [postgres-init.sh](postgres-init.sh) | สร้าง application roles โดยไม่สร้าง business tables |
| [ci-smoke.sh](ci-smoke.sh) | Fixture สำหรับ Linux CI |

## โหมดและขอบเขต network

| ส่วน | Dev | Preview |
|---|---|---|
| URL ที่ใช้ประจำ | `http://127.0.0.1:8080` | `https://preview.finance-tracker.localhost:8443` |
| Go API | Air บน Windows, `127.0.0.1:8080` | binary ใน Docker, ไม่มี published port |
| PostgreSQL | `127.0.0.1:5433`, database/user `finance_dev` | เฉพาะ Docker network, database/user `finance_preview` |
| Source changes | Air compile/restart อัตโนมัติ | ต้องรัน `preview` เพื่อ rebuild image |
| ข้อมูล | volume `postgres-dev-data` | volume `postgres-preview-data` |

ใช้ Compose project เดียวชื่อ `finance-tracker-backend` กับ Caddy หนึ่งตัวซึ่ง publish เฉพาะ `127.0.0.1:8443` แต่ละฐานข้อมูลมี admin password และ application password แยกกัน Preview API ใช้ UID/GID `65532:65532`, root filesystem แบบ read-only และไม่มี Linux capabilities

Caddy ส่ง `/api/*` ไปยัง API ของโหมดนั้นโดยไม่ตัด prefix ส่วน path อื่นตอบ `404` จนกว่าจะเชื่อม Frontend การเชื่อมกลับไปยัง Dev ใช้ `host.docker.internal:8080` และผ่านการตรวจจริงบน Docker Desktop เครื่องนี้แล้ว หากเครื่องอื่นเชื่อมไม่ได้ ให้ตรวจ Docker Desktop และเครือข่ายก่อน ไม่เปลี่ยน Dev API เป็น `0.0.0.0` โดยอัตโนมัติ

Dev ยังมี HTTPS ทางเลือกที่ `https://dev.finance-tracker.localhost:8443` สำหรับตรวจผ่าน proxy โดย `dev` เริ่ม Caddy ตามเดิม การเปลี่ยน entrypoint เป็น Bash ไม่ได้ปิดเส้นทางนี้

## เริ่มใช้งานบน Windows

เปิด **Git Bash จาก Git for Windows** ที่ repository root โดยมี Bash 4+, Go และ Docker Desktop ที่เปิด Linux engine แล้ว เครื่องมือต่าง ๆ เช่น OpenSSL, `timeout`, `ps` และ `cygpath` มีมากับ Git Bash ส่วนการหยุด process และจัดการ trust ใช้ `taskkill.exe` และ `certutil.exe` ของ Windows สคริปต์ไม่เรียก PowerShell, Node หรือ pnpm

คำสั่ง `bash` จาก PowerShell อาจชี้ไปยัง WSL คนละ environment คู่มือนี้ทดสอบโดยใช้ Git Bash กับ Go บน Windows โดยตรง:

```bash
bash infra/backend.sh init
bash infra/backend.sh dev
```

หาก terminal อยู่ในโฟลเดอร์ `infra` อยู่แล้ว ให้ใช้ `bash backend.sh <command>` เช่น `bash backend.sh help` เพื่อดูคำสั่งใน [backend.sh](backend.sh)

`init` สร้าง `infra/.env.local` ด้วย random credentials และไม่เขียนทับไฟล์เดิม ส่วน `dev` เริ่ม Caddy/PostgreSQL แล้วรัน Air ใน foreground แสดง logs สองชุดพร้อมหัวไฟล์ `dev-api.log` และ `dev-docker.log` ซึ่ง Docker logs ระบุชื่อ service อีกชั้นหนึ่ง ไฟล์ logs อยู่ใน `infra/.state/` ที่ Git ignore และเริ่มไฟล์ใหม่เมื่อเปิด dev runner ดูการดาวน์โหลดและแยกเครื่องมือ Dev ใน [Dependencies และ tools](../apps/backend/README.md#dependencies-และ-tools)

เปิด Git Bash อีกหน้าสำหรับ Preview และ checks:

```bash
bash infra/backend.sh preview
bash infra/backend.sh check --database
bash infra/backend.sh smoke
```

คำสั่งที่จัดการ Docker ตรวจ Engine ก่อนทำงาน และคำสั่งเริ่ม service ตรวจพอร์ตที่จะใช้ก่อนเปิด โดย `init` และ `check` ที่ไม่มี `--database` รันได้โดยไม่ต้องเปิด Docker

| คำสั่งหลัง `bash infra/backend.sh` | ผล |
|---|---|
| `help` | แสดงคำสั่งและ options ทั้งหมด; เป็นค่าเริ่มต้นเมื่อไม่ส่ง command |
| `init` | เตรียม local credentials เท่านั้น |
| `infra` | เริ่ม Caddy กับ PostgreSQL dev โดยไม่รัน Go |
| `dev` | เริ่ม infrastructure และ Air; ป้องกัน dev runner ซ้ำใน checkout เดียวกัน |
| `preview` | build image และเริ่ม/อัปเดต Preview พร้อม Caddy |
| `logs` | ดู Docker logs ทุก service ต่อเนื่อง; Go dev logs อยู่ที่ terminal ของ `dev` |
| `check` | ตรวจ gofmt โดยไม่แก้ไฟล์, go vet, tests และ Go build; ข้าม real DB test ถ้าไม่มี `TEST_DATABASE_URL` |
| `check --database` | checks เดิมพร้อม integration กับ PostgreSQL dev ที่ต้องเปิดไว้ก่อน |
| `smoke --mode dev` | ตรวจ HTTPS, live, ready, errors และ routing ของ Dev |
| `smoke --mode preview` | ตรวจแบบเดียวกันสำหรับ Preview |
| `smoke` | ตรวจทั้งสองโหมด โดยทั้งคู่ต้องทำงานอยู่ |
| `stop-dev` | หยุด Air/API ที่ runner นี้เป็นเจ้าของและ PostgreSQL dev; Preview ยังทำงาน |
| `stop-preview` | หยุด API/PostgreSQL preview; Dev ยังทำงาน |
| `down` | หยุดทั้งสองโหมดและ Caddy โดยเก็บ database/CA volumes ไว้ |
| `cert-export` | คัดลอกเฉพาะ public root certificate โดยไม่ติดตั้ง trust; ต้องมี Caddy ทำงานอยู่ |
| `trust` | export root certificate และ trust ใน Windows Current User |

`Ctrl+C` ในหน้าต่าง `dev` ปิด runner และ subprocess ของมัน แต่คง Docker infrastructure ไว้ ใช้ `stop-dev` จากอีก terminal เมื่อต้องการหยุดทั้งโหมด Air รุ่นนี้ใช้การ terminate process บน Windows ระหว่าง reload; graceful shutdown ภายใน 10 วินาทีใช้กับ API ที่ได้รับ interrupt/SIGTERM และตรวจการหยุด production binary ใน Docker แล้ว

Runner บันทึก PID พร้อมเวลาเริ่ม process ป้องกันการสั่งหยุด PID ที่ถูกนำกลับมาใช้ และหยุดเฉพาะ process tree ที่ Bash invocation นี้สร้างขึ้น หากมี lock เก่าหลัง runner จบผิดปกติ ให้เรียก `stop-dev` ก่อนเริ่มใหม่ สคริปต์ไม่ใช้ชื่อ executable เพื่อหยุดทุก process ในเครื่อง

## HTTPS และ local CA

การพัฒนาโดยเรียก Dev HTTP และการตรวจผ่าน `smoke` ไม่ต้องติดตั้ง CA ใน Windows หากต้องการเปิด HTTPS ผ่านเบราว์เซอร์ ให้เลือกเรียกคำสั่งนี้เอง:

```bash
bash infra/backend.sh trust
```

`trust` คัดลอกเฉพาะ root certificate จาก Caddy มาที่ `infra/.state/caddy-root.crt` แล้วใช้ Windows `certutil.exe -user` import ไปยัง Current User Root เมื่อยังไม่มี certificate เดียวกัน Private keys อยู่ใน Docker volume `caddy-data` และไม่ถูก export ไม่ต้อง trust ซ้ำหลัง restart เมื่อยังใช้ volume เดิม

Root CA นี้ไม่ได้จำกัดสิทธิ์ไว้เฉพาะโดเมนโปรเจกต์ ต้องรักษา private keys และสิทธิ์เข้าถึง Docker คำสั่ง `down` ไม่ถอน trust ที่ติดตั้งไปแล้ว ส่วน `cert-export` และ `smoke` ใช้ไฟล์ CA โดยไม่เปลี่ยน Windows trust store

Smoke client ตรวจ certificate chain และ hostname จริง โดย dial `127.0.0.1:8443` พร้อมใช้ hostname ของแต่ละโหมดใน TLS SNI จึงไม่พึ่ง OS DNS และไม่ใช้ `InsecureSkipVerify` หรือ `-k`

ในการตรวจเครื่องนี้ Windows `.NET` resolver ไม่ resolve ชื่อย่อย `.localhost` และ Windows curl/Schannel แจ้งข้อผิดพลาดเรื่อง revocation check กับ local CA จึงใช้คำสั่ง `smoke` เป็นวิธีตรวจ HTTPS ที่ยืนยันแล้ว หาก HTTP client อื่น resolve ชื่อไม่ได้ ให้ตั้ง host mapping ของ client ให้ชื่อทั้งสองชี้ `127.0.0.1` และคง hostname เดิมสำหรับ TLS โปรแกรมนี้ไม่แก้ Windows hosts file และไม่ปิด certificate validation ให้โดยอัตโนมัติ

ไฟล์ `.env.local` และ `.state/` ถูก ignore จาก Git ต้องรักษา credentials ให้ตรงกับ database volumes เดิม การเปลี่ยนค่าใน `.env.local` ไม่ได้เปลี่ยนรหัสผ่านของ PostgreSQL ที่ initialize แล้ว และคำสั่งหยุดระบบไม่ลบ volumes

## แก้ปัญหาที่พบบ่อย

| อาการ | วิธีตรวจและแก้ |
|---|---|
| `bash` เปิด WSL หรือหา Go/Docker ไม่เจอ | เปิด Git Bash และตรวจ `command -v bash go docker`; ใช้ Go บน Windows กับ Docker Desktop |
| Docker Engine unavailable | เปิด Docker Desktop รอ Linux engine พร้อม แล้วเรียก command เดิม |
| Local port ... is in use | หยุดโปรแกรมเจ้าของพอร์ตนั้นก่อน; สคริปต์ไม่ยึดหรือเปลี่ยนพอร์ตเอง |
| A dev runner is already ... | ใช้ terminal ของ runner เดิม หรือเรียก `stop-dev` ก่อนเปิดใหม่ |
| Missing/invalid database credentials | ตรวจรูปแบบ `.env.local`; อย่าสร้างรหัสผ่านใหม่ทับชุดที่ volumes เดิมใช้อยู่ |
| `smoke` ติดต่อไม่ได้ | เปิดโหมดที่เลือกก่อน; ใช้ `smoke --mode preview` เมื่อต้องการตรวจเฉพาะ Preview |
| Browser เตือน certificate | ตรวจว่าใช้ชื่อโดเมนถูกต้อง แล้วเลือก trust CA หากต้องการเปิด HTTPS ผ่าน browser |

Local lifecycle ตรวจบน Git Bash/Windows แล้ว ส่วน Bash checks ใช้ใน Linux CI ได้ การต่อ Caddy กลับไปยัง Go ที่ bind loopback บน Linux/WSL เป็นคนละกรณีกับ Docker Desktop บน Windows และยังไม่ได้ยืนยัน จึงไม่เปลี่ยน network binding เพื่อแก้ให้อัตโนมัติ

## ผลตรวจและ GitHub Actions

ผล local วันที่ 6 กันยายน 2026 ตรวจจาก Go บนเครื่อง `1.27.0` แล้วใช้ project toolchain `1.27.1` ผ่าน automatic toolchain download:

| การตรวจ | ผล |
|---|---|
| Windows formatting, vet, unit tests, Go build | ผ่าน |
| PostgreSQL จริงผ่าน SQLx/pgx และ readiness | ผ่านบน Windows และ Linux container |
| Linux `go test -race -count=1 ./...` | ผ่านพร้อม PostgreSQL integration |
| Multi-stage Docker build และ runtime non-root | ผ่าน |
| HTTPS ผ่าน Caddy, certificate chain/hostname, JSON และ routing | ผ่านทั้ง Dev/Preview ด้วย Go smoke client |
| Caddy container ต่อไปยัง Go ที่ bind Windows loopback | ผ่านโดยไม่ขยาย network binding |
| DB ติดต่อไม่ได้ตอน startup, หยุดขณะทำงาน และกลับมา | ผ่าน; live ยัง 200, ready เปลี่ยน 503 แล้วกลับ 200 |
| เปิดสองโหมดพร้อมกันและหยุดแยกโหมด | ผ่าน; ตรวจว่า dev API ไม่ค้างหลัง `stop-dev` |
| แยก PostgreSQL clusters และคงข้อมูล/CA หลัง restart และ `down`/สร้าง container ใหม่ | ผ่านโดยเทียบ cluster identifiers และ root certificate hash; ยังไม่มี business data ให้ทดสอบ |
| Air reload และ Preview ไม่เปลี่ยนตาม source | ผ่านโดยเทียบ dev process ID กับเวลาเริ่ม Preview container |
| Bash syntax, ShellCheck และ workflow actionlint | ผ่าน |
| Git Bash `init`, `check --database`, Dev/Preview และ HTTPS smoke | ผ่าน |
| Git Bash stop-dev และ SIGINT ซึ่งเป็นสัญญาณของ Ctrl+C | ผ่าน; process tree และ runner ownership ถูกปิดครบ |
| ป้องกัน dev runner ซ้ำและพอร์ต 8080 ที่มีโปรแกรมอื่นใช้อยู่ | ผ่าน; ไม่ยึดหรือหยุด listener ของโปรแกรมอื่น |
| การเปิด URL ผ่าน browser automation | ยังยืนยันไม่ได้ เพราะเครื่องมือ browser ปฏิเสธ URL ก่อนโหลดหน้า |
| GitHub Actions บน GitHub | ยังไม่รัน; repository ยังไม่มี Git remote |

[backend-ci.yml](../.github/workflows/backend-ci.yml) เตรียมสำหรับ push, pull request และ manual dispatch เฉพาะ Backend ใช้ Go checks บน Windows/Linux และ Linux integration job สำหรับ race detector, PostgreSQL lifecycle, Docker production build, HTTPS smoke และ graceful shutdown โดยไม่พึ่ง Frontend

[ci-smoke.sh](ci-smoke.sh) ใช้ Compose project ชั่วคราวชื่อ `finance-tracker-ci-<run-id>-<attempt>` และลบเฉพาะ fixture volumes ของ CI ตอนจบ ไม่ใช้ชื่อ local project ผลตรวจ syntax และองค์ประกอบบนเครื่องยังไม่เท่ากับการยืนยันว่า workflow ได้รันผ่านบน GitHub
