# Self-hosted CI

Full-stack CI ของ `parinyadagon/finance-tracker` ใช้ Windows และ Linux runners บนเครื่อง self-hosted Source สำหรับติดตั้ง image, ลงทะเบียน และจัดการ lifecycle อยู่ใน `self-hosted-runner-manager` กลางที่ `$env:USERPROFILE/Documents/Software/dev/github-runner` อ่านคำสั่งและข้อกำหนดจาก `README.md` ใน manager นั้น Production publish/deploy ใช้ routing เดิมตาม [Production delivery](../production/README.md)

PR ไป `main` รัน Full-stack CI อัตโนมัติเมื่อเปิด อัปเดต commit หรือเปิดอีกครั้ง โดย jobs รับเฉพาะ PR จาก repository เดียวกัน การ push branch ที่ไม่มี PR ไม่รัน CI อัตโนมัติ Manual dispatch ใช้ตรวจเพิ่มเติมตาม [ขอบเขต CI และ PR gate](../README.md#ผลตรวจและ-github-actions)

| Runner platform | ระบบที่รันจริง | Labels ที่ workflow ต้องใช้ |
|---|---|---|
| Windows | Windows 11 native และ Git Bash | `self-hosted`, `Windows`, `X64`, `finance-tracker-ci` |
| Linux | Ubuntu 24.04 container, ผู้ใช้ `ci` UID 1000 | `self-hosted`, `Linux`, `X64`, `finance-tracker-ci` |

ชื่อ runner และ labels เพิ่มเติมอ่านจาก runtime manifest ของเครื่องนั้น Workflow เลือกจาก labels ในตารางโดยไม่ผูกกับชื่อเครื่อง

ชื่อ checks แยกตามหน้าที่เป็น `Go and Frontend / ubuntu-24.04` กับ `Windows platform / windows-2022` Windows จริงเป็น Windows 11 Workflow ใช้ `checks.strategy.max-parallel: 1` ให้ Windows/Linux checks รันทีละ job และ `fail-fast: false` ให้แต่ละ OS ยังรายงานผลเมื่ออีก OS ไม่ผ่าน `integration.needs: checks` ใช้ success gate เดิม จึงเริ่มเมื่อ checks ทั้งสองผ่านเท่านั้น Timeout ของ jobs เป็น 60 นาที

Linux รัน `bash infra/app.sh check` ตาม flag พัก runtime ด้านล่าง และ module tidy ของ Backend กับ tools ตามเดิม Windows เรียก [ci-windows-check.sh](../ci-windows-check.sh) หลัง setup tools เพื่อตรวจ native `win32/x64` Node, Go host/target `windows/amd64`, 64-bit Windows PowerShell 7, pnpm exact pin จาก Frontend `packageManager` และ parser errors ของ tracked `infra/**/*.ps1` ผ่าน PowerShell parser โดยไม่ execute entrypoints การตรวจ native path ที่มีช่องว่างและอ่านเขียนข้อมูลข้าม Bash/Node/PowerShell พักตาม flag ด้านล่าง ส่วน build `cmd/api` กับ `cmd/migrate` เป็น nonempty `.exe` ด้วย `-mod=readonly` ยังทำงาน สคริปต์ไม่เปิด application หรือฐานข้อมูล และลบเฉพาะไฟล์ใน temporary directory ที่สร้างเองหลังตรวจ absolute containment

Windows CI ไม่รัน Go application unit suites/analyzers, contract runner, Frontend package install/lint/typecheck/Vitest/Next.js build หรือ module tidy แล้ว Native builds ไม่คืน Windows application test/contract parity เดิม Bash syntax และ `app.sh help` ยังรันทั้งสอง OS ผู้พัฒนาบน Windows ยังใช้ full `bash infra/app.sh check` ได้ตามเดิม ติดตามสถานะและผล final-head CI ของขอบเขตนี้ได้ใน [PR #56](https://github.com/parinyadagon/finance-tracker/pull/56)

## พัก runtime tests ใน CI ชั่วคราว

[Workflow](../../.github/workflows/ci.yml) กำหนด `FINANCE_CI_PAUSE_RUNTIME_TESTS: "true"` จุดเดียวเพื่อพัก Backend unit tests, tools-module unit tests, production shell behavior tests, Frontend runtime/component tests และ Integration/Playwright เมื่อ `CI=true` และ flag เป็น `true` เท่านั้น `app.sh check` รัน `pnpm test:static` แทน `pnpm test` พร้อมข้อความ `PAUSED / NOT RUN` จึงยังรัน 175 static checker tests ในสี่ suites ค่า local ปกติยังรันชุดเต็ม Formatting, architecture/deprecation gates, vet, contracts/lint/typecheck/build และ module tidy ยังทำงาน

Job `Infrastructure lint and runtime integration` ยัง checkout และรัน ShellCheck แต่พัก setup Go/Node, Frontend/Chromium install, production Compose contract rendering/bootstrap integration, full-stack fixture และ failure artifact upload Summary แยกรายการที่ `PAUSED / NOT RUN` ออกจาก static checks และ builds `app.sh check` ไม่เรียก `production/check.sh` ระหว่างพัก จึงพัก shell behavior fixtures ที่ใช้ fake commands ด้วย ส่วน Bash syntax ของ production scripts ยังตรวจใน workflow Windows พัก resource budget guard tests และ cross-shell/path roundtrip tests แต่ยังบังคับ BelowNormal priority/affinity, ตรวจ toolchain metadata, PowerShell parser และ native builds

เปลี่ยน flag ใน workflow เป็น `"false"` เพื่อคืน runtime checks แล้วตรวจผล run จริงก่อนอ้าง coverage ครบ `production.yml` ใช้ workflow นี้เป็น reusable gate ด้วย ดังนั้นสถานะเขียวระหว่างพักอาจมี coverage ลดลงและไม่ยืนยัน full-stack หรือ production readiness รายละเอียดขอบเขตอยู่ใน [Local Development](../README.md#static-analysis-ใน-local-และ-ci)

## จัดการ runner

ใช้ PowerShell 7.4 ขึ้นไปจากบัญชี Windows ของเจ้าของเครื่อง ตัวอย่างใช้ checkout ใต้ user profile หากเก็บ manager ไว้ที่อื่น ให้ปรับ path ให้ตรงกับ checkout นั้น

```powershell
$manager = Join-Path $env:USERPROFILE 'Documents/Software/dev/github-runner/runner-manager.ps1'
pwsh -NoProfile -File $manager Status -Repository parinyadagon/finance-tracker
pwsh -NoProfile -File $manager Start -Repository parinyadagon/finance-tracker
pwsh -NoProfile -File $manager Stop -Repository parinyadagon/finance-tracker
```

`Stop` ตรวจว่า runner idle ก่อนหยุด หากยังมี job หรือพิสูจน์สถานะไม่ได้ คำสั่งรายงาน pending/failure ให้ตรวจ job ก่อน retry การหยุดไม่ลบ registration, checkout, tool cache หรือ Docker data ใช้คำสั่ง manager แทน installer เดิมใน repository นี้

Manager รับช่วง registration IDs 21 และ 22 ของ Finance โดยไม่ลงทะเบียนใหม่ Runtime เดิมยังอยู่ที่ `%USERPROFILE%/.local/share/finance-tracker-runners` Credentials อยู่ใต้ `windows/` และ Linux config volume ของ Finance แยกจาก repositories อื่น Registration token ใช้เฉพาะระหว่าง configure ผ่าน child environment หรือ stdin ไม่อยู่ใน argv, logs หรือ Git

Scheduled Task `Finance Tracker runners` เปิด hidden supervisor ของผู้ใช้ตอน login และใช้ mutex กับการตรวจ executable path เพื่อกัน listener ซ้ำ เครื่องต้องเปิด มี session ที่ login และต่ออินเทอร์เน็ต งานจะรอเมื่อเครื่องปิดหรือ sleep ไม่มีการแก้ power plan การติดตั้ง task และการทดลองเรียก task ไม่แทนผลทดสอบ logout/login จริง

Windows runner ใช้ Git Bash กับ Go caches ใต้ `runtime/windows/go` และ `runtime/windows/go-build` พร้อม globalization flags เฉพาะ child process ของ runner Full-stack CI ปิด archive cache ของ `actions/setup-go` ทั้ง Windows และ Linux เพราะ self-hosted runners เก็บ Go module/build caches ใน runtime เดิมอยู่แล้ว การปิดนี้ไม่ลบ local caches

## Resource budget ของ Full-stack CI

[Workflow](../../.github/workflows/ci.yml) ใช้ `FINANCE_CI_RESOURCE_MODE=desktop` สำหรับ bounded runtime tests และ Next.js build workers ที่รันบน Linux รายละเอียดอยู่ใน [Frontend README](../../apps/frontend/README.md) ทุก job ใช้ `GOMAXPROCS=2`, `GOFLAGS=-p=2` และ V8 old-space heap 1536 MiB ต่อ Node process Labels, ลำดับ Go/Frontend checks บน Linux และ definitions ของ Playwright scenarios คงเดิม ไม่เพิ่ม listeners หรือเปลี่ยน Linux ที่มีหนึ่ง listener ให้รันสอง jobs พร้อมกัน

Windows เรียก [ci-windows-budget.ps1](../ci-windows-budget.ps1) หลัง checkout ก่อน setup tools โดยส่ง `ProcessorMask` จาก [Windows budget step ใน workflow](../../.github/workflows/ci.yml) ซึ่งเป็นตำแหน่งเดียวที่กำหนดค่าที่ใช้งาน Script รับ `UInt64` ที่มีสอง set bits เท่านั้น ไล่ ancestry ของ shell ปัจจุบันเพื่อหา `Runner.Worker.exe` และยืนยัน direct parent `Runner.Listener.exe` จาก bin directory ของ configured runtime เดียวกัน ก่อนเปลี่ยน process script ตรวจว่า mask เป็น subset ของ allowed intersection ของ Worker กับ shell แล้วตั้ง `BelowNormal` กับ affinity ที่ขอ Script ไม่แก้ listener หรือ processes อื่น และหยุด job หากยืนยันหรือใช้ค่าไม่ได้โดยไม่มี fallback Steps ถัดไปและ child processes รับค่าจาก Worker ส่วน shell ปัจจุบันรับค่าโดยตรงด้วย

ค่า mask ผูกกับ topology ของ Windows host ปัจจุบัน การตรวจ host นี้พบว่าสอง logical CPUs ที่ selector เดิมเลือกเป็น SMT siblings บน physical core เดียวกัน ส่วน mask ใน workflow เลือก logical CPU จากสอง physical cores จำนวน logical CPUs ยังเป็นสอง แต่ใช้ physical execution capacity มากขึ้น ต้องตรวจ topology และทบทวนค่าใน workflow เมื่อเปลี่ยน hardware หรือ allowed affinity mask การเปรียบเทียบ mask ต้องใช้ fresh jobs เพราะ script ไม่ขยาย allowed affinity ที่ถูกจำกัดแล้ว ผลเวลา CI ต้องวัดควบคู่กับ desktop responsiveness บนเครื่องจริง

Windows ใช้ resource budget ทุก run ส่วน step `Windows resource budget guard tests` เรียก [ci-windows-budget-test.ps1](../ci-windows-budget-test.ps1) หลังใช้ budget เฉพาะเมื่อ flag พักไม่เป็น `"true"` ชุดนี้ทดสอบ input ที่ใช้ไม่ได้ การใช้ mask เดิมซ้ำ และการปฏิเสธ mask ที่อยู่นอก allowed intersection ผ่าน entrypoint จริงใน fresh noninteractive PowerShell พร้อมอ่าน priority และ affinity ก่อนกับหลัง การรัน test นอก GitHub Actions ตรวจเฉพาะ invalid inputs และข้ามกรณีที่ต้องมี runner ancestry

Affinity จำกัด CPUs ที่ process ใช้ได้ แต่ไม่จำกัด RAM รวม การลด priority ช่วยให้ Windows จัดลำดับงานอื่นได้ก่อน ส่วน heap limit ไม่รวม native allocations และหลาย Node processes ยังใช้ RAM รวมมากกว่าค่านั้นได้ ต้องดู peak และทดลอง responsiveness บนเครื่องจริงก่อนสรุปผล Desktop budget จึงไม่รับประกันว่า CI จะไม่มีผลต่อการใช้งานเครื่อง

[ci-smoke.sh](../ci-smoke.sh) ส่ง build argument `FINANCE_CI_RESOURCE_MODE=desktop` เข้า Docker เฉพาะเมื่อ workflow opt-in [Backend Dockerfile](../../apps/backend/Dockerfile) ใช้ Go budget ใน compile stage ส่วน [Frontend Dockerfile](../../apps/frontend/Dockerfile) ใช้ Next.js worker budget และ heap setting เฉพาะ build stage ไม่ส่ง heap setting ไป runtime image Dev/Preview/production ที่ไม่ได้ส่ง argument คงค่าเดิม

CPU quota ของ outer Linux runner และ DinD เป็น runtime configuration ของเครื่อง แยกจาก environment variables ของ workflow หากใช้ quota กับ containers เดิม ค่าจะคงอยู่หลัง restart แต่ต้องตรวจและใช้ใหม่หลัง recreate โดยยืนยัน ownership ก่อนเสมอ Source patch นี้ไม่สร้าง memory cap หรือเปลี่ยน global Docker Desktop/WSL settings การย้อน source budget ทำได้โดยนำ workflow environment, Windows bootstrap step และ build argument ออก ส่วน quota ของ containers ต้องย้อนใน runtime แยกกัน

การรันทีละ job มีขอบเขตต่อ workflow run ส่วน concurrency group ยังแยกตาม workflow/ref จึงต้องประสานคิวเมื่อมีงานจากหลาย branches ใช้เครื่องนี้พร้อมกัน การเปลี่ยน resource settings หรือผล microbenchmark ไม่แทน full CI ต้องตรวจผล workflow จริงและ owner responsiveness แยกต่างหาก

การตรวจเตรียมแพตช์วันที่ 17 ตุลาคม 2026 ผ่าน contract generation/check 11 artifacts, Frontend typecheck/lint บน Node 22.17.0, YAML/Bash/PowerShell syntax และการโหลด config จริงด้วย TypeScript/Vite/Next.js Reviewer แยกใช้ `gpt-6.1-sol` รุ่นเดียวกัน ตรวจ manifest inputs 104 รายการตรงกับ source ส่วน benchmark เปรียบเทียบ 1 กับ 2 workers ครั้งก่อนยังสรุป speedup ไม่ได้เพราะมีโหลดจากอีก workflow และ baseline timeout หนึ่ง test สถานะ full CI กับหลักฐานที่ยังแนบไม่สำเร็จอยู่ใน [PR #56](https://github.com/parinyadagon/finance-tracker/pull/56)

การทดลอง affinity วันที่ 18 ตุลาคม 2026 เป็นผลย้อนหลังจากก่อนลดขอบเขต Windows CI ใช้ Node 22.17.0 กับ runtime tests ชุดเดิม 71 tests สลับ mask เดิมกับ mask ที่เลือกคนละ physical core ห้าคู่ หลัง warm-up ผลผ่านครบทุกครั้ง ค่ามัธยฐานลดจาก 76.06 วินาที ช่วง 74.50–76.15 เป็น 58.47 วินาที ช่วง 56.22–63.18 โดยคงสอง workers, BelowNormal และ heap เดิม ผลชุดย่อยนี้ไม่ใช่เวลา Windows platform checks และไม่แทนผล final-head CI หรือ desktop responsiveness ของขอบเขตใหม่ รายละเอียดการเปรียบเทียบกับผล full CI อยู่ใน PR ข้างต้น Raw artifacts ของการทดลองยังเก็บ local และยังไม่ได้แนบเป็น attachment

## ขอบเขต Docker และ image กลาง

| Volume เดิมของ Finance | ข้อมูล |
|---|---|
| `finance-tracker-runners_linux-config` | Linux runner distribution และ credentials |
| `finance-tracker-runners_linux-work` | Checkout ที่ `/opt/actions-runner/_work` ใน runner และ DinD |
| `finance-tracker-runners_linux-toolcache` | Tool cache ของ `ci` |
| `finance-tracker-runners_linux-docker-data` | ข้อมูล Docker engine ภายใน |
| `finance-tracker-runners_linux-docker-socket` | Socket ที่ `/run/finance-tracker-docker/docker.sock` |

แต่ละ repository ใช้ image กลางเดียวกัน แต่มี registration, Windows runtime, Linux volumes และ DinD ของตัวเอง Finance คง Compose project `finance-tracker-runners`, volumes และ engine identity เดิม Runner ใช้ network namespace ของ DinD เพื่อให้ loopback และ bind mounts ของ integration tests ใช้งานได้

Compose ไม่มี outer published ports และไม่ mount Docker Desktop socket DinD เป็น privileged sidecar ที่เปิดเฉพาะ Unix socket Image กลาง pin official runner, Node, pnpm, Playwright และ upstream images ด้วย checksums/digests Chromium พร้อม OS dependencies อยู่ใน image CI ติดตั้งเฉพาะ browser

Job hooks อ่าน cleanup policy ของ Finance แบบ read-only และตรวจ exact endpoint, engine marker และ inner engine ID ที่ต่างจาก Docker Desktop ก่อนลบ fixtures Policy ยังคงอนุญาตเฉพาะ Compose project `finance-tracker-ci-<run-id>-<attempt>`, bootstrap containers ของรอบนั้น และ bootstrap networks ที่มีชื่อกับ ownership label เดิม ไม่มี global prune Started hook คืน residue จาก cancellation เมื่อ completed hook ไม่ได้ทำงาน

Topology แยกทรัพยากร CI จาก Dev/Preview แต่ runner รับเฉพาะ code ที่เจ้าของเชื่อถือ Workflow อนุญาต PR จาก repository เดียวกัน การเปลี่ยน routing นี้ไม่เปลี่ยน GitHub Packages/GHCR หรือ artifact storage

## ตรวจ source และผลการย้าย

Source checks ของ manager อยู่ที่ manager กลาง

```powershell
Set-Location (Join-Path $env:USERPROFILE 'Documents/Software/dev/github-runner')
pwsh -NoProfile -File check.ps1
```

หลังย้าย source/task และใช้ image กลาง [Linux diagnostic](https://github.com/parinyadagon/finance-tracker/actions/runs/38581779961) ผ่านด้วย runner ID 22 และ [Windows diagnostic](https://github.com/parinyadagon/finance-tracker/actions/runs/38581787315) ผ่านด้วย runner ID 21 ตรวจ runtime ยืนยัน credentials, five named volumes, inner engine ID, DinD และ local PostgreSQL containers เดิม พร้อม `add` replay ที่ไม่ลงทะเบียนซ้ำ ผลนี้แยกจาก [full CI ก่อนย้าย manager](https://github.com/parinyadagon/finance-tracker/actions/runs/38417212556)

หลังแก้ graceful stop ขั้นสุดท้าย checks ของ manager ผ่าน 122 assertions และทดลอง `Stop`/`Start` จริง ทั้งสอง runners กลับมา Online/Idle, Windows มีหนึ่ง listener, credentials และข้อมูลเดิมคงอยู่ พร้อมตรวจ UID 1000, shared checkout bind mount และไม่มี Docker TCP listener 2375/2376 Diagnostic jobs ข้างต้นรันก่อนแก้ stop ขั้นสุดท้าย การ review อิสระใช้ reviewer แยกด้วย `gpt-6.1-sol` โมเดลเดียวกันและไม่พบ blocking findings

ผลรวมและข้อจำกัดอยู่ใน [PR #51](https://github.com/parinyadagon/finance-tracker/pull/51) หลักฐาน local เก็บใน ignored `.audit/` และยังไม่ได้แนบเป็น attachment ไม่ commit ตาม [AGENTS.md](../../AGENTS.md#การจัดเก็บหลักฐานการรัน) Manager กลางยังเป็น local Git repository ที่ไม่มี remote การทดลองเพิ่ม repository ใหม่จริงและ logout/login จริงยังไม่ได้รัน
