# Self-hosted CI บน local-ci

Full-stack CI ใช้ runner สองตัวของ repository `parinyadagon/finance-tracker` บนเครื่อง local-ci ส่วน production publish/deploy jobs ใช้ routing เดิม ดู [Production delivery](../production/README.md)

| Runner | ระบบที่รันจริง | Labels |
|---|---|---|
| `local-windows` | Windows 11 native และ Git Bash | `self-hosted`, `Windows`, `X64`, `finance-tracker-ci`, `local-ci` |
| `local-linux` | Ubuntu 24.04 container, ผู้ใช้ `ci` UID 1000 | `self-hosted`, `Linux`, `X64`, `finance-tracker-ci`, `local-ci` |

ชื่อ check `Go and Frontend / windows-2022` คงชื่อเดิมสำหรับ required checks แต่ไม่ได้หมายความว่าเครื่องนี้ใช้ Windows Server 2022 Linux runner มีหนึ่ง listener จึงรัน Linux checks กับ integration ทีละ job ส่วน Windows job รันพร้อม Linux ได้ แต่ละ job มี timeout 60 นาที

## ติดตั้งและควบคุม runner

ใช้ PowerShell 7.2 ขึ้นไปในบัญชี Windows ของเจ้าของเครื่อง ต้องมี Git for Windows, Docker Desktop Linux engine และ `gh` ที่ login แล้วและมีสิทธิ์จัดการ repository runners การติดตั้งไม่ใช้ Windows service หรือสิทธิ์ administrator

รันจาก repository checkout:

```powershell
pwsh -NoProfile -File infra/self-hosted/runner.ps1 -Action Setup
pwsh -NoProfile -File infra/self-hosted/runner.ps1 -Action Start
pwsh -NoProfile -File infra/self-hosted/runner.ps1 -Action Status
pwsh -NoProfile -File infra/self-hosted/runner.ps1 -Action Stop
```

`Setup` ตรวจ SHA256 ของ Windows runner ZIP, build Linux image ตาม manifest, seed persistent volumes และลงทะเบียนเฉพาะ runner ที่ยังไม่มี local credentials ตรวจ name, ID และ repository ของ registration เดิมก่อน reuse หาก GitHub มีชื่อเดิมแต่ local credentials ไม่ตรงกัน คำสั่งหยุดโดยไม่สร้าง runner ซ้ำ

`Setup` copy source กับ build configuration ไปยัง `%USERPROFILE%/.local/share/finance-tracker-runners/source` Runtime ใช้สำเนานี้ จึงไม่ขึ้นกับ branch หรือ checkout ที่เปลี่ยนภายหลัง เปลี่ยนปลายทางด้วย `-RuntimeRoot` และตำแหน่ง Git Bash ด้วย `-GitBashPath` ได้ RuntimeRoot ต้องอยู่นอก repository

Registration token จาก `gh api` อยู่ในหน่วยความจำเท่านั้น Windows ส่งผ่าน environment ของ child process โดยใช้ `ACTIONS_RUNNER_INPUT_TOKEN` Linux ส่งผ่าน stdin ของ `docker compose run -T` แล้ว wrapper ส่งให้ official config process ด้วยตัวแปรเดียวกัน ไม่เขียน token ลง manifest, Compose environment file, logs หรือ process arguments ส่วน runner credentials ที่ GitHub สร้างเก็บใน config ของ runner แต่ละตัว

`Start` ขอให้ hidden supervisor เริ่ม listener ทั้งสองตัว Supervisor เริ่ม Docker Desktop และรอ Linux engine พร้อมก่อนเริ่ม Compose ตรวจ listener จาก executable path เพื่อไม่เปิด Windows listener ซ้ำ และ recreate Linux runner เมื่อ DinD container เปลี่ยนหรือเริ่มใหม่หลัง runner เพราะ runner ต้องใช้ network namespace ของ DinD รอบปัจจุบัน หาก process จบ Supervisor ตรวจและเริ่มใหม่ทุก 10 วินาที

Windows listener ใช้ `DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1` และ `DOTNET_SYSTEM_GLOBALIZATION_PREDEFINEDCULTURESONLY=false` เฉพาะ process ของ runner และ children เพื่อหลีกเลี่ยง [upstream secret-masker crash กับ culture th-TH](https://github.com/actions/runner/issues/4686) ค่า locale ของ Windows ยังคงเดิม หากเพิ่ม .NET tests ที่ต้องตรวจ culture ให้ override `DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=0` ใน step นั้น งาน Go และ Node.js ใช้ runtime เดิม

Windows listener กำหนด `GOPATH` และ `GOCACHE` ใต้ `runtime/windows/go` และ `runtime/windows/go-build` เฉพาะ child processes เพื่อแยกจาก Go cache ของผู้ใช้ CI ไม่ restore/upload GitHub Go cache บน Windows เพราะ cache ของ runner อยู่บนเครื่องต่อเนื่อง ส่วน Linux ยังใช้ cache ของ setup-go เดิม

`Stop` เปลี่ยน desired state เป็น stopped, หยุดเฉพาะ Windows process ใน runtime นี้และ Compose services ของ runner แล้วรอ supervisor ปล่อย mutex ก่อนคืนผล หากยังไม่หยุดในเวลาที่กำหนด คำสั่งรายงาน failure และไม่อ้างว่าหยุดครบ `Stop` เก็บ registration, work, toolcache และ Docker data ไว้ การหยุดระหว่าง job จะตัด job ที่กำลังรัน

Scheduled Task `Finance Tracker runners` ใช้ current-user `InteractiveToken`, trigger ตอน logon, `IgnoreNew` และ hidden PowerShell supervisor จึงต้องมี Windows session ที่ login อยู่ ไม่แก้การ sleep, wake, power plan หรือ Windows trust store ถ้า Windows ปฏิเสธการสร้าง task คำสั่งรายงานข้อจำกัดและ `Start` ใช้ hidden supervisor ที่เปิดเอง การเริ่มอัตโนมัติหลัง logon ต้องรอการติดตั้ง task สำเร็จ

หลังอัปเดต source ให้ `Stop`, รัน `Setup` จาก checkout รุ่นใหม่ แล้ว `Start` อีกครั้ง Manifest pin official runner `2.338.0` และ config ใช้ `--disableupdate` จึงต้องดูแลการอัปเดต manifest/image ตามข้อกำหนดรุ่น runner ของ GitHub

## ตำแหน่ง runtime และขอบเขต Docker

| ตำแหน่ง | ข้อมูล |
|---|---|
| `runtime/source/` | สำเนา lifecycle source, manifest และ `.env` ที่มีเฉพาะ build pins |
| `runtime/windows/` | Windows runner binary, registration และ `_work` แยกจาก Linux |
| `runtime/downloads/` | Windows ZIP ที่ตรวจ checksum ก่อนใช้ทุกครั้ง |
| `runtime/settings.json`, `desired-state` | Native tool paths, PATH ของ Windows listener และสถานะที่ผู้ใช้ต้องการ |
| `runtime/logs/` | Supervisor และ Windows listener logs ภายใต้ ACL ของเจ้าของกับ SYSTEM |
| `finance-tracker-runners_linux-config` | Linux runner distribution และ registration |
| `finance-tracker-runners_linux-work` | Linux `_work`, mount ที่ `/opt/actions-runner/_work` ในทั้ง runner และ DinD |
| `finance-tracker-runners_linux-toolcache` | Writable toolcache ของ `ci` |
| `finance-tracker-runners_linux-docker-data` | `/var/lib/docker` ของ inner engine แยกจาก Docker Desktop engine |
| `finance-tracker-runners_linux-docker-socket` | Unix socket ที่ `/run/finance-tracker-docker/docker.sock` |

`runtime` ในตารางหมายถึง RuntimeRoot ไม่มี bind ของ home, source checkout หรือ Docker Desktop host socket และไม่มี published ports บน outer Compose Docker 29 DinD เป็น privileged sidecar ที่เปิดเฉพาะ Unix socket คำสั่งขึ้นต้นด้วย `dockerd` เพื่อข้ามการเพิ่ม TCP listeners ของ official entrypoint Runner อยู่ใน network namespace เดียวกัน จึงใช้ loopback ของ CI fixtures ได้

Runner image pin Ubuntu, Docker CLI/Compose, DinD และ official Playwright image ด้วย digest ตรวจ checksum ของ Node 22.17.0, official Linux runner และ npm tarballs ใช้ Corepack กับ pnpm 10.30.3 และ preinstall Chromium ของ Playwright 1.63.0 กับ OS dependencies ไว้ที่ `/ms-playwright` Linux runner มี `init: true` และ shared memory 1 GiB

Topology นี้แยก CI fixtures จาก development containers แต่ไม่ใช่ security sandbox Windows jobs เข้าถึงเครื่องเจ้าของได้ และ Linux runner ควบคุม privileged DinD ได้ ใช้กับ private repository และ code ที่เจ้าของเชื่อถือ Job guard อนุญาต PR จาก repository เดียวกันเท่านั้น และคง push, manual dispatch และ `workflow_call` ไว้

Routing เปลี่ยนเฉพาะ Full-stack CI ไม่เปลี่ยนการใช้ GitHub Packages/GHCR หรือ artifact retention/storage ของ workflow ค่าใช้จ่ายส่วนเหล่านั้นยังขึ้นกับ plan และการใช้งานเดิม

## คืนทรัพยากรหลัง job และ cancellation

Linux listener ใช้ [runner-cleanup.sh](runner-cleanup.sh) เป็นทั้ง job-started และ job-completed hook ก่อนลบทรัพยากรต้องตรงทั้ง Unix endpoint และ engine label `finance-tracker-ci-dind-v1=true` จึงไม่ cleanup Docker Desktop engine

Hook ลบเฉพาะ containers, volumes และ networks ที่มี Compose project ตรง `finance-tracker-ci-<run-id>-<attempt>`, bootstrap containers ชื่อตรง `finance-tracker-bootstrap-test-<run-id>-<attempt>-postgres/caddy` และ bootstrap networks ชื่อตรง `finance-tracker-edge`/`finance-tracker-data` พร้อม owner label `production` การลบ container รวม anonymous volumes ที่ติดกับ fixture นั้น ส่วน named volumes ตรวจ Compose project ก่อนลบ ไม่มี global prune และไม่ซ่อน deletion failures

หาก cancellation หรือ process ถูก kill จน completed hook ไม่ทำงาน started hook ของ job ถัดไปจะคืน fixture ก่อนเข้า workflow ทำให้ production bootstrap integration ไม่ถูก skip เพราะ networks ของรอบก่อน ตรวจผล bootstrap จริงจาก log แยกจากการเห็นเพียง hook สำเร็จ

## ตรวจ source ก่อนติดตั้ง

```powershell
pwsh -NoProfile -File infra/self-hosted/check.ps1
git diff --check
```

`check.ps1` ใช้ `docker compose config` โดยไม่เริ่ม container ตรวจ digest/checksum pins, user/group, shared work path, volumes, socket, network namespace, shared memory และการไม่มี host bind/ports ตรวจ PowerShell parser, Status ก่อนติดตั้ง, invalid action และการปฏิเสธ RuntimeRoot ใน repository ก่อนเกิด host mutation จากนั้นตรวจ Bash syntax และรัน cleanup กับ fake engine

ผล source checks ผ่านใน worktree ของงานนี้ รวมการลบเฉพาะ fixture, การปฏิเสธ engine ที่ไม่มี marker, การปฏิเสธ socket อื่น และการส่งต่อ deletion failure ส่วนการ register, Scheduled Task, actual jobs, cancellation/recovery, logon และ sleep/resume ต้องบันทึกผลจาก host จริงแยกต่างหาก หลักฐานการรันเก็บนอก Git ตาม [AGENTS.md](../../AGENTS.md#การจัดเก็บหลักฐานการรัน) ก่อนส่งตรวจให้แนบหลักฐานที่จำเป็นใน PR หรือ Linear และไม่ commit logs/screenshots
