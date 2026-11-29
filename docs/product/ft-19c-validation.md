# FT-19C Full-stack validation

งาน [PAR-241](https://linear.app/parinyadagon/issue/PAR-241) เพิ่มหลักฐานผลรวม Category lifecycle ของ A/B จาก main `f362643721edfc1c6be6669ad1c58e6179241744` บน branch `codex/ft19c-category-lifecycle-validation` ผล local PostgreSQL, Linux race, production HTTPS และ C-owned browser/API/SQL ผ่านตามขอบเขตด้านล่าง งานนี้หยุดที่ local commit ก่อน push/PR ส่วน Budget runtime, remote CI และ owner acceptance ยังรอ

Production inputs hash คงเป็น `1eee5c21a3aea6ebac2e7f7b13ec4b26da413a5b4debbae2e1f42ecc29c473bb` ไม่มี production behavior, schema หรือ dependency เปลี่ยนจากงานตรวจนี้ Proof-driver hashes แยกจาก production hash และบันทึกก่อน/หลังแต่ละรัน ขอบเขตอ้าง [PRD](prd-thai.md), [Category workflow](workflows/06-category-lifecycle/README.md) และ [database design](../database/database-design.md)

## Requirement และ Test case matrix

`PASS` หมายถึงเฉพาะชั้นหลักฐานที่ระบุ ไม่แทน owner acceptance ชื่อ `TC-B*` ในภาพและบาง receipts มาจากการเรียก B journeys สดใน C-owned run ไม่ใช้ภาพหรือผลเก่าของ B

| Test case | Requirements และพฤติกรรม | หลักฐานที่รันจริง | ผล |
|---|---|---|---|
| C01 | CAT-01/02/03/06, ownership, income/expense CRUD และ reload | สอง owners × สอง type ผ่าน browser Create/Edit/Archive/Unarchive/Delete; API statuses, versions 1→2→3→4→missing และ exact persisted SQL metadata | `PASS` |
| C02 | CAT-02/12, VAL-01/04/09–11, trim/NFC/1–50, uniqueness และ appearance | Actual API 1/50/51/blank/trim/NFC/casefold, same name ต่าง owner/type, invalid appearance/type/unknown fields, public-key allowlist; controlled malformed response ต้องเป็น failure/private probe ไม่แสดง | `PASS` ตาม actual API และ controlled-network ที่แยกชนิด |
| C03 | CAT-07/11, SET-02, `อื่น ๆ` ทั้งสอง type | Direct rename/archive/delete ถูกปฏิเสธ, browser แก้ appearance, preparation retry สองครั้งไม่ reset metadata/version/rows, protected controls ไม่แสดง | `PASS` |
| C04 | CAT-04/05/09/10/12, archive และ history | ทั้งสอง type: used/unused archive คง financial snapshot, active choices/preferences ไม่เสนอ archived, search/filter/detail/historical edit คง reference; collision → archived rename → unarchive | `PASS` |
| C05 | CAT-04/06, permanent usage และ retained reference | Exact original `first_used_at` หลัง move/Delete/Undo และ physical purge โดย normal worker ทั้งสอง type; Delete used 422/no-write ทุก stage; legacy retained soft-deleted reference ที่ marker ว่าง ปฏิเสธทั้ง API/UI | `PASS`; legacy row เป็น controlled fixture |
| C06 | CON-01–05, version/owner/session และ draft | PG 32 ordered legal state/operation pairs; actual independent login sessions stale Edit/Archive/Unarchive/Delete ทั้ง direct API/UI 409/no-write/retained intent; foreign/missing ทั้งสองทิศ 404; controlled expiry ของ owned sessions ให้ 401/no ledger write | `PASS` |
| C07 | CON-01–05, admission/rollback/dangling/deadlock | PG 12 held owner/type-name races และ 16 financial races ทั้งสองลำดับ; actual keyed advisory waiter/blocker, exact SQL winner/loser/unrelated rows, expected refusal classes และ explicit dangling count0 | `PASS` เฉพาะ real isolated PostgreSQL; serial browser ไม่พิสูจน์ lock overlap |
| C08 | CON-01–05, failure/retry/unknown/late/session | PG 13 controlled port sentinels +15 write/callback-before-COMMIT/deferred actual COMMIT cases; actual forward แล้วทำ response เสีย, one-write/no replay/read-adopt-submit; held read/mutation/dialog/navigation และ held authenticated read หลัง expiry/logout | `PASS` โดยแยก native PG, port และ network proof |
| C09 | Income/Expense/Transfer/Adjustment และ archived references | Actual browser create/edit ทั้งสาม ordinary types, conversion Income→Expense→Transfer→Income, Adjustment reason-only; literal tuples/versions และ balances; archived Account+Category คง original edit/ไม่เสนอในฟอร์มใหม่; actual UI Delete/Undo ทั้งสี่ type และ prior owned live rows คงเดิม | `PASS`; six-direction conversion มี coverage ใน existing PG suite แยกจากสาม directed browser transitions |
| C10 | Responsive, Light/Dark, keyboard/focus/labels/validation | Chromium 320×568, 390×844, 768×1024, 1024×768, 1440×900 × Light/Dark; 33 fresh screenshots, focus/trap/return, overflow/actions, labelled invalid field/role alert; all-owned-page pageerrors0/unexpected console0 | `PASS` สำหรับ desktop Chromium viewport emulation |
| C11 | Checks/contracts/grants/build/provenance/fixture scope | Full local database check, Linux race, final driver gates, fresh owned no-cache build/HTTPS smoke/binding; all contexts/handlers settledก่อนลบ, exact two-owner seven-table readback0 และ nonfixture baseline unchanged | Local `PASS`; remote CI `NOT RUN` |
| C12 | CAT-04/05/06, BUD-01–12, Budget interactions | Test plan และ handoff FT-21/22 ด้านล่าง ไม่มี Budget store/API/UI หรือ runtime fixture | Budget runtime `NOT RUN`; pending ตรวจร่วมและ owner acceptance |

## ผลรันและ provenance

| คำสั่งหรือ gate | ผลจริงและขอบเขต |
|---|---|
| Backend focused: `go test -count=1 -timeout=5m -v -run '^TestCategoryLifecycle' ./internal/ledger/adapter/postgres` พร้อม test DB environment | Exit0, 13 top-level +95 subtest =108 PASS entries, 0 SKIP/FAIL; isolated schemas/runtime grants จริง |
| `FINANCE_CI_PAUSE_RUNTIME_TESTS=false bash infra/app.sh check --database` | Exit0 UTC13:55:22–14:11:53: formatting/architecture/deprecation/vet, tools+Backend tests/binaries, PostgreSQL migrations/grants, contracts107, Frontend lint/typecheck/tests/standalone build |
| Frontend ภายใน full check | Static 4 files/175 tests และ runtime 119 files/3492 tests ผ่าน ไม่มี relevant skip; เป็น production source เดิมก่อนแก้ proof-driver readiness/settlement |
| Native Go ภายใน full check | 22 package-ok lines รวม tools module; non-verbose output ไม่ใช่หลักฐานว่า Backend ทุก test ไม่มี skip |
| Linux `CGO_ENABLED=1 go test -race -count=1 -timeout=15m -v ./...` | Exit0 UTC14:20:56–14:28:05, Go1.27.1 linux/amd64 CGO1, 481 top-level +1210 nested =1691 PASS entries, 0 SKIP/FAIL/data-race warnings, 21 main-module packages |
| Final proof-driver gates | Scoped ESLint/typed deprecation, explicit `corepack pnpm typecheck` และ `node tools/contracts.mjs check` ผ่านหลังแต่ละ correction; final settlement gate exit0 และ actual final run ใช้ hashes เดียวกัน |
| Owned `docker compose ... build --no-cache api-preview web-preview`, `bash infra/app.sh preview`, `bash infra/app.sh smoke --mode preview` | Exit0, fresh API/Web images หลัง source capture, verified TLS/web/asset/liveness/readiness200/routing/error envelope; target bind commit/hash/config/Compose ownership/images/`finance_preview:public` ครบสี่ services |
| C single-worker run6: `corepack pnpm test:e2e test/e2e/category-lifecycle-c.spec.ts --workers=1 --retries=0` พร้อม explicit C target/resume environment | Exit0, 1 spec passed, UTC15:24:59–15:29:55; source-before/after เท่ากัน, two existing owned actors, no new signup; 76 public records รวม fixture และ Budget pending marker จึงไม่ใช่76 Test cases ผ่าน |
| Independent fresh-user C ด้วยคำสั่งเดียวกันและไม่ตั้ง resume environment | Exit0, 1 spec passed; source-before/after เท่ากัน, Node24.21.0/pnpm10.30.3, 36+34 public records และ33ภาพ ทั้งสอง owner cleanup สำเร็จ ตรวจ SQL ทั้ง7ตารางเหลือ0; ไม่ใช้ผล resume แทน fresh-user path |
| `python apps/backend/test/category_lifecycle_https_check.py --ca infra/.state/caddy-root.crt --report <private-report> --clone-auth-fixture` | Independent exit0, 15 check entries/128 verified-CA HTTPS requests; หนึ่ง signup+guarded synthetic hash copy, real login sessions และ cleanup สำเร็จ แยกจาก genuine two-owner browser flow |
| Remote CI ของ C | `NOT RUN` เพราะยังไม่ push; CI ที่พัก runtime อยู่ไม่แทน local runtime/race proof |

Commands ใช้ Git Bash และ environment ตาม [infra README](../../infra/README.md) Credentials อยู่ใน ignored local settings/private journals ไม่อยู่ในเอกสารหรือ public receipts Linux ใช้ task-owned disposable labelled container จาก `golang:1.27.1-bookworm`, backend read-only mount และ owned Dev database ผ่าน `host.docker.internal:5433` ตรวจ config/database/port/image digest ก่อนรันและยืนยัน container ถูกลบหลังจบ ไม่เรียก shared `ci-smoke` cleanup

Source อยู่ที่ [C PG tests](../../apps/backend/internal/ledger/adapter/postgres/category_lifecycle_c_integration_test.go), [financial races/permanent usage](../../apps/backend/internal/ledger/adapter/postgres/category_lifecycle_races_integration_test.go), [C spec](../../apps/frontend/test/e2e/category-lifecycle-c.spec.ts), [C journeys](../../apps/frontend/test/e2e/category-lifecycle-c-journeys.ts) และ [shared owned fixture](../../apps/frontend/test/e2e/category-lifecycle-fixture.ts) C ใช้ namespace `FT19C`/identities `par241_`, common baseline ที่ exclude owned union ตั้งแต่ก่อน signup และโหลดทั้งสอง resume journals ก่อน constructor แรก

## Failure, retry และ cleanup ที่ตรวจจริง

Attempts1–5 คงเป็น `FAIL` และเก็บข้อจำกัดตามจริง แม้บาง branch ผ่านแล้ว ไม่ใช้ผลบางส่วนแทน whole-run PASS แก้เฉพาะ driver: Node forwarding ต้องใช้ loopback+Host, login ต้องรอ final redirect/DOM readiness, held-command name ต้อง valid≤50, ordinary editor ต้องรอ bound values และ UI return, และต้องแยก known server completion จาก browser transport lifetime ไม่เปลี่ยน product validation, literals, timeouts หรือเพิ่ม Playwright retry

อ่าน response จริงก่อน controlled loss และบันทึก UTC/method/path/status ใน private timeline Public export ต้องเปลี่ยน resource paths เป็น aliases และไม่คัดลอก auth headers/bodies สอง actors เดิมถูก retain/resume โดยไม่ reset data/rate counters จึงยังมี signup active เพียง2เมื่อจบรอบ

Run6 settlement ทั้งสอง owner มี contexts closed, pending handlers0, unknown inflight0, uncertain failed writes0 มีหนึ่ง held PATCH ที่ได้ actual forwarded200 แล้ว browser ไม่ส่ง terminal event หลัง navigation จึงบันทึก `settled-known-after-close` หลังปิด contexts และ bounded handler quiescence โดยใช้ evidence ของ Request เดิมเท่านั้น ไม่อ้างว่าได้ browser terminal event หาก Request ไม่มี evidence ดังกล่าว ยัง withhold การลบทั้งคู่

หลัง reverse guarded cleanup อ่าน SQL ใหม่ด้วย exact two owner IDs ได้ `users/accounts/categories/transactions/idempotency_records/sessions/security_events =0` ทั้งหมด Financial nonfixture fingerprint เท่าก่อนเริ่ม และไม่มี rate-counter reset Normal worker purge proof backdate เฉพาะ owned deleted row ที่ guard owner/ID/category/version/note แล้วรอ production worker ตามรอบปกติ ไม่เรียก global cleanup เองบน shared Preview ส่วน real cleanup repository proof ใน PG ใช้ isolated schema

Internal port sentinels พิสูจน์ error propagation/no-write ไม่ใช่ native SQL read-query faults `pre-response` ใน PG เป็น callback failure ก่อน COMMIT ส่วน deferred constraint trigger ภายใน isolated schema บังคับ actual COMMIT failure แยกจาก live response loss ไม่มี shared Preview fault triggers/DDL

## Budget handoff ที่ยังรอตรวจร่วม

Budget store/API/UI ยังไม่มี implementation ตาม [Backend README](../../apps/backend/README.md) และ [database design](../database/database-design.md) ไม่มีการเพิ่ม Budget schema หรือ fake runtime เพื่อทำให้ C12 ผ่าน

| งานและ case ที่ส่งต่อ | Expected result จาก source of truth | สถานะ |
|---|---|---|
| [FT-21 / PAR-136](https://linear.app/parinyadagon/issue/PAR-136), retained Budget Item reference | Delete ถูกปฏิเสธเมื่อ item ยังอ้าง Category แม้ไม่มี retained Transaction; FK Category→Budget Item เป็น `RESTRICT` และนำ item ออกจาก MonthlyBudget ผ่าน aggregate ตามกฎก่อน โดย permanent transaction usage guard ยังคงอยู่ | `NOT RUN` |
| FT-21, archived category ในงบเดิม | งบเดิมและ category history ยังอ่านได้ Archive ไม่ลบวงเงินหรือ Budget Item ย้อนหลัง | `NOT RUN` |
| FT-21/22, copy เดือนก่อน | เพิ่ม/คัดลอกเฉพาะ eligible active expense category; ข้าม archived และแจ้ง skipped count ไม่ copy used amount | `NOT RUN` |
| [FT-22 / PAR-137](https://linear.app/parinyadagon/issue/PAR-137), usage/history | Used มาจาก non-deleted Expense ของ category/month เดียวกัน; move/edit/delete/Undo ปรับผลตาม Ledger; Income/Transfer/Adjustment/opening balance ไม่กระทบ usage | `NOT RUN` |
| FT-21/22, concurrency/failure | Budget version/items เปลี่ยน atomic, stale/conflict/rollback ไม่ทิ้ง partial items หรือแก้ Ledger; ตรวจ retained-reference กับ Category Delete เมื่อมี runtime | `NOT RUN` |

Handoff บันทึกใน FT-21/22 แล้ว ไม่เพิ่ม dependency ย้อนกลับ C Parent FT-19 และเกณฑ์ Budget เดิมยังไม่ติ๊ก เจ้าของต้องกำหนดจุดตรวจรับผลรวมก่อนปิด parent

## Acceptance และหลักฐานส่งตรวจ

| เกณฑ์ C | สถานะ |
|---|---|
| AC1 Matrix และ actual HTTPS/API/browser/PostgreSQL evidence ใน Category scope | `PASS`; actual primary/independent evidence และ verified attachment อยู่ใน PAR-241 |
| AC2 Success/validation/ownership/system/concurrency/retry/history หลัง commit/reload | Technical `PASS` ตาม proof kinds ใน matrix |
| AC3 Redact แนบและดาวน์โหลดกลับตรวจได้ | `PASS`; PUT/GET200 และตรวจ CRC/manifest/SHA256 ครบ85ไฟล์+manifest/35PNG |
| AC4 เก็บ Budget criteria และ handoff FT-21/22 | Handoff/plan มีแล้ว; Budget runtime และ parent acceptance pending |
| AC5 In Review พร้อม branch/local commit/results/limits ให้เจ้าของตรวจรับ | In Review; local commit/receipt บันทึกใน PAR-241; owner acceptance pending; ไม่มี push/PR/merge |

Independent source reviewers แยกจากผู้เขียน ใช้ `gpt-6.1-sol` โมเดลเดียวกันตาม AGENTS จึงไม่มี model diversity Source review ไม่แทน runtime pass ส่วน actual final proof และ independent rerun ของ coordinator ให้แยก receipts ตามผู้รัน

แนบ archive `par-241-validation-20261107.zip` ใน Resources ของ [PAR-241](https://linear.app/parinyadagon/issue/PAR-241) แล้ว attachment ID `be970234-cf44-4b0f-bf61-6c4a31a57388` ขนาด4,917,069bytes SHA256 `083745bab084c8a8720327672410f2d0ff39242203331e07384087b9df3a4d7c` ดาวน์โหลดกลับ HTTP200 ตรวจ CRC และขนาด/hash ของ85ไฟล์+manifestครบ ภาพ35ภาพเป็น primary33และindependentที่คัด2ภาพ Raw outputs ยังคง ignored local artifacts และห้าม commit

`matrix.json` ใน archive เป็น technical snapshot ก่อน upload จึงยังมี AC3/local commit pending สถานะ upload ปัจจุบันยืนยันจาก receipt ใน Linear ส่วน local commit/patch และ final trail audit ส่งเป็น supplemental evidence แยก ไม่ใช้หลักฐาน technical แทน Budget หรือ owner acceptance

| Member ใน archive | ผลที่รองรับ |
|---|---|
| `checks/pg-focused-fixed.log`, `checks/pg-focused-fixed.receipt.json` | Focused PG108 entries/zero skips/source binding |
| `checks/full-check-database.log`, `checks/full-check-database.receipt.json` | Local full checks/Frontend175+3492/contracts107/build |
| `checks/linux-race.log`, `checks/linux-race.receipt.json`, `checks/linux-race-preflight.json` | Linux race1691 entries/zero skips/owned target/image/toolchain |
| `runtime/preview-fresh-build.log`, `runtime/preview-fresh-build.receipt.json` | No-cache owned production build/verified HTTPS smoke/binding |
| `browser/writer-owner-a-report.json`, `browser/writer-owner-b-report.json`, `browser/writer-run.receipt.json` | Final C exit0, per-TC UTC facts/proof hashes/images/settlement/cleanup |
| `browser/writer-timeline.json`, `browser/owned-cleanup-readback.json`, `browser/quota-after.json`, `matrix.json` | Redacted request timeline, exact owned rows0, quota และ12TC/5AC statuses |
| `browser/root-owner-a-report.json`, `browser/root-owner-b-report.json`, `browser/root-run.receipt.json`, `browser/root-run.log`, `browser/root-timeline.json`, `browser/root-owned-cleanup-readback.json` | Independent fresh-user C และ exact cleanup/source binding;70 records ไม่ใช่70 Test cases |
| `https/root-summary.json`, `https/root-https.log`, `https/root-https.receipt.json` | Independent strict HTTPS128 requests/15 check entries; resource IDs ใน summary เปลี่ยนเป็น aliases |
| `screenshots/` และ `reviews/` | Fresh C viewport/validation/conflict screenshots และ independent source reviews |

Raw credentials/cookies/undo tokens/SQL snapshots/error diagnostics อยู่ private JSON local เท่านั้น ไม่รวมใน public attachment หน้าเอกสารนี้เชื่อม issue ถาวร ไม่ใช้ signed download URL หรือ local artifact link เป็นหลักฐานส่งตรวจ

ข้อจำกัด: Browser plugin ไม่พร้อมใช้ จึงใช้ repository Playwright Browser ใช้ `ignoreHTTPSErrors: true` และแยก strict Node HTTPS CA/SNI/`rejectUnauthorized: true` ก่อน auth รวมกับ verified HTTPS smoke ไม่อ้างว่าทุก browser API request ตรวจ certificate ผ่าน Browser policy นี้ ผล viewport เป็น desktop Chromium emulation ไม่ใช่ physical mobile/iPad/Safari/touch หรือ screen-reader acceptance และไม่ได้ deploy production ภายนอก
