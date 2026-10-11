# REF-02 Edit Transaction recovery state

ผลตรวจ [PAR-211](https://linear.app/parinyadagon/issue/PAR-211) วันที่ 11 ตุลาคม 2026 บน `codex/par-211-edit-recovery` เริ่มจาก `origin/main` ที่ `96795a9` แล้ว rebase บน `829bc7d` ซึ่งรวม PAR-210 ก่อนตรวจรอบสุดท้าย Source ของ Edit ในสอง base เหมือนกัน งานนี้รักษาพฤติกรรมเดิมตาม [PRD CON-02–05](prd-thai.md) และ [Edit workflow](workflows/09-edit-transaction/README.md)

หลักฐานการรันเดิมทั้งหมดใน `docs/product/evidence/ref-02` ได้แก่ JSON และ PNG ย้ายไป attachment `ref-02-run-evidence-complete.zip` ใน [PAR-211](https://linear.app/parinyadagon/issue/PAR-211) แล้ว ลิงก์หลักฐานด้านล่างเปิด issue นี้และระบุชื่อไฟล์ที่ต้องค้นใน archive ผลตรวจเดิมไม่เปลี่ยนและไม่มีการรันตรวจซ้ำในการย้ายนี้

หลักฐานจากการรันใหม่จัดเก็บตาม [กติกาหลักฐานการรัน](../../AGENTS.md#การจัดเก็บหลักฐานการรัน)

## Implementation

[Container](../../apps/frontend/features/transactions/edit/transaction-edit-content.tsx) ใช้ [recovery reducer](../../apps/frontend/features/transactions/edit/edit-recovery.ts) แทน recovery setters เก้าตัว โดยแยก `unloaded`, `ready`, `read-required`, `comparing`, `reading`, `updating`, `saved`, `returning` และ `session-ended` ข้อมูลที่จำเป็นอยู่กับ phase นั้น ส่วน View props derive จาก state

`reading` เก็บ recovery ก่อนอ่านไว้ จึงคืน blocker/latest เดิมเมื่ออ่านล้มเหลว `updating` เก็บสำเนา command ที่ส่งจริง ส่วน `saved` และ `returning` เก็บผลที่ยืนยันแล้วและเปิดเฉพาะ invalidate/navigation retry การแทนค่าจาก latest หลังยืนยันผลบันทึกแล้วคง saved phase

RHF, schema binding, safe field errors, clock, synchronous lock, epoch, abort, session subscription และ navigation ยังเป็นของ Container `confirmReplace` เป็น local UI state และ Server Page คง `key={id}` ไม่เพิ่ม hook, provider, cache หรือ public entrypoint View, API และ generated contracts ไม่เปลี่ยน

Model the Domain และ Type System Discipline ทำให้ phase บังคับข้อมูลที่ใช้จริง Laziness Protocol เลือก module เฉพาะ Edit หนึ่งไฟล์จาก design candidates สามชุด Minimize Reader Load ลด setters ที่ต้องประสานกันเหลือ reducer owner เดียว โดยยังเห็น network/RHF effects ใน Container

Foundational Thinking และ Redesign from First Principles ใช้ sketch สามชุดก่อนเลือก required payload ของแต่ละ phase Subtract Before You Add ลบ recovery setters เดิมเมื่อย้าย caller ครบ Test Behavior, Not Implementation ใช้ Container/View/RHF จริงเป็น pin ส่วน Prove It Works ใช้ production browser กับฐานข้อมูลจริง Sequence Work into Verifiable Units ตรวจ baseline ก่อนย้ายและรวม production/tests/docs ใน logical change เดียว

## Test cases ของ issue

| ข้อ | ผลและหลักฐาน |
|---|---|
| Success เพิ่ม version และกลับตาม returnTo | ผ่าน focused tests ตรวจ command/version, invalidate/replace/refresh และ final browser ตรวจ persisted version/query จริง |
| Validation เก็บ draft และ map field errors | ผ่าน component tests ตรวจ local invalid amount/focus, HTTP 422, safe message/request ID และ draft เดิม |
| 409 แสดง latest โดยไม่ทับ draft หรือ auto-submit | ผ่าน component tests ตรวจ comparison, confirmation/cancel, explicit replacement และ mutation count; final browser ใช้ real conflicting PATCH |
| Response สูญหายอ่านล่าสุดก่อน explicit retry | ผ่าน tests ตรวจ read failure/unchanged version/matching result/newer draft และไม่ auto-submit; final browser ตัดเฉพาะ response หลัง Go API commit |
| Save สำเร็จแต่ invalidate ล้มเหลว retry โดยไม่ mutation ซ้ำ | ผ่าน component tests รวม accepted-latest comparison; final browser ตอบ 503 ให้ Server Action ครั้งแรก ตรวจ PATCH 1 ครั้ง, invalidation 2 ครั้ง และ persisted version 2 / amountMinor 250 |
| Session reset/route change/late response ไม่คืน state เก่า | ผ่าน keyed-remount tests ตรวจ abort และ late read/update; session reset ตรวจ late success/rejection และ pending invalidation resolve/reject โดยไม่มี navigation/private state กลับมา |

[Content tests](../../apps/frontend/features/transactions/edit/transaction-edit-content.test.tsx) เพิ่มก่อน refactor และรันชุดเดียวกันกับ source เดิมจาก `git show HEAD:...` ผลรวมกับ schema suite ผ่าน **43/43** หลัง refactor ผ่าน **43/43** Temporary baseline source/test ถูกลบหลังตรวจ ไม่อยู่ใน commit

## Checks และการใช้งานจริง

คำสั่งรันจาก `apps/frontend` ตาม [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md)

| Check | ผล |
|---|---|
| Focused Content/schema Vitest | ผ่าน 2 files / 43 tests ก่อนและหลัง refactor |
| Focused ESLint ของ production/tests ที่แก้ | ผ่าน zero warnings |
| `corepack pnpm test --maxWorkers=2` และ runtime replay ด้านล่าง | Final phases ผ่าน 83 files / 760 tests: static 175/4 และ runtime 585/79 ไม่มี fail/skip; full รอบแรกไม่ผ่านตามบันทึกด้านล่าง |
| `corepack pnpm lint` | ผ่าน zero warnings รวม typed deprecation และ package gate |
| `corepack pnpm typecheck` | ผ่าน route typegen และ TypeScript |
| `corepack pnpm build` | ผ่าน production build จาก implementation หลัง rebase; มี standalone server |
| [Browser recovery scenario](../../apps/frontend/test/e2e/edit-recovery.spec.ts) | รอบเก็บหลักฐานผ่าน 1 scenario / 15.4 วินาที โดยเปิด PAR211_E2E=1 ไม่มี skip; baseline และรอบ readiness ก็ผ่าน |
| Markdown links และ `git diff HEAD --check` | ผ่าน relative targets 205 จุด และ whitespace check |

Static phases ที่ผ่านแล้วไม่เปลี่ยน รัน runtime phase เดิมซ้ำเมื่อ lint/typecheck/build จบ โดยไม่เปลี่ยน assertions, timeouts หรือ configuration:

```powershell
corepack pnpm exec vitest run --exclude 'test/feature-boundaries.test.ts' --exclude 'test/runtime-boundaries.test.ts' --exclude 'test/deprecated-gates.test.ts' --exclude 'test/named-object-types.test.ts' --maxWorkers=2
```

Browser ใช้ Chromium ที่ `https://dev.finance-tracker.localhost` กับ Next.js standalone จาก worktree นี้ที่ `127.0.0.1:3100` `E2E_WEB_OVERRIDE` ส่งเฉพาะ Web/RSC/Server Action requests ไป standalone ส่วน `/api/` ใช้ Dev Go API และ PostgreSQL จริง Server reads ใช้ `API_INTERNAL_URL=http://127.0.0.1:8080` ไม่ rebuild หรือเปลี่ยน Preview ของงานอื่น

```powershell
$env:PAR211_E2E='1'
$env:E2E_BASE_URL='https://dev.finance-tracker.localhost'
$env:E2E_WEB_OVERRIDE='http://127.0.0.1:3100'
corepack pnpm exec playwright test test/e2e/edit-recovery.spec.ts --workers=1 --output=test-results/par-211-evidence --reporter=list,json
```

Scenario สร้าง test user/account ของตนเอง ใช้ fixture เดิมตรวจ Light/Dark ที่ 320×568, 390×844, 768×1024 และ 1440×900 รวม keyboard validation, overflow, calendar focus, conflict และ committed response loss จากนั้นตรวจ saved refresh failure/retry, persisted detail และ uncaught page errors การตอบ 503 และการตัด response เป็น fault injection ที่ test boundary

Final browser ใช้ build ID `2bH2vhD7mF5GEv52G8ncV` จาก source หลัง rebase มี source/server hashes ใน `.audit/par-211-final-artifact.json` และ startup log ของ standalone port 3100 ภาพ `saved-refresh-failure.png` แสดง draft 2.50, fields/submit ที่ disabled และปุ่ม retry; `saved-refresh-recovered.png` เป็น list หลัง retry ภาพ Light/Dark แปดภาพจากสี่ขนาดหน้าจอตรวจ keyboard/focus และ clipping อัตโนมัติ อ่านภาพ saved failure และ Dark 320 ด้วยตาแล้ว

[Browser evidence JSON ใน `browser.json`](https://linear.app/parinyadagon/issue/PAR-211) คัดจาก `ref02-redacted-evidence` attachment ของ run ที่ผ่าน มี allowlist เฉพาะ timestamp, fixture completion, draft, counts, persisted version/amount, return path และ page error count ไม่มี user ID, cookie, CSRF, password, command หรือ raw response ภาพ main จาก run เดียวกันแสดง [saved refresh failure ใน `saved-refresh-failure.png`](https://linear.app/parinyadagon/issue/PAR-211) และ [list หลัง retry ใน `saved-refresh-recovered.png`](https://linear.app/parinyadagon/issue/PAR-211)

Browser plugin ไม่อยู่ใน skills ของ session จึงใช้ Playwright ที่ repository มีอยู่ Baseline Preview ไม่ผ่านขั้นสร้าง test user เพราะ HTTP 429 จึงเปลี่ยนไป Dev โดยไม่ reset quota/ข้อมูลเดิม ไม่ถือ Preview รอบนั้นเป็น Edit regression รอบ lint ที่รันพร้อม static probes หยุดด้วย ENOENT ของไฟล์ชั่วคราว แล้วรันใหม่หลัง probes จบผ่านโดยไม่แก้ source Package gate แสดง known exception ของ ESLint 9.39.5 ตาม policy เดิม ไม่เพิ่มข้อยกเว้น

ในรอบตรวจเดิม Local logs เก็บที่ `.audit/par-211-*.log` และ screenshots/traces เก็บที่ ignored `apps/frontend/test-results/par-211-*` Component tests ใช้ injected promises ควบคุม error/race paths ไม่อ้างว่าเป็น full-stack mutation ทุกกรณี

Runtime รอบแรกไม่ผ่านสอง timeout 5 วินาทีและหนึ่ง amount assertion ใน Income suite รัน Income suite เดิมแยกผ่าน 14/14 และ runtime ทั้งชุดผ่าน 585/585 โดยไม่แก้ source/assertions/timeouts ไม่สรุปสาเหตุจากผลนี้เพียงอย่างเดียว Browser implementation รอบแรกผ่าน fixture หลักแต่ฟอร์มกรณีเพิ่มมี invalid amount `1.002.50` จึงไม่ถึง mutation อาการชี้ให้ตรวจ readiness ของ bindings หลัง navigation แก้ harness ให้รอผล same-version read ผ่าน UI และตรวจค่า `2.50` ก่อน submit แล้วรันผ่าน Typecheck และ ESLint ของ spec ผ่านหลังปรับ รอบ lint ที่เรียกจาก root ผ่าน `pnpm --dir` ถูก package-manager version gate ปฏิเสธก่อน ESLint จึงใช้ Frontend cwd ตาม README แล้วผ่าน ไม่เปลี่ยน package-manager version

## เกณฑ์ตรวจรับ

| เกณฑ์ | ผล |
|---|---|
| Scope พร้อม behavior tests ที่จับ regression | ผ่าน component/schema ก่อนและหลัง refactor และ final browser จาก production build |
| หนึ่ง PR รวม implementation/tests/docs | ครบใน change เดิม รวม browser evidence; ปัจจุบันหลักฐานเดิมจาก `docs/product/evidence/ref-02` ทั้งหมดอยู่ใน attachment ของ PAR-211; generated output ไม่ได้รับผล |
| Checks ตรง scope และผลผ่าน/ไม่ผ่าน/ข้ามพร้อมหลักฐาน | ผ่าน local checks ตามตาราง พร้อมบันทึกรอบไม่ผ่านและ suites ที่ไม่ได้รัน |
| Owner review ยืนยันผล/limitations ก่อนปิด Task | **รอเจ้าของตรวจรับ** Automated และ independent review ไม่แทนคำยืนยันเจ้าของ |

Independent correctness และ comment reviews ใช้ reviewer แยกจาก implementer โดยใช้ `gpt-6.1-sol` โมเดลเดียวกันตาม AGENTS.md ไม่พบ introduced must-fix หรือ suppressions ใหม่ Final diff เทียบ main ที่ `829bc7d` ไม่มี PAR-210 deletions ตกค้าง Decision trail และรายละเอียด same-model review อยู่ใน `.audit/par-211.tsv`, `.audit/par-211-final-review.md` และ `.audit/par-211-comment-review.md`

PAR-211 ไม่มี comments หรือ blocking/related relations เพิ่มเติมตอนอ่าน ตรวจ description/comments ของ parent PAR-202 และ PAR-201 ที่ parent เชื่อมไว้แล้ว PAR-202 กำหนดหนึ่ง PR ต่อ task และไม่เพิ่ม dependency ของ Edit กับ REF-01/REF-03

## ข้อจำกัด

ยังไม่ได้รัน owner manual acceptance, Safari/อุปกรณ์จริง, full enabled/disabled Auth browser suites, Backend regression/database checks หรือ full infrastructure check ในรอบนี้ Backend/generated DTOs ไม่เปลี่ยนจึงเลือก Frontend checks กับ real Edit browser ตาม scope ไม่อ้างว่า parent PAR-202 หรือ milestone FT-15 ผ่านแล้ว และหยุดก่อน merge ตามคำสั่งเจ้าของ
