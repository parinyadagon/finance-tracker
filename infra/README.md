# Local Development

[FT-19C validation](../docs/product/ft-19c-validation.md) บันทึก full database checks ที่เปิด runtime suites, local Linux race, owned no-cache Preview/verified HTTPS smoke และ C fixture cleanup โดยแยก remote CI/Budget/owner acceptance ที่ยังรอ

[FT-18B validation](../docs/product/ft-18b-validation.md) บันทึก Accounts/Dashboard UI, full checks, source/runtime binding, verified HTTPS smoke และ actual browser 14 TC พร้อม controlled faults/keyboard/viewport/cleanup หลักฐานหลักใน PAR-237 ดาวน์โหลดกลับตรวจ manifest แล้ว งานนี้หยุดก่อน merge และไม่แทน FT-18C/owner acceptance

[FT-18A validation](../docs/product/ft-18a-validation.md) บันทึก Backend/PostgreSQL lifecycle checks, generated contracts, full `check --database`, Preview/smoke และ [verified HTTPS driver](../apps/backend/test/account_lifecycle_https_check.py) ที่ผ่านจริง 78 requests ตรวจ Compose owner และลบเฉพาะ unique synthetic fixtures หลักฐานคัด/redact และดาวน์โหลดกลับจาก PAR-236 แล้ว ผลนี้ไม่แทน FT-18B UI/FT-18C หรือ owner acceptance

[FT-17 Full-stack validation](../docs/product/ft-17-validation.md) รวม C-owned runtime target binding, exact PostgreSQL writer-first/rollback proofs, HTTPS/browser และ 54-case compiler. รัน `check --database` ให้จบก่อน Preview/browser เพราะคำสั่ง provision/migrate Dev และ recreate Caddy; หลักฐาน local, external attachment และ human acceptance แยกกัน

ผลตรวจและ inventory ของ PAR-223 อยู่ใน [Transaction response validation](../docs/architecture/transaction-response-validation.md). งานนี้ใช้ generation/drift gate เดิม และแยก actual Next browser/server proof กับ dedicated local HTTPS regression ออกจาก owner acceptance.

ผลตรวจ Delete/Undo/cleanup อยู่ใน [FT-14 validation](../docs/product/ft-14-validation.md) Browser fixtures ต้อง opt-in ด้วย `FT14_E2E_DATABASE_FIXTURES=1` และระบุ `FT14_E2E_COMPOSE_PROJECT=finance-tracker-backend` สำหรับ local HTTPS Preview เท่านั้น

ผลตรวจรวม Backend refactor ของ PAR-200 และ checklist เจ้าของอยู่ใน [Backend refactor validation](../docs/product/backend-refactor-validation.md) ซึ่งแยกคำสั่ง/หลักฐานของ checks, PostgreSQL, HTTPS Preview และ browser flows ตามชั้นที่ตรวจจริง

ผลตรวจ Edit Income/Expense รวม A/B/C และ checklist เจ้าของอยู่ใน [FT-13 validation](../docs/product/ft-13-validation.md) SQL fixtures ของ C ใช้ `FT13_E2E_DATABASE_FIXTURES=1` และ `FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend` บน local HTTPS Preview เท่านั้น โดยคืน ledger snapshot ใน `finally`; command และผลจริงอยู่ในรายงาน ไม่เปิด flag นี้กับ production

ผล Transaction list UI/URL state ของ PAR-190 รวม local checks และ scoped HTTPS Preview อยู่ใน [FT-12B validation](../docs/product/ft-12b-validation.md); ยังไม่แทน owner acceptance ของ FT-12C

ผลตรวจรวม FT-12C, SQL fixtures ที่ต้อง opt-in และ owner checklist อยู่ใน [FT-12 validation](../docs/product/ft-12-validation.md) Local browser suite ใช้ `FT12_E2E_DATABASE_FIXTURES=1` และ `FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend`; helper จำกัดเฉพาะ Preview และคืนข้อมูล fixture ใน `finally` ตามรายละเอียดในรายงาน

คู่มือนี้เป็นจุดรวม prerequisites, คำสั่ง Dev/Preview/checks, HTTPS, lifecycle และ troubleshooting ของ Full Stack ส่วนรายละเอียดโค้ดอยู่ใน [README ของ Backend](../apps/backend/README.md) และ [README ของ Frontend](../apps/frontend/README.md)

ผลล่าสุดของ Expense Backend/API และ generated contracts อยู่ใน [FT-11A validation](../docs/product/ft-11a-validation.md) และหัวข้อ [ผลตรวจ FT-11A](#ft-11a-expense-backendapi-และ-generated-contracts--30-กันยายน-2026) ด้านล่าง

ผล Transaction list Backend/API ของ FT-12A รวม TDG, PostgreSQL snapshots, migration 7, generated contracts และ query-plan evidence อยู่ใน [FT-12A validation](../docs/product/ft-12a-validation.md) โดยแยกจาก UI/HTTPS/browser และ owner acceptance ของ FT-12B/C

## ไฟล์ infrastructure

| ไฟล์ | หน้าที่ |
|---|---|
| [app.sh](app.sh) | Bash entrypoint กลางสำหรับ Git Bash บน Windows |
| [app_test.sh](app_test.sh) | Regression ของ Dev startup failure และ cleanup รันด้วย `bash infra/app_test.sh` โดยใช้ isolated fixtures ใน `.audit/dev-startup/` |
| [compose.yaml](compose.yaml) | Dev/Preview profiles, PostgreSQL สองชุด, Preview images และ Caddy ร่วมกัน |
| [Caddyfile](Caddyfile) | HTTPS, HSTS และ same-origin routing ไปยัง Next.js/Go โดยไม่ overwrite CSP/cache policy จาก upstream |
| [postgres-init.sh](postgres-init.sh) | Provision/rotate runtime และ migrator roles แบบ idempotent โดยไม่สร้าง business tables |
| [ci-smoke.sh](ci-smoke.sh) | Full-stack integration fixture สำหรับ Linux CI |
| [ci-windows-check.sh](ci-windows-check.sh) | Native Windows platform checks สำหรับ Git Bash, Go, Node, Corepack และ PowerShell |
| [ci-windows-budget.ps1](ci-windows-budget.ps1) | ตั้ง priority/affinity เฉพาะ Windows CI Worker และ shell ตาม [resource budget](self-hosted/README.md#resource-budget-ของ-full-stack-ci) |
| [production/](production/README.md) | Production Compose, server bootstrap, restricted SSH และ automatic GHCR delivery contract |
| [self-hosted/](self-hosted/README.md) | Self-hosted Windows/Linux CI routing และวิธีใช้ self-hosted-runner-manager กลาง |

## โหมดและ network

| ส่วน | Dev | Preview |
|---|---|---|
| URL หลัก | `http://127.0.0.1:3000/system-status` | `https://preview.finance-tracker.localhost/system-status` |
| Next.js | รันบนเครื่องที่ `127.0.0.1:3000` | `web-preview:3000` ใน Docker ไม่มี published port |
| Go API | Air บนเครื่องที่ `127.0.0.1:8080` | `api-preview:8080` ใน Docker ไม่มี published port |
| PostgreSQL | `127.0.0.1:5433`, runtime `finance_dev`, migrator `finance_dev_migrator` | เฉพาะ Docker network, runtime `finance_preview`, migrator `finance_preview_migrator` |
| Source changes | Next.js/Air reload อัตโนมัติ | ต้องเรียก `preview` เพื่อ rebuild images |
| ข้อมูล | volume `postgres-dev-data` | volume `postgres-preview-data` |

Compose project ใช้ชื่อเดิม `finance-tracker-backend` เพื่อรักษา PostgreSQL และ Caddy volumes ที่มีอยู่ Caddy publish เฉพาะ `127.0.0.1:443`; PostgreSQL dev publish `127.0.0.1:5433` ส่วน Preview ไม่ publish API, Web หรือฐานข้อมูลออกจาก Docker

Caddy ส่ง `/api/*` ไป Go API โดยคง path เดิม ส่ง path อื่นไป Next.js และเป็นเจ้าของ HSTS ที่ HTTPS edge โดย preserve CSP, Referrer Policy และ cache headers จาก upstream Dev เชื่อมกลับไปที่ `host.docker.internal:3000/8080` ส่วน Preview ใช้ Docker service names ภายใน network ค่า server-only `API_INTERNAL_URL` คือ `http://127.0.0.1:8080` ใน Dev และ `http://api-preview:8080` ใน Preview

Preview API และ Web ใช้ผู้ใช้ non-root, root filesystem แบบ read-only, ไม่มี Linux capabilities และมี writable temporary mounts เฉพาะที่ runtime ต้องใช้

## เริ่มใช้งานบน Windows

เปิด **Git Bash จาก Git for Windows** ที่ repository root โดยต้องมี Bash 4+, Go ที่รองรับ automatic toolchain download, Node.js 22.17.0+ พร้อม Corepack และ Docker Desktop ที่เปิด Linux engine แล้ว สคริปต์เรียก pnpm 10.30.3 ผ่าน Corepack ตาม `packageManager` ของ Frontend ส่วน Go module จะเลือก toolchain 1.27.1 ตามไฟล์ของโปรเจกต์ เครื่องมือ OpenSSL, `timeout`, `ps` และ `cygpath` มากับ Git Bash ส่วน `taskkill.exe` และ `certutil.exe` เป็นของ Windows

คำสั่ง `bash` จาก PowerShell อาจชี้ไป WSL คนละ environment ให้ใช้ Git Bash กับ Go/Node บน Windows โดยตรง:

```bash
bash infra/app.sh init
bash infra/app.sh dev
```

`init` สร้าง `infra/.env.local` ด้วย random admin/runtime/migrator credentials และ Auth rate-limit HMAC secrets โดยไม่เขียนทับค่าเดิม หากไฟล์จากเวอร์ชันก่อนยังขาด key คำสั่งจะ append เฉพาะ key นั้น `dev` provision roles และรัน migrations ก่อนเริ่ม Air/Next.js ค่า Sign Up และ Login policies override ผ่าน environment ของคำสั่ง `dev`/`preview` ได้: Sign Up เริ่มที่ `5` ครั้งต่อ `1h`; Login เริ่มที่ `20` ครั้งต่อ IP และ `5` ครั้งต่อบัญชีภายใน `15m` พร้อม delay `250ms` ถึง `2s` ชื่อ environment และ validation contract ดูใน [Backend README](../apps/backend/README.md)

Secret keys ที่ local lifecycle จัดการประกอบด้วย database admin/runtime/migrator credentials และ `DEV_AUTH_RATE_LIMIT_HMAC_SECRET`/`PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET` ทั้งหมดอยู่ในไฟล์ที่ Git ignore โดย API รับเฉพาะ runtime database password กับ HMAC secret ของ environment นั้น

Dev logs แสดงรวมใน terminal โดยเก็บไฟล์ `dev-api.log`, `dev-web.log` และ `dev-docker.log` ไว้ใน `infra/.state/` ซึ่ง Git ignore หากอยู่ในโฟลเดอร์ `infra` แล้ว ใช้ `bash app.sh <command>`

เปิด Git Bash อีกหน้าสำหรับ Preview หรือ checks:

```bash
bash infra/app.sh preview
bash infra/app.sh check --database
bash infra/app.sh smoke
```

คำสั่งที่จัดการ Docker ตรวจ Engine ก่อนทำงาน คำสั่งเริ่ม service ตรวจพอร์ต `3000`, `8080`, `5433` และ `443` ตามส่วนที่ใช้ `init` และ `check` ที่ไม่มี `--database` รันได้โดยไม่ต้องเปิด Docker

| คำสั่งหลัง `bash infra/app.sh` | ผล |
|---|---|
| `help` | แสดง commands/options ทั้งหมด |
| `init` | เตรียม local credentials เท่านั้น |
| `generate-contracts` | Install frozen lockfile แล้วสร้าง tygo TypeScript, Go JSON Schema, standalone pilot validators และ manifest โดย compile ให้ครบก่อน publish |
| `infra` | เริ่ม Caddy/PostgreSQL dev, provision roles และ migrate โดยไม่รัน Go/Next.js |
| `dev` | เริ่ม Full Stack Dev และป้องกัน runner ซ้ำใน checkout เดียวกัน |
| `preview` | build/start Caddy/PostgreSQL, one-shot role provisioning/migration แล้วจึงเปิด Preview API/Web |
| `logs` | ติดตาม Docker service logs |
| `check` | ตรวจ contract drift, gofmt, Go architecture/vet/tests/binaries และ Frontend zero-warning lint, explicit typecheck, tests/standalone build |
| `check --database` | start/provision/migrate Dev database แล้วตรวจ isolated PostgreSQL migrations, constraints, grants และ readiness เพิ่มจาก checks เดิม |
| `smoke --mode dev` | ตรวจ certificate จริง, Web/assets, API JSON และ routing ของ Dev |
| `smoke --mode preview` | ตรวจแบบเดียวกันสำหรับ Preview |
| `smoke` | ตรวจทั้งสองโหมดซึ่งต้องทำงานพร้อมกัน |
| `db-stop --mode dev\|preview` | หยุดเฉพาะฐานข้อมูลเพื่อทดลอง readiness |
| `db-start --mode dev\|preview` | เริ่มฐานข้อมูลเดิม, provision roles ซ้ำและรัน migrations ก่อนรายงานพร้อม |
| `stop-dev` | หยุด Air/Go/Next.js ที่ runner เป็นเจ้าของและ PostgreSQL dev |
| `stop-preview` | หยุด Frontend/API/PostgreSQL preview โดยไม่กระทบ Dev |
| `down` | หยุดทั้งสองโหมดและ Caddy โดยเก็บ database/CA volumes |
| `cert-export` | export เฉพาะ public Caddy root certificate |
| `trust` | export และ trust root certificate ใน Windows Current User |

`Ctrl+C` ใน terminal ของ `dev` ปิด Air/Go, Next.js และ log followers แต่คง Docker infrastructure ให้ใช้ต่อ `stop-dev` จากอีก terminal หยุด runner และฐานข้อมูล Dev สคริปต์เก็บ PID พร้อมเวลาเริ่มของ runner และ native child process แต่ละตัว จึงกู้และปิด process tree เดิมได้แม้ runner หลักถูก terminate ไปก่อน โดยจะตรวจ identity ก่อนปิด ไม่ค้นหา process จากชื่อ executable และตรวจยืนยันว่าพอร์ต `3000`/`8080` ว่างหลังหยุด

### Static analysis ใน local และ CI

`check` เรียก `go run ./cmd/archcheck` กับ deprecated API gate ก่อน vet/tests Tools module pin Staticcheck `v0.8.1` และตรวจ wrapper แยกด้วย vet/tests สำหรับ `SA1019`, `DEPR1001` ของ `go/ast` fields และ `DEPR1002` ของ project APIs/packages การเรียก Frontend `corepack pnpm lint` รวม typed deprecation และ lockfile package metadata checks แล้วเรียก `corepack pnpm typecheck` ก่อน tests/build [Full-stack CI](../.github/workflows/ci.yml) เรียก `check` ตามขอบเขต CI ด้านล่าง และตรวจ tidy drift ของทั้งสอง Go modules บน Linux เท่านั้น โดยปิด `actions/setup-go` archive cache ทั้งสอง OS และใช้ caches เดิมของ self-hosted runners รายกฎ, source scope และข้อยกเว้น ESLint exact version อยู่ใน [Backend Architecture](../docs/architecture/backend-architecture.md#static-analysis-ที่มี-implementation) และ [Frontend Architecture](../docs/architecture/frontend-architecture.md#static-analysis-ที่มี-implementation)

Windows CI ใช้ `bash infra/ci-windows-check.sh` สำหรับ native platform probes และ API/migrator `.exe` builds โดยไม่รัน application unit suites, analyzers, contract runner หรือ Frontend pipeline ซ้ำ Native builds ไม่คืน Windows application test/contract parity เดิม ผู้พัฒนาบน Windows ยังเรียก `bash infra/app.sh check` เพื่อรันชุดเต็มได้ตามเดิม รายละเอียด probes, ขอบเขตแต่ละ job และ resource budget อยู่ใน [Self-hosted CI](self-hosted/README.md)

Frontend `test` รัน architecture/deprecation probes ก่อน UI/HTTP tests ที่เหลือเพื่อลดการแย่ง CPU ระหว่าง ESLint/TypeScript initialization กับ UI ทุก tests ยังอยู่ในคำสั่งเดียวกัน และไม่ได้เพิ่ม business-test timeouts

CI พัก test runners ชั่วคราวด้วย `FINANCE_CI_PAUSE_RUNTIME_TESTS: "true"` จุดเดียวใน [workflow](../.github/workflows/ci.yml) เมื่อ `CI=true` และ flag นี้เป็น `true` เท่านั้น `app.sh check` พัก Backend unit tests, tools-module unit tests และ production shell behavior tests พร้อมข้อความ `PAUSED / NOT RUN` ส่วน Frontend เลือก `pnpm test:static` แทนชุดเต็ม จึงยังรัน 175 static checker tests ในสี่ suites แต่ไม่รัน runtime/component tests Formatting, architecture/deprecation gates, vet, contract drift, Frontend lint/typecheck/build และ Go builds ยังทำงาน ค่า local ปกติยังรัน checks และ tests ชุดเต็ม

Job `Infrastructure lint and runtime integration` ยังคง checkout และ ShellCheck แต่พัก setup Go/Node, Frontend/Chromium install, production Compose contract rendering/bootstrap integration, full-stack fixture และ failure artifact upload Summary ระบุรายการที่พักเป็น `PAUSED / NOT RUN` โดยไม่ถือว่ารายการเหล่านั้นผ่าน `app.sh check` ไม่เรียก `production/check.sh` ระหว่างพัก จึงไม่รัน shell behavior fixtures ที่ใช้ fake commands ส่วน workflow ยังตรวจ Bash syntax ของ production scripts Windows พัก resource budget guard tests และ cross-shell/path roundtrip tests แต่ยังใช้ resource budget จริง ตรวจ toolchain metadata, PowerShell parser และ native builds

คืน runtime checks โดยเปลี่ยน flag ใน workflow เป็น `"false"` แล้วตรวจผล workflow จริงก่อนอ้าง coverage ครบ Resource budgets และลำดับ jobs เดิมยังคงอยู่ รายละเอียดอยู่ใน [Self-hosted CI](self-hosted/README.md)

`check` ที่ไม่มี `--database` ไม่ใช่หลักฐานว่า PostgreSQL integration ผ่าน Tests ที่ต้องใช้ฐานข้อมูลจะ skip ตาม fixtures เดิม เช่นเดียวกับผล local ที่ไม่แทน GitHub Actions หรือ HTTPS/browser acceptance

PAR-221 เพิ่ม contract drift gate ที่ regenerate ทั้งชุดลง temporary directory และเทียบ expected inventory/manifest/bytes โดยไม่แก้ tracked outputs จับ missing/changed/stale, DTO และ metadata-only drift ทั้ง schema/validator/declaration กับ tygo เดิม CI ใช้ `check` เดียวกัน ราย implementation, compatibility debt และหลักฐานอยู่ใน [Schema generation pilot](../docs/architecture/schema-generation-pilot.md)

## HTTPS และ local CA

Dev ใช้ HTTP เป็น URL หลักจึงไม่ต้องติดตั้ง certificate หากต้องการเปิด Dev HTTPS หรือ Preview ใน browser ให้เลือก trust CA เอง:

```bash
bash infra/app.sh trust
```

`trust` export เฉพาะ root certificate ไป `infra/.state/caddy-root.crt` แล้ว import เข้า Windows Current User Root Private keys ยังคงอยู่ใน Docker volume `caddy-data` คำสั่ง `down` ไม่ถอน trust และไม่ลบ volume

Root CA มีสิทธิ์ออก certificate ได้กว้างกว่าชื่อโดเมนของโปรเจกต์ ผู้ที่เข้าถึง private key ใน Docker volume ได้จึงอาจออก certificate ที่เครื่องนี้เชื่อถือ ให้จำกัดสิทธิ์เข้าถึง Docker และไม่ export private key หากเลิกใช้งานให้ลบ certificate นี้จาก Current User Trusted Root Certification Authorities และลบ Caddy volume เมื่อไม่ต้องรักษา CA เดิมแล้ว

Go smoke client export public CA มาใช้เฉพาะ process และตรวจ chain กับ hostname จริง โดย dial `127.0.0.1:443` พร้อม TLS SNI จึงไม่ใช้ `InsecureSkipVerify` หรือ `-k` Playwright ยอมรับ local CA เฉพาะ browser test และไม่เปลี่ยน Windows trust store

ไฟล์ `.env.local` และ `.state/` ถูก ignore จาก Git Role provisioning รันทุกครั้งที่ database เริ่มและทำให้รหัสผ่าน runtime/migrator ใน PostgreSQL ตรงกับไฟล์ โดย admin credential ต้องยังตรงกับ volume เดิม Migrator ถือ `CREATE`/DDL; runtime ถูก revoke schema `CREATE` และได้รับเฉพาะ `USAGE` กับสิทธิ์รายตารางที่ migrations กำหนด

## Production delivery

Production ใช้ Compose และ scripts แยกใน [production/](production/README.md) API/Web ไม่มี published ports, เชื่อม shared Caddy/PostgreSQL ผ่าน external networks คนละ boundary และรับ database credentials จาก runtime file นอก Git GitHub Actions build images บน runner แล้วส่งเฉพาะ commit SHA กับ immutable GHCR digests ไปยัง restricted server command จึงไม่มี source build บน shared server

Full-stack CI รันอัตโนมัติเมื่อเปิด อัปเดต commit หรือเปิด pull request ไป `main` อีกครั้ง ส่วนการ push ที่ไม่มี pull request ไม่รัน CI อัตโนมัติ Manual dispatch ยังใช้ตรวจเพิ่มเติมได้ตามขอบเขตด้านล่าง การ Publish stable GitHub Release เป็น Go-live authorization ส่วน manual `Production Delivery` ใช้เข้า Maintenance เท่านั้น ทั้งสองเส้นทางเรียก reusable Preview CI ก่อน build immutable images และ production cutover ขณะพัก runtime tests gate นี้อาจเขียวด้วย coverage ที่ลดลง จึงไม่ยืนยัน full-stack หรือ production readiness รายละเอียด rollback, secrets และข้อจำกัดของ repository-level protection อยู่ในคู่มือ production

## ทดลอง PostgreSQL หยุดและฟื้น

ขณะ Dev หรือ Preview ทำงาน ให้เรียกอีก terminal:

```bash
bash infra/app.sh db-stop --mode preview
bash infra/app.sh db-start --mode preview
```

เมื่อฐานข้อมูลหยุด Liveness ยังตอบ `200`, Readiness ตอบ `503` และหน้า `/system-status` แสดงว่า API ยังทำงานแต่ PostgreSQL ไม่พร้อม หากฐานข้อมูลกลับมาแต่ migration/Auth/Ledger schema หายหรือล้าสมัย readiness ยังคง `503` หลัง `db-start` provision/migrate สำเร็จให้กด “ตรวจอีกครั้ง” เพื่อเห็น readiness ฟื้น ไม่มี polling อัตโนมัติ

## แก้ปัญหาที่พบบ่อย

| อาการ | วิธีตรวจและแก้ |
|---|---|
| `bash` เปิด WSL หรือหา Go/Node/Corepack/Docker ไม่เจอ | เปิด Git Bash แล้วตรวจ `command -v bash go node corepack docker` |
| ติดตั้ง Frontend ไม่ผ่านด้วย `error: CommandNotFound` ทั้งที่หา `corepack` เจอ | ตรวจ `corepack --version` และ `corepack pnpm --version`; proxy ของ Node version manager อาจมีอยู่แม้ Node รุ่นที่ใช้อยู่ไม่มี Corepack โดย [Node.js 25+ ไม่ bundle Corepack แล้ว](https://nodejs.org/download/release/v25.8.0/docs/api/corepack.html) ให้ติดตั้งใน Node รุ่นปัจจุบันด้วย `npm install --global corepack` ตาม [คู่มือ Corepack](https://github.com/nodejs/corepack#manual-installs) หาก NVM แจ้ง `NVM4306` หลังการติดตั้งที่ตั้งใจไว้ ให้รัน `nvm reshim` เพื่อลงทะเบียน package-manager entrypoints แล้วตรวจสองคำสั่งเดิมก่อนรัน `dev` ใหม่ |
| Docker Engine unavailable | เปิด Docker Desktop รอ Linux engine พร้อม แล้วเรียก command เดิม |
| Local port ... is in use | หยุดโปรแกรมเจ้าของพอร์ต; สคริปต์ไม่ยึดหรือเปลี่ยนพอร์ตเอง |
| Dev runner มีอยู่แล้ว | ใช้ terminal เดิมหรือเรียก `stop-dev` ก่อนเปิดใหม่ |
| Credentials ไม่ถูกต้อง | ตรวจ `.env.local`; อย่าสร้างรหัสใหม่ทับชุดที่ volumes เดิมใช้ |
| `smoke` ติดต่อไม่ได้ | เปิดโหมดที่เลือกก่อน และระบุ `--mode dev` หรือ `--mode preview` |
| Browser เตือน certificate | ตรวจ hostname แล้วเรียก `trust` เฉพาะเมื่อต้องการเปิด HTTPS ด้วย browser |
| Preview ไม่เห็น source ล่าสุด | เรียก `preview` อีกครั้งเพื่อ rebuild images |

## ผลตรวจและ GitHub Actions

ผล local สำหรับ FT-08E ตรวจวันที่ 26 กันยายน 2026 ด้วย Git Bash/PowerShell, Go project toolchain, Node.js, pnpm 10.30.3 และ Docker Desktop โดยใช้ `bash infra/app.sh check --database`, `bash infra/app.sh preview`, `bash infra/app.sh smoke --mode preview` และ Playwright สองรอบตาม Sign Up mode รายการที่ไม่ได้รันซ้ำระบุแยกในตาราง

| การตรวจ | ผล |
|---|---|
| Frontend Vitest 158 tests, ESLint, TypeScript/Next.js build และ standalone output | ผ่านวันที่ 26 กันยายน 2026 |
| Go formatting, vet, unit/PostgreSQL integration tests, API/migrator builds | ผ่านวันที่ 26 กันยายน 2026; integration ครอบคลุม migrations 1–4, concurrent preparation/completion, rollback, owner isolation ของ accounts/categories, grants และ Auth lifecycle |
| Tygo generation และ generated contract drift | ผ่านวันที่ 26 กันยายน 2026 สำหรับ Platform/Auth/Ledger DTOs; Frontend ใช้ generated Ledger DTOs ใน Onboarding และ Dashboard แล้ว |
| Compose configuration, Bash syntax, ShellCheck และ workflow actionlint | Production Bash syntax ผ่านใน `check --database`; Compose/ShellCheck/actionlint เคยผ่านวันที่ 21 กันยายน 2026 แต่ไม่ได้รันซ้ำในรอบนี้ |
| Production deploy behavior และ isolated PostgreSQL bootstrap | เคยผ่าน local Linux tests วันที่ 21 กันยายน 2026; ไม่ได้รันซ้ำในรอบนี้ |
| API/Web multi-stage Docker builds, non-root และ read-only filesystems | Preview images build และ start ผ่านวันที่ 26 กันยายน 2026; runtime security properties เคยผ่านก่อนหน้า ไม่ได้ตรวจซ้ำในรอบนี้ |
| Certificate chain/hostname, Web, Next.js asset และ API envelope ผ่าน Caddy | Preview smoke ผ่านวันที่ 26 กันยายน 2026; Dev smoke ไม่ได้รันซ้ำ |
| Playwright บน Preview HTTPS | ผ่าน 9 enabled scenarios วันที่ 26 กันยายน 2026 แยกเป็น Sign Up mode 4 scenarios และ `SIGNUP_E2E_MODE=skip` อีก 5 scenarios; disabled-Sign Up fixture ข้ามตาม mode ครอบคลุม category preparation, concurrent retry, invalid account, account gate, Dashboard, reload, Auth lifecycle, System Status, CSP และ response headers |
| เปิดสองโหมดพร้อมกันและหยุดแยกโหมด | เคยผ่านก่อนหน้า; ไม่ได้รันซ้ำในรอบนี้ |
| Linux `go test -race` พร้อม PostgreSQL integration | ผ่านใน CI ของ PR #12 วันที่ 26 กันยายน 2026; ผลของ FT-08E ให้ตรวจจาก CI run ของ branch นี้โดยตรง |
| Full CI fixture บน GitHub Actions | PR #12 ผ่านทั้ง Windows, Ubuntu และ PostgreSQL/Playwright/Docker; ผลของ FT-08E ให้ตรวจจาก CI run ของ branch นี้โดยตรง |

[ci.yml](../.github/workflows/ci.yml) รันผ่าน `pull_request` ไป `main` เมื่อเกิด `opened`, `synchronize` หรือ `reopened` โดย jobs รับเฉพาะ PR จาก repository เดียวกัน การ push branch ที่ไม่มี pull request ไม่รัน CI อัตโนมัติ Workflow ยังรองรับ manual dispatch และเป็น reusable Preview gate ที่ Production Delivery เรียกสำหรับ release และ maintenance

Manual dispatch ใช้ตรวจเพิ่มเติม แต่ไม่เป็นหลักฐานผ่าน PR gate เพราะ GitHub ไม่แสดง checks จาก `workflow_dispatch` ใน PR checks และไม่ใช้ผ่าน required status checks แม้รันผ่านบน head commit เดียวกัน ดู [Troubleshooting required status checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks#checks-from-some-workflow-jobs-are-not-evaluated) ให้ตรวจผลจาก `pull_request` run ของ PR ล่าสุดก่อนสรุป readiness

Linux รัน Go/Frontend checks ตาม flag พัก runtime ข้างต้น ส่วน Windows รัน platform checks ตามขอบเขตข้างต้น Linux integration job รอ checks ทั้งสองผ่านก่อนรัน ShellCheck และรายงานรายการที่พัก เมื่อคืน flag เป็น `"false"` จึงกลับมาตรวจ production Compose contract/bootstrap integration, race detector, PostgreSQL lifecycle, Docker builds, verified HTTPS, Playwright และ graceful shutdown สถานะและผล final-head run ของขอบเขต CI นี้อยู่ใน [PR #56](https://github.com/parinyadagon/finance-tracker/pull/56) Workflow นี้ไม่ถือ secrets สำหรับ deployment และไม่เปลี่ยน production

ภายในแต่ละ workflow run ให้ CI ทำงานทีละ job โดย matrix ของ `checks` ใช้ `max-parallel: 1` และ `integration` รอ `checks` ทั้งสองระบบผ่านก่อนเริ่ม เพื่อลดการใช้ทรัพยากรสูงสุดพร้อมกันบนเครื่อง runner โดยแลกกับเวลารวมของ workflow ที่นานขึ้น

[ci-smoke.sh](ci-smoke.sh) ใช้ Compose project ชั่วคราวชื่อ `finance-tracker-ci-<run-id>-<attempt>` และลบเฉพาะ fixture volumes ของ CI ตอนจบ ไม่ใช้ชื่อ local project ผลตรวจ local ไม่แทนผล workflow จนกว่า GitHub Actions จะรันจริง

ช่วง graceful shutdown สร้าง unused TCP connection จาก `nc` ภายใน Caddy ไป Web และรอจนพบ `ESTABLISHED` ของ process นั้นก่อนทดสอบ จากนั้นหยุด Caddy ให้ socket ของ gateway ปิดก่อนหยุด Web/API พิมพ์ชื่อ service, state, exit code และ OOM flag ก่อน assertions โดยคง API exit `0`, Web exit `0` หรือ `143` และตรวจ Caddy exit `0` แล้วเริ่มทั้งสาม service ด้วย `up -d --no-deps` ก่อน HTTPS smoke สุดท้าย Fixture มีเวลาจำกัดและสิ้นสุดพร้อม container ของ Caddy

ผล focused regression บน images จาก CI ที่ล้มยืนยันว่าลำดับเดิมได้ Web exit `137` ส่วนลำดับใหม่ผ่านสองรอบด้วย Caddy `0`, API `0`, Web `143` และ verified HTTPS smoke หลัง restart ขณะ PostgreSQL unavailable การตรวจนี้รันเฉพาะ shutdown block จึงไม่แทน PostgreSQL/race/Playwright/persistence ของ workflow เต็ม ติดตามผล Full-stack CI ของ commit ที่ส่งตรวจและหลักฐานแนบได้ที่ [PAR-230](https://linear.app/parinyadagon/issue/PAR-230)

### ผลตรวจ FT-09A — 26 กันยายน 2026

- `bash infra/app.sh check` ผ่านใน worktree ของ FT-09A: Go formatting/vet/unit, API/migrator builds, generated contract drift, Frontend Vitest 158/158, ESLint และ Next.js production/standalone build
- `go test -count=1 ./...` ผ่านเมื่อกำหนด `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE` ให้ฐาน Dev ที่รันอยู่; PostgreSQL integration tests ใช้ schema แยกซึ่งลบหลังจบ รวมกรณีเพิ่มหลายบัญชี, ชื่อซ้ำพร้อมกัน และแยกข้อมูลสองผู้ใช้
- หลังเพิ่ม tests ใน PR #14 จาก checkout หลัก: `go test -count=1 -run '^TestAdditionalAccount' -v ./internal/ledger/adapter/postgres` และ `go test -count=1 ./...` ผ่านเมื่อใช้ Dev PostgreSQL กับ isolated schemas; กรณีใหม่ตรวจชื่อซ้ำต่างตัวพิมพ์/Unicode และตรวจจำนวนบัญชีกับหมวดหลัง validation หรือ account insert ล้มเหลว ส่วน `bash infra/app.sh check` ผ่านรวม generated contract drift, Vitest 158/158, lint และ build
- รอบก่อน `bash infra/app.sh check --database` ใน worktree ของ FT-09A หยุดก่อนรัน tests เพราะ Compose project เป็นของ checkout หลักที่เปิดอยู่; ไม่หยุด checkout นั้น ผล database tests จึงอ้างคำสั่ง Go ด้านบน ไม่อ้างว่า `check --database` ผ่าน
- HTTPS Preview E2E ของ flow จัดการหลายบัญชียังไม่ได้รันใน FT-09A เพราะ UI อยู่ใน FT-09C และการตรวจ flow รวมอยู่ใน FT-09D

### ผลตรวจ FT-09B — 26 กันยายน 2026

- `go test -count=1 ./...` ผ่านเมื่อกำหนด `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE` ให้ Dev PostgreSQL ที่รันอยู่; tests ใช้ isolated schemas ครอบคลุม account update, stale version, owner isolation, `first_used_at`, ชื่อซ้ำ, concurrent updates และ runtime grants
- `bash infra/app.sh check` ผ่านเมื่อเรียกด้วย Git Bash: contract drift, Go formatting/vet/unit/build, Frontend Vitest 158/158, ESLint และ Next.js production build; คำสั่งนี้ไม่ได้รัน PostgreSQL integration ซ้ำ
- ยังไม่ได้รัน HTTPS Preview E2E ของหน้าแก้บัญชี เพราะ UI อยู่ใน FT-09C และการตรวจ flow รวมอยู่ใน FT-09D

### ผลตรวจ FT-09C — 28 กันยายน 2026

- `bash infra/app.sh preview` build/start HTTPS Preview ผ่านโดยใช้ API และ PostgreSQL จริง
- จาก `apps/frontend` รัน `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1` ผ่าน 9 scenarios; ข้าม disabled-Sign Up scenario 1 รายการตาม mode ชุดบัญชีใช้ session จาก Sign Up/Onboarding เดิมโดยไม่เพิ่มจำนวนการสมัครสำหรับ rate-limit tests
- ตรวจ Settings → เพิ่มบัญชีธนาคารยอด `1,250.75` และกระเป๋าเงินยอด `0.00` วันที่ `2026-09-24`: POST ตอบ `201`, request/response มี fields และ minor units ถูกต้อง; reload แล้วยังเห็นชื่อ ประเภท ยอดตั้งต้น balance และวันที่ครบ
- Keyboard tests ผ่าน Tab/Shift+Tab, ArrowRight, Space และ Enter รวม labels, validation focus สำหรับชื่อ/ประเภท/ยอดตั้งต้น และโฟกัสช่องชื่อหลังเลือกแก้บัญชีหรือเพิ่มบัญชีใหม่
- Viewport `390×844`, `768×1024`, `1024×768`, `1440×900` ผ่าน visibility/bounds/horizontal-overflow checks และตรวจ screenshots แบบเต็มหน้ากับ viewport จริงทั้งสี่ขนาดแล้ว ฟอร์ม ข้อความ validation และปุ่มใช้งานได้; artifacts อยู่ใน `apps/frontend/test-results/` ซึ่ง Git ignore
- `corepack pnpm test` ผ่าน Vitest 174/174, `corepack pnpm lint`, `corepack pnpm build` และ `corepack pnpm exec tsc --noEmit` ผ่าน; generated contract drift ผ่านจาก `bash infra/app.sh check` ในรอบก่อนเพิ่ม E2E ของวันเดียวกัน
- iPad ในรอบนี้เป็น viewport Chromium ทั้งแนวตั้งและแนวนอน ยังไม่ได้ตรวจ Safari/อุปกรณ์จริง, `check --database`, Linux full CI/race หรือ full-stack update/409; พฤติกรรม validation/network/409 ยืนยันจาก component/API transport tests ของ FT-09C

### ผลตรวจแก้การกรอกข้อมูลระหว่างบันทึก FT-09C — 28 กันยายน 2026

- TDG Red: regression test ของการเพิ่มบัญชีล้มเหลวที่ `toBeDisabled()` ของช่องชื่อขณะคำขอยังไม่ตอบกลับ ก่อนเพิ่มการล็อกฟอร์ม
- จาก `apps/frontend` รัน `corepack pnpm exec vitest run features/accounts/accounts-page-content.test.tsx` ผ่าน 16/16; ตรวจการล็อกทั้งสี่ช่องระหว่าง create/update, request เพียงครั้งเดียวและ payload เดิม, การเปิดฟอร์ม/ล้างค่าหลังสำเร็จ, validation focus ทั้งสี่ช่องและการส่งข้อมูลผิดซ้ำ รวม server validation พร้อม retry, `409` และ network outcome ที่ไม่แน่ชัด
- `corepack pnpm exec tsc --noEmit` ผ่าน; `bash infra/app.sh check` ผ่านเมื่อเรียกด้วย Git Bash รวม production Bash syntax, Go formatting/vet/unit/build, generated contract drift, Frontend Vitest 181/181, ESLint และ Next.js production/standalone build
- ไม่ได้รัน HTTPS Preview E2E, `check --database`, Linux full CI/race หรือ Safari/อุปกรณ์จริงซ้ำในรอบแก้นี้ ผล E2E ในหัวข้อก่อนหน้าเป็นผลของรอบก่อนแก้การล็อกฟอร์ม
- ไม่ได้รัน Frontend coverage เพราะยังไม่ได้ configure coverage provider; ข้าม TDG phase helper เพราะ SHA-256 ไม่ตรงค่าที่ skill กำหนด โดยตรวจ Red/Green จากผล tests จริง

### ผลตรวจ FT-09D — 28 กันยายน 2026

ตรวจบน Windows ด้วย Git Bash/PowerShell, project Go toolchain, pnpm 10.30.3, Docker Desktop และ Playwright Chromium หลักฐานระดับ requirement กับ checklist ที่ยังรอเจ้าของอยู่ใน [FT-09 validation](../docs/product/ft-09-validation.md)

| คำสั่ง/การตรวจ | ผลจริง |
|---|---|
| `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out` จาก `apps/backend` | Unit baseline ผ่าน, statement coverage รวม 61.3%; รอบ baseline ไม่ตั้ง PostgreSQL fixture จึงข้าม database integration ไม่อ้างว่า Frontend มี coverage provider |
| `bash infra/app.sh check --database` จาก root | ผ่าน production Bash syntax, generated contract drift, Go formatting/vet/tests/build รวม Dev PostgreSQL integration บน isolated schemas, Vitest 181/181, ESLint และ Next.js production/standalone build |
| `corepack pnpm exec tsc --noEmit` และ `corepack pnpm exec eslint test/e2e/account-validation-fixture.ts test/e2e/sign-up.spec.ts` จาก `apps/frontend` | ผ่านหลังเพิ่ม FT-09D fixture ครบ |
| `bash infra/app.sh preview` จาก root | Build/start HTTPS Preview ผ่าน; ไม่มีการลบ volume หรือข้อมูลเดิม |
| `bash infra/app.sh smoke --mode preview` จาก root | ผ่าน verified certificate chain/hostname, Web/assets, liveness, readiness 200, routing และ error envelope |
| `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1` จาก `apps/frontend` | ผ่าน 9 scenarios ใน 48.9 วินาที ข้าม disabled-Sign Up scenario 1 รายการตาม mode; Auth scenario รวม FT-09D steps ใช้เวลา 40.3 วินาที |
| อ่านเอกสารและตรวจ relative links/diff | ตรวจ PRD, Account Lifecycle workflow, Database Design/ERD และ implementation READMEs; แก้ข้อความว่า UI หลายบัญชียังไม่มีและ runtime grants ที่ล้าสมัย โดยไม่เปลี่ยน business rules/diagrams |

FT-09D เพิ่ม assertions ของ update/version/reload, Dashboard balance, สอง browser contexts ถือ version เดียวกัน, conflict/draft/load-latest/retry, duplicate/invalid payload ที่ไม่เขียน DB, ownership/account gate และ network outcome ใช้ API/PostgreSQL จริง ส่วน network fault injection ตัด response หลัง commit, abort request ก่อนส่ง และจำลอง status-read 503 ที่ browser boundary โดยไม่ปิดฐานข้อมูล

รอบแรกที่รันเฉพาะ Auth scenario ผ่าน flow แก้บัญชีแล้ว แต่ timeout หลัง `check --database` recreate Caddy ระหว่าง E2E ทำให้ Sign Up fixture ติดต่อไม่ได้ รอบผ่านจึงรัน lifecycle ให้เสร็จก่อนเริ่ม E2E และใช้ temporary random `PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET` ผ่าน environment ของคำสั่ง Preview เพื่อแยก rate-limit keys ของการทดสอบ โดยรักษา counters/ข้อมูลเดิมและไม่แก้ `infra/.env.local` หลังจบรอบคืน API configuration จากไฟล์เดิมด้วย `docker compose --project-name finance-tracker-backend --file infra/compose.yaml --env-file infra/.env.local --profile preview up -d --no-deps --wait api-preview`; health ผ่าน

ยังไม่ได้รัน Linux full CI/race, disabled-Sign Up mode, Safari/อุปกรณ์จริง หรือเจ้าของตรวจรับในรอบ FT-09D นี้ การตรวจ viewport/keyboard เป็น automated Chromium results และยังไม่มี PR review ของ FT-09D จึงยังไม่ปิด parent FT-09 ส่วน archive/unarchive/delete, Transaction, Budget, Reports และ Dashboard เต็มอยู่นอก implementation ที่ตรวจในรอบนี้

### ผลตรวจ FT-10A — 28 กันยายน 2026

ตรวจบน Windows ด้วย project Go toolchain, Git Bash, pnpm 10.30.3 และ Dev PostgreSQL ที่รันอยู่ โดย database tests ใช้ isolated schemas และ cleanup เฉพาะ schemas ของ tests ไม่มีการลบ local volumes หรือข้อมูลเดิม

- TDG unit coverage baseline ก่อนแก้โค้ด: `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out` จาก Backend ผ่าน รวม 61.3% statements; baseline นี้ไม่ได้ตั้ง PostgreSQL fixture จึงข้าม database integration
- TDG Red → Green: AmountMinor happy path เริ่มจาก undefined type/constructor, negative amount เริ่มจากรับค่าศูนย์ได้; optional Unicode note เริ่มจาก undefined constructor แล้ว negative note เริ่มจากยอมรับเกิน 500 code points; Income factory เริ่มจาก undefined constructor แล้ว ownership/archived/type/value/time cases เริ่มจากยอมรับข้อมูลผิด ก่อนเพิ่ม guards จนผ่าน
- Migration Red → Green: Income/replay record เริ่มจาก missing tables; invalid Income rows เริ่มจากยังไม่มี constraints; runtime grant tests เริ่มจากไม่มีสิทธิ์ที่ต้องใช้; readiness test เริ่มจากคืน 200 เมื่อ Transaction column หาย ก่อนแก้เป็น 503 ผ่าน tests จริง Helper digest `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรง TDG skill จึงไม่ execute helper และใช้ผล test runner ระบุ phase; commit ใช้ Conventional Commits/atomic change ตาม AGENTS.md
- `bash infra/app.sh check --database` ผ่านครบ: production Bash syntax, Go formatting/vet/tests/API+migrator builds, generated contract drift, Vitest 181/181, ESLint และ Next.js production/standalone build; Dev database เพิ่ม migrations 5–6 ในรอบแรก และรอบผ่านสุดท้าย migrate เป็น no-op
- PostgreSQL integration ครอบคลุม fresh/concurrent/repeated migrations, upgrade 4 → 6 โดยรักษาบัญชีเดิม, columns/types/constraints/indexes, Income round trip, cross-owner/wrong-type references, shapes ของทั้งสี่ประเภท, Undo metadata/RESTRICT references, idempotency key scope/hash/metadata/retention, least-privilege grants และ readiness เมื่อ version/required columns หาย
- รอบ full checks แรกหยุดที่ test คาด SQLSTATE ของ `ON DELETE RESTRICT` เป็น 23503 แต่ PostgreSQL คืน 23001; แก้ assertion ตาม behavior จริง รัน focused case ผ่าน แล้วรัน full checks ใหม่ผ่าน ไม่เปลี่ยน RESTRICT constraint
- อ่าน PRD/workflow/architecture/database docs และตรวจ relative file targets ของเอกสารที่แก้ พร้อม `git diff --check`; ไม่แก้ requirement หรือ workflow behavior

FT-10A มี schema และ Income Domain foundation เท่านั้น; create use case, atomic claim/replay/account-lock orchestration และการตั้ง usage markers ตอน commit อยู่ FT-10B, API/read views อยู่ FT-10C และ UI อยู่ FT-10D ไม่ได้รัน Preview rebuild/smoke/E2E, Linux CI/race หรือเจ้าของตรวจรับในรอบ local นี้ และยังไม่ปิด FT-10A/parent จากผล checks เพียงอย่างเดียว

### ผลตรวจ FT-10B — 29 กันยายน 2026

ตรวจใน managed worktree `ft-10b-income` บน Windows โดยรักษางาน design และ `TDG.md` เดิมใน checkout หลักไว้ Backend tests ใช้ PostgreSQL Dev ที่เปิดอยู่กับ isolated schemas ของ test fixtures และ cleanup เฉพาะ schemas ของ tests

- TDG unit baseline: `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out` ผ่าน รวม 62.6% statements; รอบ baseline ไม่ตั้ง database environment จึงข้าม PostgreSQL integration
- Red → Green จาก tests จริง: Income orchestration เริ่มจาก missing service/ports; replay เริ่มจากยังล็อกและเขียนซ้ำ; invalid input เริ่มจากเปิด transaction ก่อนตรวจ; post-lock reference/time errors เริ่มจากยังไม่คืน field validation; UUID ที่มี separator เกินเริ่มจากถูกยอมรับ แล้วเพิ่ม guards จนผ่าน Refactor แยก Platform Store/adapter และใช้ Account lock implementation เดียวกับ account edit Helper checksum ยังไม่ตรง TDG skill จึงไม่ execute helper; commit ใช้ atomic Conventional Commit ตาม AGENTS.md
- [Application tests](../apps/backend/internal/ledger/application/income_create_service_test.go) ตรวจ claim-before-lock order, canonical payload/replay, key/input validation, reference/time invariants หลัง lock, clock sampling หลัง locks และไม่คืน success เมื่อ stage/commit ล้มเหลว
- [PostgreSQL tests](../apps/backend/internal/ledger/adapter/postgres/income_create_repository_integration_test.go) ผ่านบน runtime grants จริง: success/metadata/retention, same-key waiter replay/conflict, owner-rollback takeover, concurrent different keys, blank note เป็น NULL, one-time markers, foreign/wrong-type references และ state ที่ commit ระหว่างรอ Account/Category locks Tests สังเกต lock wait จาก `pg_locks` และตรวจ explicit READ COMMITTED แม้ session default เป็น repeatable read
- Failure tests ตรวจ rollback หลัง insert/markers/finalize และตอน commit โดย deferred trigger เป็น fixture เฉพาะ isolated test schema ไม่มี production trigger หรือ migration ใหม่
- `bash infra/app.sh check --database` ถูก lifecycle guard ปฏิเสธเพราะ Compose project เป็นของ checkout หลัก จึงไม่ได้หยุดหรือย้าย infrastructure จากนั้นรัน `bash infra/app.sh check` พร้อม `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`, `TEST_DATABASE_RUNTIME_ROLE` ที่ชี้ไป Dev เดิม ผ่านครบทั้ง production Bash syntax, Go formatting/vet/unit+PostgreSQL integration/API+migrator builds, generated contract drift, Vitest 181/181, ESLint และ Next.js production/standalone build
- อ่าน PRD/workflow/architecture/database baseline, ตรวจ staged diff และ relative file targets 77 รายการว่ามีอยู่จริง ไม่เปลี่ยน business requirements, workflow diagrams หรือ runtime grants

FT-10B มี create Income application/PostgreSQL capability แล้ว ส่วน HTTP route/composition, generated Income contract และ derived read views อยู่ FT-10C; UI อยู่ FT-10D ไม่ได้รัน local Preview rebuild/smoke/E2E หรือ Linux race และยังรอ GitHub Actions/PR review/เจ้าของตรวจรับก่อน Done

### ผลตรวจ FT-10C — 29 กันยายน 2026

ตรวจบน branch `codex/par-166-ft-10c-income-api` สำหรับ [PAR-166](https://linear.app/parinyadagon/issue/PAR-166) โดยใช้ TDG กับ Go `testing`, Vitest และ PostgreSQL isolated schemas/runtime grants จริง:

- Go coverage baseline ก่อนแก้คือ **61.6%** จาก `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out`; รอบ baseline ไม่กำหนด database environment จึงข้าม PostgreSQL integration tests ไม่มี Frontend coverage provider จึงไม่รายงาน coverage ฝั่งนั้น
- ยืนยัน Red จริงก่อน implementation: Income HTTP registration ยังไม่มี, amount แบบ `+1` ถูกยอมรับผิด, account list แทน derived balance ด้วย Opening Balance, account snapshot ยังไม่มี usage flag และ application/query/HTTP read-view ports ยังไม่มี จากนั้นเพิ่ม implementation จน focused tests ผ่านทีละส่วน; Frontend conflict snapshot มี Red ว่าตัด `hasBeenUsed` ทิ้งก่อนแก้ให้รักษาค่านี้
- TDG helper SHA-256 ไม่ตรง digest ที่ skill กำหนด จึงไม่ execute helper ใช้ Red–Green–Refactor จาก test results และใช้ atomic Conventional Commit ตาม AGENTS.md แทนการ commit failing tests แยกไว้
- `bash infra/app.sh check --database` ผ่านโดยเรียก Git Bash บน Windows: production Bash syntax, Go formatting/vet/unit+PostgreSQL integration/API+migrator builds, generated contract drift, Vitest **181/181**, ESLint และ Next.js production/standalone build Dev migrations เป็น no-op ที่ version 6 ไม่เพิ่ม schema/runtime grants ในงานนี้
- เพิ่ม focused composition integration ต่อจากรอบ check แล้วผ่าน: ใช้ `newAPIHandler` กับ session repository/PostgreSQL จริง ตรวจ create/replay, derived balance/usage flag และ revoked session ที่ใช้ทั้ง mutation/replay/read routes ต่อไม่ได้
- หลัง refactor แยก account write port จาก snapshot query รัน `go vet ./...`, `go test -count=1 ./internal/ledger/... ./cmd/api` พร้อม test database environment และ `go build ./cmd/api ./cmd/migrate` ผ่าน
- HTTP/PostgreSQL tests ตรวจ strict JSON/16 KiB, key/money/instant validation, safe public field errors/logging, ownership, replay/conflict ที่มีรายการเดียว, query scope, archived labels, soft-deleted exclusion, recent limit/order, snapshot สำหรับ update/409, usage guards และ rollback account update เมื่ออ่าน snapshot ล้มเหลว
- Balance query tests ตรวจ Income/Expense/Transfer/Adjustment signs, tracking boundary ณ เที่ยงคืน Asia/Bangkok และตัด future occurrence ออกจาก current balance; ไม่สร้าง mutation APIs ของประเภทอื่นจาก SQL fixtures เหล่านี้
- อ่านเอกสารที่แก้เทียบ PRD/workflow baseline, ตรวจ relative file targets 115 รายการว่ามีอยู่จริง และตรวจ diff โดยรักษา `TDG.md` เดิมของผู้ใช้ไว้นอก commit

FT-10C มี API/read views/generated contracts แล้ว; Income form และการใช้ usage flag ล็อก input ใน UI อยู่ FT-10D, full-stack acceptance ของ FT-10 อยู่ FT-10E รอบนี้ยังไม่ได้รัน Preview rebuild/smoke/Playwright E2E, Linux race, GitHub Actions หรือ PR review และไม่ได้ปิด parent FT-10 จากผล local checks

### ผลตรวจ FT-10D — 29 กันยายน 2026

ตรวจบน branch `codex/par-167-ft-10d-income-form-retry` สำหรับ [PAR-167](https://linear.app/parinyadagon/issue/PAR-167) โดยใช้ TDG กับ Vitest/Testing Library/MSW และ Chromium ผ่าน HTTPS Dev ที่เปิดอยู่:

- Go unit coverage baseline ก่อนแก้โค้ดผ่านที่ **61.7%** จาก `go test -count=1 -coverprofile=coverage.out ./...` และ `go tool cover -func=coverage.out`; PowerShell ต้อง quote arguments ที่มีจุด รอบ baseline ไม่ตั้ง database test environment จึงข้าม PostgreSQL integration fixtures Frontend ยังไม่มี coverage provider ตาม `TDG.md` จึงไม่รายงาน Frontend coverage
- Red → Green จาก test runner: เริ่มจาก missing Money/schema/transport/form/route consumers; negative amount เริ่มจากยอมรับศูนย์, reference/date/note guards เริ่มจากยอมรับข้อมูลผิด, transport เริ่มจากไม่มี `Idempotency-Key`, uncertain outcome เริ่มจากปลดล็อก draft, server validation เริ่มจากไม่ focus, การโหลด references ใหม่เริ่มจากทำชื่อที่เลือกหาย และบัญชีที่เคยใช้เริ่มจากยังแก้ยอดตั้งต้น/วันที่ได้ ก่อนเพิ่ม implementation จนผ่าน เพิ่ม regression สำหรับ historical Asia/Bangkok offset กับ local tracking boundary ด้วย
- TDG helper SHA-256 คือ `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรง digest ของ skill จึงไม่ execute helper ใช้ผล tests ยืนยัน phases และใช้ atomic Conventional Commit ตาม `AGENTS.md` รักษา `TDG.md` เดิมไว้นอก commit
- `bash infra/app.sh check` ผ่านจาก Git Bash บน Windows: production Bash syntax, Go formatting/vet/unit tests/API+migrator builds, generated contract drift, Vitest **204/204**, ESLint และ Next.js production/standalone build ไม่มีการแก้ generated DTOs, dependencies, schema หรือ business rules
- `corepack pnpm exec tsc --noEmit` และ focused ESLint ของ Transaction consumers/routes/E2E ผ่าน Component/HTTP tests ตรวจ payload/key เดิมหลัง lost response, no automatic retry, pending/double submit, Unicode/amount/date validation, safe fieldErrors/focus, `409`, protocol/`5xx` และ CSRF failure ขณะยืนยันผล, frozen references, empty options และ read-only retry หลังยืนยัน commit
- ตรวจ [Income fixture](../apps/frontend/test/e2e/income-fixture.ts) ผ่าน temporary Playwright harness ที่ Login ด้วยผู้ใช้ fixture จากรอบก่อนบน `E2E_BASE_URL=https://dev.finance-tracker.localhost` และ `--workers=1` ผ่าน **1 scenario** ในรอบสุดท้าย 9.6 วินาที ใช้ Next.js/Go API/PostgreSQL จริงใน Dev ที่เปิดอยู่ Harness ชั่วคราวถูกนำออกหลังตรวจ; committed fixture เรียกท้าย Auth scenario ใน [sign-up.spec.ts](../apps/frontend/test/e2e/sign-up.spec.ts) โดยใช้ session เดิมและเพิ่มเพียงบัญชีสำหรับ Income เพื่อรักษาจำนวน Sign Up attempts ของ rate-limit tests ไม่หยุด Dev เดิมหรือ reset configuration/counters
- E2E ตรวจ keyboard/focus, จำนวนเงินผิดที่ไม่ส่ง mutation, viewports `390×844`, `768×1024`, `1024×768`, `1440×900`, bounds/horizontal overflow, lost response หลัง real API commit, retry ได้ ID/key/payload เดิม, recent view มีรายการเดียวของบัญชี fixture, derived balance/usage flag, บัญชีเดิมไม่เปลี่ยน, reload, Dashboard และการล็อก input ที่หน้าบัญชี ตรวจ screenshots ทั้งสี่ขนาดแล้ว; artifacts อยู่ใน `apps/frontend/test-results/` ซึ่ง Git ignore
- รอบแรกใช้ standalone Income scenario ซึ่งเพิ่มการสมัคร จึง refactor เป็น session-reusing fixture ก่อน commit เพื่อไม่รบกวน Auth rate-limit assertions รอบตรวจ fixture ใหม่ครั้งแรกพบ selector คาด account heading แต่ CardTitle ยังเป็นข้อความธรรมดา จึงเพิ่ม `<h3>` semantics และตรวจซ้ำผ่าน
- หลังปรับ E2E fixture/heading รัน Frontend tests **204/204**, lint และ production build ซ้ำผ่าน Playwright test discovery ยังคง **10 tests ใน 2 files** โดยไม่มี harness ชั่วคราวในชุดที่ commit; ตรวจเนื้อหาเทียบ PRD, relative file targets และ staged diff ก่อนส่งมอบ

FT-10D มี Income UI/network retry และ recent list ขั้นต่ำแล้ว Intent เก็บเฉพาะ memory ของฟอร์มและไม่อยู่ต่อหลัง navigation/reload ผลนี้เป็น HTTPS Dev/Chromium ไม่ใช่ Preview หรือ Safari จริง ยังไม่ได้รัน Preview rebuild/smoke, full E2E suite, `check --database`, Linux race/GitHub Actions, PR review หรือเจ้าของตรวจรับในรอบนี้ งานตรวจรับรวมและการปิด parent FT-10 อยู่ FT-10E

### ผลตรวจการแก้ Income navigation retry — 29 กันยายน 2026

แก้ต่อบน branch `codex/par-167-ft-10d-income-form-retry` โดยเพิ่ม commits หลัง `4a03c8e` รักษาประวัติเดิมและ `TDG.md` ของผู้ใช้ ข้อจำกัดเรื่อง intent หายระหว่าง navigation ในผล FT-10D รอบก่อนถูกแก้ด้วย IncomeIntentProvider ใต้ authenticated App layout แล้ว; refresh/ปิดแท็บยังทิ้ง memory และใช้ Browser warning แทนการ persist ข้อมูล

- TDG baseline: Go unit coverage **61.7%**; ไม่มี Frontend coverage provider และไม่ตั้ง PostgreSQL integration fixtures Helper SHA-256 ยังไม่ตรง digest ของ skill จึงไม่ execute
- ทำทีละ case และ commit `red:`/`green:`/`refactor:` พร้อม `PAR-167` ตามคำสั่งผู้ใช้ Red จริงคือ missing Provider import, unload ไม่เตือน, transport ไม่ notify reset ก่อน navigate และ reset ยังไม่ปิด guard สำหรับ cases ที่ implementation รอบก่อนรองรับแล้ว ตรวจเป็น Green regression โดยไม่สร้าง Red เทียม
- Component tests ตรวจ raw draft/labels หลัง navigation แม้ active references เปลี่ยน, replay payload/key เดิม, pending request จบขณะ form unmount, success แสดงครั้งเดียว, off-page validation/focus/new intent และ unload guard; transport/Auth tests ตรวจ session-reset ordering, CSRF ไม่ล้าง intent และ late response ไม่คืน state เก่า
- `corepack pnpm test` ผ่าน **213/213 tests ใน 43 files**, `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit` และ `corepack pnpm build` ผ่าน; production build มี Transaction routes และ standalone output ไม่มี dependency/Backend/schema/generated contract change
- หลังมีข้อกำหนด Container/Presentational เพิ่มใน `AGENTS.md` แยก IncomeFormView จาก IncomePageContent เฉพาะส่วนที่แก้ โดยไม่ย้าย intent lifetime; focused regression ผ่าน **16/16 tests** และทั้งชุด **213/213**, lint, TypeScript และ production build ผ่านอีกครั้ง รักษาการแก้ `AGENTS.md` ของผู้ใช้ไว้นอก commits
- พยายาม full E2E บน HTTPS Dev: **6 ผ่าน, 3 ไม่ผ่าน, 1 ข้าม** Auth scenario timeout ก่อนถึง Income เพราะชื่อผู้ใช้/อีเมลที่ fill ก่อน hydration ถูกล้างและ client validation ปฏิเสธ; theme-cookie HTML และ CSP/header checks ของ Preview ไม่ผ่านบน Dev (`cache-control` เป็น `no-cache, must-revalidate`) จึงไม่กล่าวอ้างว่า full suite ผ่าน
- ตรวจ [Income fixture](../apps/frontend/test/e2e/income-fixture.ts) ผ่าน temporary harness ที่ Login ด้วยผู้ใช้ fixture เดิมบน `E2E_BASE_URL=https://dev.finance-tracker.localhost` และ `--workers=1`: **1 scenario ผ่านใน 24.2 วินาที และรอบหลัง refactor ผ่านใน 23.1 วินาที** ใช้ Chromium/Next.js/Go API/PostgreSQL จริง ยืนยัน client navigation, raw draft เดิม, dismiss `beforeunload`, key/body/transaction ID เดิมและรายการเดียว, derived balance/usage flag, บัญชีอื่นไม่เปลี่ยน, Dashboard และ locked account fields
- Harness รอบหลัง refactor ครั้งแรกเริ่ม Income ก่อน Login document navigation จบ จึงถูก abort ก่อนทดสอบ Income; ปรับเฉพาะ harness ให้รอ Dashboard พร้อมและรันใหม่จนผ่าน ไม่แก้ Auth implementation
- Harness ถูกนำออกหลังตรวจ Playwright discovery ยังคง **10 tests ใน 2 files** ไม่เพิ่ม Sign Up attempts ไม่ reset configuration/counters หรือหยุด Dev เดิม ตรวจ screenshots ทั้งสี่ viewport และเก็บ artifacts ใน `apps/frontend/test-results/` ซึ่ง Git ignore พร้อมตรวจ relative links และ diff ก่อน commit

ยังไม่ได้รัน Preview rebuild/smoke/full E2E, Safari/อุปกรณ์จริง, database integration, Linux CI/race หรือเจ้าของตรวจรับในรอบแก้ไขนี้ ข้อจำกัดของ Browser warning โดยเฉพาะบนมือถืออยู่ใน [Frontend README](../apps/frontend/README.md#income-form-และ-network-retry-ft-10d); acceptance ของ parent FT-10 ยังอยู่ FT-10E

### ผลตรวจ FT-10E — 29 กันยายน 2026

ตรวจบน branch `codex/ft-10e-income-validation` ต่อจาก `main` ที่ `2bbd6ab` โดยรักษา `TDG.md` ของผู้ใช้ไว้ ไม่มี production code, dependency, API, migration หรือ generated contract change ตาราง requirement/หลักฐานและ manual acceptance อยู่ใน [FT-10 validation](../docs/product/ft-10-validation.md)

| การตรวจ | ผลจริง |
|---|---|
| Focused Income tests, TypeScript และ Playwright discovery | Vitest 16/16 ผ่าน; `corepack pnpm exec tsc --noEmit` ผ่าน; discovery มี 10 tests ใน 2 files |
| `bash infra/app.sh check --database` | ผ่าน Go formatting/vet/unit/PostgreSQL integration/API+migrator builds, contract drift, Vitest 213/213 ใน 43 files, ESLint และ Next.js production/standalone build |
| `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` | Build/start และ verified certificate chain/hostname, Web/assets, API readiness/routing ผ่าน |
| Enabled Sign Up full E2E บน HTTPS Preview | `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1` ผ่าน 9 scenarios ใน 1.2 นาที; ข้าม disabled scenario 1 รายการตาม mode |
| Disabled Sign Up full E2E บน HTTPS Preview | เริ่ม Preview ด้วย `AUTH_SIGNUP_ENABLED=false`; `SIGNUP_E2E_MODE=disabled corepack pnpm test:e2e --workers=1 --output=test-results/ft-10e-disabled` ผ่าน 6 scenarios ข้าม enabled 4 รายการตาม mode; คืน toggle เป็น true หลังตรวจ ไม่ลบ volumes หรือ reset counters |
| Income scenario ผ่านชุดหลัก | Real commit/lost response → navigation → dismiss refresh → replay key/body/ID เดิม; payload ต่าง 409; มีรายการเดียว; −100.00 + 1,250.75 = 1,150.75 บาท; Dashboard/บัญชีอื่นถูกต้อง; usage guards และแก้ชื่อ/ประเภท/version/reload ผ่าน |
| Responsive/keyboard/screenshots | ตรวจ labels/focus/field bounds และ horizontal overflow พร้อมดู screenshots จริงทั้ง 390×844, 768×1024, 1024×768, 1440×900; หลักฐานอยู่ใน `apps/frontend/test-results/` |
| CI ของ test revision ใหม่ | [Full-stack CI ของ d890b11](https://github.com/parinyadagon/finance-tracker/actions/runs/36588296276) ผ่าน Windows/Linux checks และ PostgreSQL/Playwright/Docker HTTPS integration รวม `go test -race`; commit บันทึกผลถัดไปเป็นเอกสารเท่านั้น ไม่เปลี่ยน source/tests ที่ตรวจ |

Auth helper ใช้ empty-form client validation เป็น readiness signal และยืนยันว่าไม่มี Auth POST ระหว่างรอ ไม่เพิ่ม Sign Up/Login attempts ไม่มี temporary harness และไม่ใช้ `SIGNUP_E2E_MODE=skip` ในรอบ enabled acceptance Lifecycle/database checks จบก่อนรัน browser tests และไม่เปลี่ยน services ระหว่าง E2E

FT-10E พร้อมให้เจ้าของตรวจรับ ยังไม่ได้ตรวจ Safari/อุปกรณ์จริงหรือเจ้าของตรวจรับ จึงยังไม่ปิด parent FT-10 ไม่มีการ deploy production หรือ merge PR ในงานนี้


### FT-11A Expense Backend/API และ generated contracts — 30 กันยายน 2026

ตรวจใน branch `codex/par-169-expense-backend-api` สำหรับ [PAR-169](https://linear.app/parinyadagon/issue/PAR-169) ขอบเขตและหลักฐานรายพฤติกรรมอยู่ใน [FT-11A validation](../docs/product/ft-11a-validation.md)

- TDG Go unit coverage baseline ก่อนแก้ source ผ่านที่ **61.7%** โดยไม่เปิด PostgreSQL fixtures; helper digest ไม่ตรงกับ skill จึงไม่ execute ใช้ผล focused specifications ที่ fail ก่อน implementation และผ่านหลัง implementation/refactor ยืนยัน Red → Green
- Domain/application/HTTP/PostgreSQL/composition tests ของ Expense ผ่าน รวม 1,150.75 − 250.25 = 900.50 บาท/replay, ownership, active expense categories, negative balance, all-instant signed `int64` range, concurrent claim/account locks, rollback/commit failure, revoked sessions และ safe matched-route logging
- Income regression ผ่านหลังแชร์ creation/validation/SQL helpers; canonical Income hash คงเดิม และ key เดียวกันใช้ Income/Expense คนละ scope พร้อมกันได้โดยรอ Account lock เดียวกัน
- `bash infra/app.sh generate-contracts` ผ่าน เพิ่ม `CreateExpenseRequest`, `ExpenseResponse`, `ExpenseCategoryResponse` จาก Go DTOs; generated Income/account/recent-view types เดิมคงเดิม
- `bash infra/app.sh check --database` ผ่านจาก Git Bash บน Windows: production Bash syntax, Go formatting/vet/unit+PostgreSQL integration/API+migrator builds, Platform/Auth/Ledger contract drift, Vitest **213/213 ใน 43 files**, ESLint และ Next.js production TypeScript/standalone build
- Dev migrations เป็น no-op ที่ version 6 ไม่เพิ่ม schema, dependency, mutable balance หรือ runtime grants ใน feature นี้
- ตรวจเอกสาร, relative links และ diff แบบ manual; ไม่รวม `AGENTS.md`/`TDG.md` ที่ผู้ใช้แก้ไว้ก่อนเริ่มงานใน commit ของ FT-11A

ยังไม่ได้รัน Linux/race/GitHub Actions, HTTPS Preview/browser E2E, Safari/อุปกรณ์จริง หรือ production deployment ในรอบนี้ ผลนี้ยืนยัน Expense Backend/API และ generated contracts; UI/Mobile และการตรวจรับรวมอยู่ FT-11B/FT-11C ไม่ปิด parent FT-11 จาก checks รอบนี้

### FT-11B Expense UI/Mobile — 30 กันยายน 2026

ตรวจใน branch `codex/par-170-ft-11b-expense-ui` สำหรับ [PAR-170](https://linear.app/parinyadagon/issue/PAR-170) รายละเอียด implementation, TDG และหลักฐานรายพฤติกรรมอยู่ใน [FT-11B validation](../docs/product/ft-11b-validation.md)

- `bash infra/app.sh check --database` ผ่านจาก Git Bash บน Windows: Go formatting/vet/unit/PostgreSQL integration/API+migrator builds, generated contract drift, Vitest **230/230 ใน 50 files**, ESLint และ Next.js production TypeScript/standalone build
- `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` ผ่าน ตรวจ HTTPS/TLS, Web assets, health/readiness และ routing โดยไม่เพิ่ม migrations
- Enabled browser suite ยังไม่ผ่านครบ: 8 ผ่าน, 1 ไม่ผ่าน, 1 ข้ามตาม mode รอบแรกพบ Income warning assertion เดิมและแก้แล้ว; รอบซ้ำ Sign Up ตอบ HTTP 429 จาก rate-limit bucket เดิม ไม่ reset counters หรือแก้ Auth policy เพื่อให้ผ่าน
- Focused Chromium scenario ผ่าน **1/1** โดย login บัญชี fixture ที่สร้างก่อนหน้า แล้วเรียก Income/Expense fixtures กับ Preview API/PostgreSQL จริงผ่าน temporary harness ซึ่งลบหลังตรวจ รวม response-loss retry/navigation/replay รายการเดียว, 900.50 บาท, −99.50 บาทพร้อม Warning และ preferences หลัง reload
- ตรวจ screenshots แบบ manual ที่ 390×844, 768×1024, 1024×768 และ 1440×900 controls ไม่ล้นความกว้างหน้าจอ; artifacts อยู่ใน Frontend `test-results/ft-11b-focused/` ซึ่งเป็น local ignored output
- TypeScript browser fixtures และ Vitest **230/230**/lint หลัง refactor ผ่าน ตรวจ Markdown/relative links/diff แบบ manual และรักษา `TDG.md` เดิมของผู้ใช้ไว้นอก commits

ยังต้องรัน enabled suite อีกครั้งหลัง rate-limit window ผ่าน Linux/race/GitHub Actions, Safari/อุปกรณ์จริงและการตรวจรับของเจ้าของยังไม่ได้ทำ ไม่ปิด FT-11/FT-11C หรือ deploy production จากผลรอบนี้

### ผลตรวจ FT-11C — 30 กันยายน 2026

ตรวจใน branch `codex/par-171-ft-11c-expense-validation` จาก `main` ที่ `8390acf` สำหรับ [PAR-171](https://linear.app/parinyadagon/issue/PAR-171) เพิ่ม acceptance tests และ [บันทึก validation รวม Expense](../docs/product/ft-11-validation.md) ไม่มี production code, dependency, migration หรือ generated contract เปลี่ยน

- TypeScript/focused ESLint ผ่าน และ Playwright discovery ยังคง 10 tests ใน 2 files ใช้ session จาก Auth scenario เดิม ไม่เพิ่ม Sign Up/Login attempts; browser context แยกสำหรับผู้ใช้อีกคนใช้ session ที่มีอยู่แล้วและเก็บเฉพาะ memory
- `bash infra/app.sh check --database` ผ่านบน Windows/Git Bash รวม production Bash syntax, Go formatting/vet/unit/PostgreSQL integration/API+migrator builds, contract drift, Vitest **230/230 ใน 50 files**, ESLint และ Next.js production TypeScript/standalone build Dev migration เป็น no-op
- Preview rebuild/start และ `bash infra/app.sh smoke --mode preview` ผ่าน verified TLS, Web/assets, liveness/readiness และ routing
- Enabled HTTPS Preview E2E ผ่าน **9 scenarios / ข้าม disabled 1 รายการ** ใน 1.3 นาที รวมยอด 900.50 บาทหลัง reload, −99.50 บาทพร้อม Warning และสอง Transaction IDs หลัง reload, real commit/lost-response/navigation/replay, invalid amount/date/409 ที่ไม่เขียนข้อมูล และ foreign account/category ทั้งสองทิศทางที่ไม่เปลี่ยนข้อมูลของทั้งสองผู้ใช้
- Disabled HTTPS Preview E2E ผ่าน **6 scenarios / ข้าม enabled 4 รายการ** ใน 4.6 วินาที ใช้ `AUTH_SIGNUP_ENABLED=false` เฉพาะ Preview API แล้วคืน default true หลัง suite จบ
- รอบ enabled ใช้ random `PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET` ผ่าน environment เพื่อแยก test keys โดยไม่เปลี่ยน attempts/window หรือลบ counters; ไม่แก้ `infra/.env.local` หลังตรวจคืน key จากไฟล์เดิมและ smoke ผ่านอีกครั้ง ไม่เปลี่ยน lifecycle/services ระหว่าง browser tests
- เปิดดู Expense screenshots ทั้ง 390×844, 768×1024, 1024×768, 1440×900 แบบ manual ไม่พบ horizontal overflow Artifacts อยู่ใน Frontend `test-results/ft-11c-enabled/` และ `test-results/ft-11c-disabled/` ซึ่ง Git ignore ตรวจ Markdown/relative links/diff และรักษา `TDG.md` เดิมไว้นอกงาน

Linux/race/GitHub Actions ของ branch นี้, Safari/iPad/อุปกรณ์จริงและเจ้าของตรวจรับยังไม่ได้ทำ ณ รอบ local วันที่ 30 กันยายน ไม่ปิด FT-11C/parent FT-11 จากผลอัตโนมัติ และไม่มี production deployment ในรอบนี้ เจ้าของตรวจรับผลรวมและอนุมัติสร้าง PR พร้อม squash merge วันที่ 1 ตุลาคม 2026 ตาม [FT-11C validation](../docs/product/ft-11-validation.md#การตรวจรับของเจ้าของ--1-ตุลาคม-2026); ผล CI/merge ของรอบส่งมอบบันทึกใน PAR-171 แยกจากผล local ข้างต้น

### ผลตรวจ FT-13A — 5 ตุลาคม 2026

พัฒนา [PAR-192](https://linear.app/parinyadagon/issue/PAR-192) บน `codex/par-192-ft-13a-edit-transactions` ด้วย TDG เพิ่ม detail/edit Income/Expense Backend/API, ordered locks/version conflict, atomic failure handling และ generated contracts รายละเอียด Red → Green และหลักฐานราย scenario อยู่ใน [FT-13A validation](../docs/product/ft-13a-validation.md)

- Backend formatting/vet/unit/PostgreSQL integration/API+migrator builds และ generated contract drift ผ่านใน `bash infra/app.sh check --database` บน Windows/Git Bash; focused create/edit account-lock regression ผ่านเพิ่มเติมบน PostgreSQL จริง ไม่มี schema migration ใหม่ แต่ migrator ต้อง apply runtime column-level UPDATE grants ตาม [Backend README](../apps/backend/README.md#edit-incomeexpense-backendapi-ft-13a)
- คำสั่งรวมยังไม่ผ่านครบ: รอบแรก boundary setup hook timeout; รอบสอง Frontend 396/396 ผ่านแต่ lint พบ import ของ contract test ใหม่ ซึ่งแก้แล้ว; รอบสาม Frontend 395/396 ผ่านและ Expense navigation test เดิม timeout ทั้งสอง test files เดิมผ่านเมื่อรันแยกโดยไม่เปลี่ยน timeout
- หลังแก้ import รัน Frontend lint, TypeScript และ production build แยกผ่าน พร้อม standalone output; `corepack pnpm test --maxWorkers=1` ผ่าน 396/396 tests ใน 67 files โดยไม่เปลี่ยน config/timeout ผลนี้ไม่ใช่ default `check --database` ผ่านครบ

ยังไม่ได้ตรวจ HTTPS Preview/browser E2E ของหน้าแก้ไข, Linux/race/GitHub Actions หรือเจ้าของตรวจรับ UI และการตรวจรับรวมอยู่ FT-13B/FT-13C ไม่ปิด parent FT-13 หรือ deploy production จากผลรอบนี้

### ผลตรวจ FT-13B — 5 ตุลาคม 2026

พัฒนา [PAR-193](https://linear.app/parinyadagon/issue/PAR-193) บน `codex/par-193-ft-13b-edit-transactions` ต่อจาก A เพิ่ม dedicated edit route, list entry, Container/View, versioned save, conflict/draft confirmation และ read-before-retry รายละเอียด TDG, cases และข้อจำกัดอยู่ใน [FT-13B validation](../docs/product/ft-13b-validation.md)

- Frontend suite แบบ worker เดียวผ่าน **441/441 tests ใน 72 files**; หลังเพิ่ม regressions อีกสาม cases focused schema/component/adapters/invalidation ผ่าน **39/39** แยกต่างหาก Lint ไม่มี errors/warnings, TypeScript และ local production/standalone build ผ่าน
- `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` ผ่าน Docker build/start/migration/grants/readiness และ verified HTTPS/asset/routing กับ Go API/PostgreSQL จริง
- Scoped Auth scenario ผ่าน; edit browser รอบแรกหยุดเพราะ fixture คาด query order ก่อน sort ส่วน retry แรกหยุดเพราะ Node resolver ไม่รู้จัก `.localhost` แก้ test query และใช้ request-target helper เดิมแล้ว scoped edit ผ่าน **1 scenario ใน 12.1 วินาที** รอบสุดท้าย ใช้ session เดิมผ่าน temporary harness ซึ่งนำออกหลังตรวจ ไม่มี Sign Up/Login เพิ่มสำหรับ retry
- Chromium Light/Dark ที่320×568,390×844,768×1024,1440×900 ผ่าน overflow, amount touch target/focus, Calendar bounds/Escape/focus return และ save/bottom-dock clearance พร้อม success/list/version, conflict draft/confirmation และ response หายหลัง commit ซึ่งอ่าน latest แล้วกลับ list โดย PATCH เพียงครั้งเดียว Artifacts อยู่ใน Frontend `test-results/ft13b-final/` ซึ่ง Git ignore

ยังไม่ได้รัน default `check --database` ของ B, full browser suites, Linux/CI/race, Safari/อุปกรณ์จริง หรือ owner acceptance ของ FT-13C/parent รอบนี้ไม่มี production deployment


### ผลตรวจ BE-R02 Auth password adapter/session policy — 6 ตุลาคม 2026

พัฒนา [PAR-197](https://linear.app/parinyadagon/issue/PAR-197) บน `codex/par-197-auth-session-refactor` จาก R01 ที่ `ed98ea0` แยก password adapter/ports/token helpers/shared errors รวม session policy และส่ง persisted expiry จาก PostgreSQL ถึง cookie โดยรักษา API fields, transaction sequence และ calendar-day intervals รายละเอียดโครงสร้างอยู่ใน [Backend README](../apps/backend/README.md#http-endpoints-และ-configuration)

- `go test -count=1 -v ./internal/auth/... ./cmd/api` พร้อม Dev database test environment ผ่าน รวม Signup/Login cookie expiry ที่ fixture จำลอง database clock ต่างจาก process, failure ที่ session/event/finalization/commit พร้อม rollback/no success cookie/retry, exact expiry/touch boundaries และ concurrent lookup/password change รอบแรก fixture compile ไม่ผ่านเพราะส่ง repository แทน rate-limit guard; แก้ wiring ของ fixture แล้วรอบซ้ำผ่าน
- `bash infra/app.sh check --database` จาก Git Bash บน Windows ผ่าน exit 0: production Bash syntax, Go formatting/vet/unit/PostgreSQL/API+migrator builds, Platform/Auth/Ledger contract drift, Vitest **455/455 tests ใน 73 files**, ESLint และ Next.js production TypeScript/standalone build; Dev migrations เป็น no-op
- หลังตรวจ diff และนำ field ที่เผลอเพิ่มใน Login command ออก ตรวจ Backend รอบสุดท้ายด้วย `gofmt -l cmd internal migrations`, `go vet ./...`, `go test -count=1 -json ./...` พร้อม database environment และ API/migrator builds ผ่าน **293 top-level tests / 793 test-and-subtest passes**, ไม่มี test fail/skip; มี 4 packages ที่รายงาน `[no test files]`
- ตรวจ moved function bodies เทียบ R01, PRD AUTH-07/AUTH-14, Markdown, relative links และ staged diff แบบ manual; generated contracts ไม่มี diff ไม่เพิ่ม schema/dependencies และรักษา `TDG.md` เดิมไว้นอก commit
- Local ignored evidence อยู่ที่ `infra/.state/par-197-auth-tests.log`, `infra/.state/par-197-check-final.log` และ `infra/.state/par-197-go-tests-final.jsonl`

ยังไม่ได้รัน Linux/race/GitHub Actions, HTTPS Preview/browser E2E หรือเจ้าของตรวจรับ UI ในรอบนี้ การตรวจรวมผ่าน UI และ owner acceptance อยู่ BE-R05/parent PAR-195; ไม่มี push, PR หรือ production deployment ในงานนี้

## ผลตรวจ Ledger application ports ให้สม่ำเสมอ — 7 ตุลาคม 2026

Follow-up จาก R01/R05 บน `codex/ledger-application-ports-consistency` ต่อจาก `98ebca3`: ย้าย Ledger application interfaces ทั้ง 14 ตัวไปไฟล์ `*_ports.go` ตาม capability รวม private shared transaction-creation interface และย้าย `withLockedOwner` ไป `account_lock.go` (ปัจจุบัน `owner_lock_workflow.go`) คง package, types/signatures, constructors/wiring, use-case bodies, SQL, locks และ transaction/replay behavior เดิม รายการไฟล์อยู่ใน [Backend README](../apps/backend/README.md#ledger-onboarding-และ-accounts-application)

- ตรวจด้วย Go AST/formatter เทียบกับ `98ebca3`: non-import declarations ของ Ledger application ทั้ง **103 declarations ตรงกัน** (SHA-256 `3cea82b482f5caace13bb90411b9231a4a70125f6eb10ae5991e2d2a43db9b21`) เป็นการย้าย declarations ไม่เปลี่ยน business logic
- ก่อนตรวจ Dev/Preview containers อยู่ในสถานะ stopped ใช้ `bash infra/app.sh db-start --mode dev` เพื่อ provision/migrate Dev database ตาม lifecycle; migrations เป็น no-op และใช้ `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`, `TEST_DATABASE_RUNTIME_ROLE=finance_dev` จาก local configuration โดยไม่แนบ credentials PostgreSQL suites ใช้ isolated schemas/runtime grants เดิม
- จาก Backend ผ่าน Go formatting, `go vet ./...`, `go test -count=1 -json ./...` **302 top-level tests / 927 test-and-subtest passes, 0 fail/skip** และ `go build -trimpath -o bin/api.exe ./cmd/api`, `go build -trimpath -o bin/migrate.exe ./cmd/migrate` มี 4 packages ไม่มี test files แยกจาก test skips
- `bash infra/app.sh generate-contracts` ผ่าน และ `git diff --exit-code -- apps/frontend/lib/api/generated` ไม่มี drift ของ Auth/Ledger/Platform; `tygo.yaml` ใช้ HTTP packages เท่านั้น จึงไม่ต้องเพิ่ม application file excludes ครั้งแรกเรียกชื่อ command ว่า `contracts` ซึ่ง CLI ไม่รองรับและไม่ได้ generate output; ใช้ command ที่ถูกต้องตรวจซ้ำผ่าน
- ตรวจ diff และ relative-link targets ของ references ที่เพิ่มแล้ว คง `TDG.md` เดิมนอก commit หลักฐาน ignored อยู่ใน `infra/.state/ledger-ports-db-start.log`, `ledger-ports-vet.log`, `ledger-ports-tests.jsonl`, `ledger-ports-declarations.log` และ `ledger-ports-generate-contracts.log`

รอบนี้ไม่ได้รัน Frontend tests/build, full `check --database`, Preview/browser, Linux/race/GitHub Actions หรือ owner acceptance ซ้ำ เนื่องจากเปลี่ยนเฉพาะตำแหน่ง declarations ใน Go application package และเอกสาร ผล UI ของ R05 เป็นหลักฐานรอบเดิมตาม [Backend refactor validation](../docs/product/backend-refactor-validation.md) ไม่อ้างว่าเป็น browser run ของ follow-up นี้ หลังตรวจคืน Dev database เป็น stopped ตามสถานะก่อนเริ่ม Parent ยังคงรอเจ้าของตรวจรับผลรวม ไม่มี push/PR/production deployment

## ผลตรวจ Auth application ports ให้สม่ำเสมอ — 7 ตุลาคม 2026

Follow-up จาก R02 บน `codex/auth-application-ports-consistency` ต่อจาก Ledger ports ที่ `769a739`: จัด Auth application interfaces ทั้ง 10 ตัวใน 8 ไฟล์ `*_ports.go` ตาม capability คง package, interfaces/method signatures, types, comments, service bodies, policies, constructors และ wiring เดิม ไม่รวม Signup/Login rate-limit interfaces เข้าด้วยกัน รายการไฟล์อยู่ใน [Backend README](../apps/backend/README.md#http-endpoints-และ-configuration)

- Go AST/formatter comparison เทียบกับ `769a739`: non-import declarations ของ Auth application ทั้ง **97 declarations ตรงกัน** (SHA-256 `dccbefdff677d48bcd25c9e27b45208b307dc26a30b516418442647ba41607d0`) และ interfaces ทั้ง 10 ตัวอยู่ใน `*_ports.go`
- ก่อนเริ่ม Dev/Preview containers อยู่ในสถานะ stopped ใช้ `bash infra/app.sh db-start --mode dev` เพื่อ provision/migrate Dev database ตาม lifecycle; migrations เป็น no-op ใช้ `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL`, `TEST_DATABASE_RUNTIME_ROLE=finance_dev` จาก local configuration โดยไม่แนบ credentials Tests ใช้ isolated schemas/runtime grants เดิม
- จาก Backend ผ่าน Go formatting, `go vet ./...`, `go test -count=1 -json ./...` **302 top-level tests / 927 test-and-subtest passes, 0 fail/skip** รวม Auth/Platform/Ledger PostgreSQL regression มี 4 packages ไม่มี test files แยกจาก test skips; `go build -trimpath -o bin/api.exe ./cmd/api` และ `go build -trimpath -o bin/migrate.exe ./cmd/migrate` ผ่าน
- Existing tests ครอบคลุม Argon2 hash/verify/concurrency/cancellation, Unicode/whitespace credentials, rate limits, Signup/Login atomicity/rotation/commit failures, Logout/Change Password/revocation/ownership, session absolute/idle/touch boundaries, persisted cookie expiry, Auth JSON decoding และ Ledger regression ไม่มีการเพิ่ม tests ที่ทดสอบเพียงตำแหน่ง declarations
- `bash infra/app.sh generate-contracts` ผ่าน; `git diff --exit-code -- apps/frontend/lib/api/generated` ไม่มี drift ไม่ต้องแก้ `tygo.yaml` เพราะ application files ไม่อยู่ใน generator input ตรวจ diff และ relative-link targets ของเอกสารที่แก้แล้ว คง `TDG.md` เดิมนอก commit

หลักฐาน ignored อยู่ใน `infra/.state/auth-ports-db-start.log`, `auth-ports-declarations.log`, `auth-ports-vet.log`, `auth-ports-tests.jsonl`, `auth-ports-generate-contracts.log` และ `auth-ports-db-stop.log` หลังตรวจคืน Dev database เป็น stopped ตามสถานะก่อนเริ่ม ไม่รัน Frontend tests/build, full `check --database`, Preview/browser, Linux/race/GitHub Actions หรือ owner acceptance ซ้ำใน declaration move นี้ ผล UI ของ R05 เป็นหลักฐานรอบเดิมตาม [Backend refactor validation](../docs/product/backend-refactor-validation.md) Parent ยังคงรอเจ้าของตรวจรับผลรวม ไม่มี push/PR/production deployment

### ผลตรวจ BE-R03 Auth JSON decoding — 6 ตุลาคม 2026

พัฒนา [PAR-198](https://linear.app/parinyadagon/issue/PAR-198) บน `codex/par-198-auth-json-decoding` จาก R02 ที่ `cc591b3` รวม decoding ของ Sign Up/Login/Change Password ใน [Auth HTTP helper](../apps/backend/internal/auth/adapter/http/json_decoder.go) อ่าน body ผ่าน limit 16 KiB ให้ครบก่อน parse และรับเฉพาะ JSON object เดียว โดยคง middleware/endpoint guards, DTOs และ business validation เดิม

- รัน matrix tests ก่อนแก้ implementation แล้วพบ Red 11 subcases: Sign Up/Login ยอมรับ top-level `null` และทั้งสาม endpoints ตอบ `400` แทน `413` เมื่อ body เกิน limit ในกรณี trailing whitespace, trailing JSON และ non-object หลังใช้ helper ร่วม `go test -count=1 -v ./internal/auth/adapter/http` ผ่าน **32 top-level tests / 163 test-and-subtest passes**, ไม่มี fail/skip
- [HTTP matrix](../apps/backend/internal/auth/adapter/http/json_decoder_test.go) ตรวจค่าที่ส่งเข้า use case, Unicode/whitespace และ byte boundaries ต่ำกว่า/เท่ากับ/เกิน 16 KiB, invalid/unknown/malformed/trailing JSON, no use case/no cookies, error envelope/request ID/redaction และ business error mapping; guards กับ Origin/CSRF/Fetch Metadata ยังตอบก่อนอ่าน invalid/oversized body Success/cookie expiry และ Login failure/rate-limit regressions เดิมผ่านด้วย
- `bash infra/app.sh check --database` รอบแรกจาก Git Bash บน Windows ไม่ผ่านเพราะ `beforeAll` ของ Frontend feature-boundary suite timeout: **427 tests ผ่าน / 28 ข้าม** ใน 73 files จึงยังไม่รัน lint/build ในรอบนั้น Backend formatting/vet/unit/PostgreSQL regression/API+migrator builds และ Platform/Auth/Ledger contract drift ผ่านแล้ว Dev migrations เป็น no-op
- รัน `corepack pnpm test test/feature-boundaries.test.ts` จาก Frontend แยกผ่าน **28/28 tests** โดยไม่แก้ code/config/timeout; รัน `bash infra/app.sh check --database` รอบซ้ำผ่านครบ **exit 0** รวม production Bash syntax, Go formatting/vet/unit/PostgreSQL/API+migrator builds, contract drift, Vitest **455/455 tests ใน 73 files**, ESLint และ Next.js production TypeScript/standalone build
- ตรวจ diff เทียบ `cc591b3`, Markdown และ relative-link targets แบบ manual; `tygo.yaml` exclude helper/tests และ generated contracts ไม่มี diff รักษา `TDG.md` เดิมไว้นอก commit
- Local ignored evidence อยู่ที่ `infra/.state/par-198-http-tests.log`, `infra/.state/par-198-check-first.log`, `infra/.state/par-198-boundary-tests.log` และ `infra/.state/par-198-check-final.log`

ยังไม่ได้รัน Linux/race/GitHub Actions, HTTPS Preview/browser E2E หรือเจ้าของตรวจรับ UI ในรอบนี้ การตรวจรวมผ่าน UI และ owner acceptance อยู่ BE-R05/parent PAR-195; ไม่มี push, PR หรือ production deployment ในงานนี้

### ผลตรวจ BE-R04 Transaction route logging — 6 ตุลาคม 2026

พัฒนา [PAR-199](https://linear.app/parinyadagon/issue/PAR-199) บน `codex/par-199-transaction-route-logging` จาก R03 ที่ `51ee2e2` เพิ่ม `/api/transactions/:id` ใน Platform HTTP logging allowlist เพื่อให้ GET detail/PATCH edit บันทึก route template ทั้ง success และ errors โดยคง log fields, fallback และ public response contracts เดิม

- ก่อนแก้ allowlist รัน `go test -count=1 -v -run 'TestTransactionRouteLogging|TestRouteLoggingPreserves' ./internal/platform/httpapi ./internal/ledger/adapter/http` แล้วพบ Red **13 Transaction subcases** เพราะ `route=unmatched`; known-route/fallback **5 subcases** ผ่านแล้ว
- หลังแก้ รัน `go test -count=1 -v ./internal/platform/httpapi ./internal/ledger/adapter/http ./cmd/api` พร้อม Dev database test environment ผ่าน **56 top-level tests / 174 test-and-subtest passes**, ไม่มี fail/skip รวม API composition fixtures ที่ใช้ PostgreSQL จริง
- Regression ของ routes จริงครอบคลุม GET/PATCH success กับสอง IDs, validation/conflict/missing session/CSRF/Origin/not-found/invalid ID/internal errors ตรวจ JSON log, request ID ตรง response header, status ตรง HTTP response, duration ไม่ติดลบ และ log fields เดิม Logs ไม่มี Transaction ID จริง, body, note, amount, query, credentials หรือ cookie ส่วน success/conflict responses ยังคงคืนข้อมูลตาม DTO เดิม
- Unknown paths และ registered test route ที่ไม่อยู่ใน allowlist ยังคงใช้ `unmatched`; health/account template/Transaction list logs คงเดิม ไฟล์ tests เดิมถูก exclude ใน `tygo.yaml` แล้ว จึงไม่เปลี่ยน generator configuration หรือ public types
- `bash infra/app.sh check --database` รอบแรกไม่ผ่านเพราะ Frontend feature-boundary `beforeAll` timeout: **427 tests ผ่าน / 28 ข้าม** ใน 73 files Backend formatting/vet/unit/PostgreSQL/API+migrator builds และ contract drift ผ่านแล้ว แต่ Frontend lint/build ยังไม่ได้รันในรอบนั้น
- รัน `corepack pnpm test test/feature-boundaries.test.ts` จาก Frontend แยกผ่าน **28/28 tests** โดยไม่แก้ code/config/timeout; รัน `bash infra/app.sh check --database` รอบซ้ำผ่านครบ **exit 0** รวม production Bash syntax, Go formatting/vet/unit/PostgreSQL/API+migrator builds, Platform/Auth/Ledger contract drift, Vitest **455/455 tests ใน 73 files**, ESLint และ Next.js production TypeScript/standalone build Dev migrations เป็น no-op
- Local ignored evidence อยู่ที่ `infra/.state/par-199-logging-red.log`, `infra/.state/par-199-focused-tests.log`, `infra/.state/par-199-check-first.log`, `infra/.state/par-199-boundary-tests.log` และ `infra/.state/par-199-check-final.log`

ยังไม่ได้รัน Linux/race/GitHub Actions, HTTPS Preview/browser E2E หรือเจ้าของตรวจรับ UI ในรอบนี้ การตรวจรวมผ่าน UI และ owner acceptance อยู่ BE-R05/parent PAR-195; ไม่มี push, PR หรือ production deployment ในงานนี้

### ผลตรวจ FT-14 — 7 ตุลาคม 2026

พัฒนาบน `codex/ft-14-delete-undo-cleanup` จาก `main` ที่ `40a6a28` เพิ่ม Delete/Undo API/UI, migration 8 และ cleanup worker ใน Go API ราย scenario, retry limitations และ owner checklist อยู่ใน [FT-14 validation](../docs/product/ft-14-validation.md)

- `bash infra/app.sh check --database` รอบสุดท้ายผ่าน exit 0 รวม Go formatting/vet/unit/PostgreSQL/API+migrator builds, generated contract drift, Vitest 467/467 ใน 76 files, ESLint และ Next.js production TypeScript/standalone build; migrations เป็น no-op ที่ version 8
- HTTPS Preview build/smoke ผ่าน และ Chromium FT-14 matrix ผ่านทั้ง light/dark 320/390/768/1440px, keyboard, edit draft/Cancel, client navigation, conflict, lost response, foreign token, expiry และ observe actual worker purge ภายในรอบนาที Backend refactor regression รอบสุดท้ายผ่านด้วย; browser suite รอบแรกมี FT-13 timeout และรันส่วนที่ค้างซ้ำจาก sessions เดิมตามรายงาน
- CI smoke เพิ่ม FT-14 fixture opt-in กับ explicit project และผ่าน Bash syntax check; ยังไม่ได้รัน GitHub Actions/Linux/race/Safari/อุปกรณ์จริงหรือ owner acceptance
- เก็บ check log ใน ignored `infra/.state/ft14-check-final.log` และภาพ matrix ใน `apps/frontend/test-results/ft14-final`; ไม่รวม raw tokens/credentials/session snapshots ใน commit ไม่ reset volumes และรักษา `TDG.md` ของผู้ใช้

### ผลตรวจ FIX-02 inactive session ก่อน Argon2 วันที่ 10 ตุลาคม 2026

พัฒนา [PAR-204](https://linear.app/parinyadagon/issue/PAR-204) บน `codex/par-204-inactive-session-precheck` จาก PAR-203 commit `00f3f44452c6943766121aba63d599fd7aa427a8` เพราะ `origin/main` ยังไม่มี FIX-01 ในตอนสร้าง branch Application ตรวจ password ตาม contract เดิม แล้วอ่าน active session ผ่าน `PasswordChangeStore.CheckActiveSession` ก่อน Hash โดยไม่ touch activity หรือถือ database lock ข้าม hashing Mutation ยังตรวจสิทธิ์ซ้ำด้วย statement ใหม่หลัง user/session locks ตาม [Password Change workflow](../docs/product/workflows/03-password-change/README.md)

- Baseline `go test -count=1 ./internal/auth/...` พร้อม Dev PostgreSQL ผ่านก่อนเพิ่ม regression ใหม่ ก่อนแก้ production code regression ทั้ง forged, revoked, explicit expiry, absolute expiry และ idle expiry ล้มเหลวที่ `inactive session reached hasher 1 times; want 0` โดย password เดิมและ safe failure event ถูกต้องอยู่แล้ว Root รัน test เดิมหลังแก้ผ่านทั้งห้าสถานะด้วย zero Hash calls
- Tests เพิ่มตรวจ admission ก่อน hashing, original validation/error precedence, failure recording error, mutation rejection ที่ไม่บันทึกซ้ำ, owner-only password/session mutation และ safe metadata ผลผ่านรวม no-touch read, single event และ revoke/expiry ระหว่าง channel-controlled Hash Writer commit ได้ก่อน Hash จบ และ runtime connection ไม่ถูกถือค้าง
- ขยาย fixture เดิมตรวจก่อน/ตรง/หลัง explicit, absolute และ idle boundaries พร้อม failure attribution และ authoritative mutation เพิ่ม PostgreSQL calendar-day fixture รอบ DST โดยไม่เปลี่ยน policy SQL หรือ clocks ใน production
- HTTP/service/PostgreSQL tests อยู่ที่ composition root ตรวจ inactive valid เป็น 401 พร้อม expire cookies, active/inactive invalid เป็น 422 ตาม validation เดิม และ query/hash failure เป็น safe 500 โดยเก็บ cookies ไม่มี credential ใน response/log และไม่มี partial writes Application test bodies/assertions เดิมทั้งสามไม่เปลี่ยน
- Backend check รอบแรกหยุดที่ architecture gate เพราะ HTTP integration test ใหม่ import HTTP adapter จาก PostgreSQL adapter ย้าย test ไป `cmd/api/change_password_admission_integration_test.go` และ reuse database fixture เดิมโดยไม่เพิ่ม allowlist exceptions แล้ว focused test และ architecture check ผ่าน
- Backend check รอบสุดท้ายผ่าน exit 0 รวม Go formatting, `go run ./cmd/archcheck`, tools vet/tests, SA1019/DEPR1001/DEPR1002 gates, `go vet ./...`, `go test -count=1 -json ./...` พร้อม PostgreSQL และ API/migrator builds ผล **338 top-level tests / 1,056 test-and-subtest passes, 0 fail/skip** มี 5 packages ไม่มี test files ซึ่งแยกจาก test skips
- `bash infra/app.sh generate-contracts` ผ่าน Platform/Auth/Ledger SHA-256 ตรงกับก่อน generate และ generated files ไม่มี diff ตรวจ Markdown, PRD terms และ relative-link targets ของเอกสารที่ได้รับผล 185 จุด ไม่มี target หาย Sequence HTML render ผ่าน Chromium และข้อความ SVG ไม่ออกนอก viewBox

หลักฐาน local ที่ ignored อยู่ใน `infra/.state/par-204-baseline.log`, `par-204-red.log`, `par-204-green.log`, `par-204-implement-tests.log`, `par-204-http-composition.log`, `par-204-backend-check-first.log`, `par-204-backend-check.log`, `par-204-backend-tests.jsonl` และภาพ `infra/.state/output/playwright/par-204-password-sequence.png` ไม่มีผลวัดโหลดหรือ speedup

รอบ implementation แรกยังไม่ได้รัน Frontend test/lint/build, full infrastructure check, HTTPS Preview E2E, Linux/race/GitHub Actions หรือ owner acceptance และยังไม่มี stage/commit/PR ตามคำขอในรอบนั้น ผลตรวจนี้เป็น local validation ไม่ใช่การปิด Task หรือ parent

### ผลตรวจ FIX-03 runtime DTO guards วันที่ 10 ตุลาคม 2026

พัฒนา [PAR-205](https://linear.app/parinyadagon/issue/PAR-205) บน `codex/par-205-runtime-dto-guards` จาก `origin/main` ที่ `447f404990907b50e1e3519e676460cd4a2d1273` ตรวจ primitive string ของ `type` ก่อน enum membership ใน Account summary, Transaction detail/summary และ filter options รวมสี่จุดในสาม modules ตาม [Frontend README](../apps/frontend/README.md#system-status-และ-api-transport) คง enum lists, field predicates, generated Go DTOs, transport APIs และ state ownership เดิม

- Baseline API tests เดิมผ่าน **8 files / 60 tests** ก่อนแก้ Root เพิ่มหก regression สำหรับ `type` ที่เป็น array แล้วพบ Red ทั้งหกจาก `Expected false / Received true` หลังแก้ Root รันหกกรณีเดิมที่ path ใหม่ผ่าน **6/6**; อีก 41 tests ถูก exclude ด้วย name filter ในรอบนี้ ไม่ใช่ skip ของ full suite
- [Regression suite ใหม่](../apps/frontend/test/runtime-dto-guards.test.ts) ตรวจ original enum variants, array/object/null/number/boolean, unknown/missing type, coercion hooks, detail references, row หลัง item 20 ใน full page และ filter identities Exact baseline แปด files ร่วม suite ใหม่ผ่าน **9 files / 107 tests** แบ่งเป็น tests เดิม 60 และ tests ใหม่ 47 ไม่แก้ tracked test files เดิม จำนวนนี้ไม่รวม loop assertions เป็น tests แยก
- HTTP scenarios ใช้ MSW ส่ง JSON ผ่าน feature readers และ browser/server transports จริง Valid responses คืนข้อมูลเดิม; malformed success เป็น protocol error ก่อน consumer callback Malformed conflict snapshot ถูกตัดออกโดยยังคง safe HTTP 409/code/fieldErrors/request ID ส่วน snapshot ที่ถูกต้องยังใช้ field allowlist เดิม ไม่ใช่การรัน Go API หรือ HTTPS Preview E2E
- Focused lint รอบแรกไม่ผ่าน import policy ของ shared layer จึงย้าย suite ใหม่จาก `lib/api/` ไป `test/` และใช้ aliases ตามกฎเดิมโดยไม่เพิ่ม suppression หรือแก้ lint configuration หลังย้าย focused tests และ lint ผ่าน
- `bash infra/app.sh generate-contracts` ผ่าน Platform/Auth/Ledger SHA-256 ตรงกับก่อน generate ทั้งสามไฟล์ และ generated files ไม่มี diff
- `corepack pnpm test` ผ่าน exit 0 รวม **175 static tests ใน 4 files** และ **509 runtime/component tests ใน 77 files** ทั้งหมด **684 tests ใน 81 files, 0 fail/skip** Existing recent/list UI tests ตรวจ labels/signs และ Income/Expense edit links ผ่าน โดยไม่เปลี่ยนพฤติกรรม Adjustment ของ FIX-04 หลัง full suite เพิ่ม unknown/missing enum และ scalar-invalid cases ใน HTTP loop เดิม แล้วรัน suite ใหม่ผ่าน **47/47** พร้อม focused lint อีกครั้ง
- `corepack pnpm lint` ผ่าน ESLint zero-warning, deprecated API และ package gates ตาม exceptions เดิม `corepack pnpm typecheck` รอบแรกไม่ผ่าน TS6053 เพราะ Root รันพร้อม static tests ที่สร้างและลบ probe files; หลัง static/runtime tests จบ รัน `next typegen` และ `tsc --noEmit` ซ้ำผ่าน exit 0 โดยไม่แก้ source/configuration เพื่อหลบ check
- `corepack pnpm build` ผ่าน Next.js production build และมี `.next/standalone/server.js` จริง ตรวจ relative file targets ใน README ที่แก้ทั้งสองไฟล์ **189 จุด** ไม่มี target หาย และ `git diff --check` ผ่าน
- Independent correctness review และ comment/suppression review แยกจาก implementer ด้วย `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS ไม่พบ actionable introduced defects หรือ comment flags ไม่ใช่ model-diverse review

หลักฐาน local อยู่ใน ignored `infra/.state/par-205-baseline.log`, `par-205-red.log`, `par-205-green.log`, `par-205-focused.log`, `par-205-final-regressions.log`, `par-205-frontend-test.log`, `par-205-frontend-lint.log`, `par-205-frontend-typecheck.log`, `par-205-frontend-typecheck-final.log`, `par-205-frontend-build.log`, `par-205-contracts.log` และ decision trail `.audit/par-205.tsv` ไม่ stage/commit/push/PR ตามคำขอของรอบนี้

ยังไม่ได้รัน Backend regression/database checks, full infrastructure check, HTTPS Preview E2E, Linux/GitHub Actions หรือ owner acceptance ในรอบนี้ การตรวจ transports ใช้ MSW แทน Go API Parent ยังรอการทดลองใช้ critical journeys และ owner acceptance ผลรวม ไม่ปิด Task หรือ parent จาก local validation นี้

## REF-05 authoritative reconciliation validation — 11 ตุลาคม 2026

[PAR-214 / REF-05](https://linear.app/parinyadagon/issue/PAR-214) เพิ่ม client read admission และ retirement ของ deleted IDs โดยคง authenticated Provider lifetime. [ผลตรวจรายข้อและหลักฐาน](../docs/product/ref-05-validation.md) แยก private Set tests จาก actual browser behavior และ owner acceptance.

- Frontend static/runtime รวม 811 tests, typecheck, lint และ production build ผ่าน; มี ESLint 9 package exception เดิม
- `bash infra/app.sh preview` rebuild Linux images จาก REF-05 worktree และ `bash infra/app.sh smoke --mode preview` ผ่าน TLS/web/assets/liveness/readiness/routing/error envelope
- Chromium บน HTTPS Preview กับ Go API/PostgreSQL จริงผ่าน REF-05 และ existing REF-03 browser specs 2/2 ทั้งรอบแรกและรอบเก็บ redacted attachments ครอบคลุม stale real RSC replay, Undo version 3, read abort/retry, total, Income/Expense navigation, real 410 และ logout/401 session reset

ไม่รัน backend full/unit/database/race suites ของ backend ที่ไม่เปลี่ยน หรือ Safari/physical mobile device. ผล GitHub Actions ดูที่ PR/Linear แยกจาก local checks. Owner acceptance ยังรอและหยุดก่อน merge; ไม่ปิด parent จากผล REF-05 เพียงงานเดียว.
