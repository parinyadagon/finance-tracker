# Frontend Refactor — PAR-182

งานชุดนี้จัดโครงสร้างและแยก Container/Presentational ของ Frontend ที่มี implementation แล้วตาม [Frontend Architecture](../architecture/frontend-architecture.md) โดยรักษา requirements ใน [PRD](prd-thai.md), API contracts และ state owner/lifetime เดิม ไม่มี feature ใหม่หรือ Backend/database/generated DTO change

## ลำดับส่งมอบ

[PAR-183 — Transactions](https://linear.app/parinyadagon/issue/PAR-183) → [PAR-184 — Accounts API/Dashboard](https://linear.app/parinyadagon/issue/PAR-184) → [PAR-185 — Onboarding](https://linear.app/parinyadagon/issue/PAR-185) → [PAR-186 — Auth](https://linear.app/parinyadagon/issue/PAR-186) → [PAR-187 — Accounts](https://linear.app/parinyadagon/issue/PAR-187) → [PAR-188 — ตรวจรวม](https://linear.app/parinyadagon/issue/PAR-188)

แต่ละงานผ่าน implementation → tests/checks → subagent review แบบอ่านอย่างเดียว → แก้ findings/ตรวจซ้ำ → atomic commit ก่อนเริ่มงานถัดไป Commit SHA และ review receipts บันทึกใน Linear ของแต่ละ issue

| Issue | Local commit | Focused tests หลังแก้ findings |
|---|---|---|
| PAR-183 | `b12cb2f` | 98/98, 20 files |
| PAR-184 | `dc80bc5` | 85/85, 12 files |
| PAR-185 | `468d8c9` | 42/42, 5 files |
| PAR-186 | `3793312` | 103/103, 20 files |
| PAR-187 | `c578db7` | 26/26, 4 files |

ทุก revision ในตารางผ่าน lint/build/TypeScript หลัง build และ read-only subagent review โดยไม่มี defect ค้างก่อน commit ทั้งหมดอยู่ใน branch `codex/par-182-frontend-refactor`; PAR-188 บันทึก commit SHA ใน Linear เพื่อไม่อ้าง SHA ของ commit ที่กำลังสร้างจากภายในตัวมันเอง

## Baseline — 4 ตุลาคม 2026

ตรวจจาก `main@1bc8b8864f89a016121da9cf8eb8e0ba0e036b2a` ก่อนย้าย source:

| Check | ผล |
|---|---|
| `corepack pnpm test --maxWorkers=1 --reporter=dot` | ผ่าน 322/322 tests ใน 57 files, 299.45s |
| `corepack pnpm lint` | ผ่าน |
| `corepack pnpm build` | ผ่าน, 59.54s |
| `corepack pnpm exec tsc --noEmit` | ผ่าน หลัง build |

คำสั่ง Frontend รันจาก `apps/frontend` ตาม [Frontend README](../../apps/frontend/README.md) ส่วน HTTPS Preview ใช้ [คู่มือ infrastructure](../../infra/README.md) รัน checks ที่ใช้ทรัพยากรมากตามลำดับเพื่อให้ผล tests ประเมินได้

## PAR-183 — Transactions

ย้าย modules/tests เป็น `income/`, `expense/`, `recent/`, `api/`, `model/`, `components/`; แยก exact amount/Asia-Bangkok helpers และเปลี่ยนชื่อ shared failure classifier โดยไม่เปลี่ยน implementation ของ protocol หรือ markup Providers ยัง compose ใต้ authenticated layout และ routes ใช้ public server entrypoint เดิม

ตรวจ working tree เทียบ baseline `1bc8b88`: focused tests `features/transactions app/income-route.test.tsx app/transactions-route.test.tsx lib/api/browser.test.ts` ผ่าน 98/98 ใน 20 files; lint, production build และ TypeScript หลัง build ผ่านทั้งหมด ตรวจ relative links ที่ได้รับผล 186 links ผ่าน Subagent review และ commit receipt บันทึกใน Linear หลังตรวจเสร็จ ส่วน HTTPS ตรวจใน PAR-188

## PAR-184 — Accounts API/Dashboard

รวม Accounts adapters ใน `api/`, เปิด browser API/schema/types ผ่าน client entrypoint และให้ routes/layouts อ่าน Accounts ผ่าน server entrypoint โดยตรง Dashboard/tests ย้ายไป Reporting พร้อม server entrypoint โดยคง presentation เดิม เพิ่ม Dashboard route regressions สำหรับ account read ต่อ render, safe failures/401 และ unexpected errors

ตรวจ working tree เทียบ `b12cb2f`: Accounts/Onboarding/Reporting และ route gates/Accounts/Dashboard/Auth routes ผ่าน 85/85 tests ใน 12 files; lint, production build และ TypeScript หลัง build ผ่านทั้งหมด Relative links ที่ได้รับผล 116 links ผ่าน Review/commit receipt อยู่ใน Linear; HTTPS รวมอยู่ใน PAR-188

## PAR-185 — Onboarding

คง preparation/RHF/schema/submit/error mapping/focus/recovery ใน OnboardingPageContent และเพิ่ม OnboardingFormView ที่รับ fields/errors/status/callbacks; markup/labels/styles และ full-document navigation เดิม Controlled fields ใช้ useController ใน Container โดย form owner/defaultValues เดิมไม่เปลี่ยน

รอบแรก Onboarding และ route gates ผ่าน 41/41 tests/checks แต่ review พบว่าลำดับ RHF registration ทำให้ focus ชื่อถูกวันที่ทับเมื่อทั้งสองผิดพร้อมกัน Regression test ยืนยัน failure ก่อนแก้ จากนั้นคืนลำดับ register ของ name/openingBalance ก่อน controlled fields และตรวจ revision ใหม่เทียบ `dc80bc5`: ผ่าน 42/42 tests ใน 5 files รวม case ใหม่; lint/build/TypeScript หลัง build ผ่านทั้งหมด ครอบคลุม StrictMode preparation, validation/focus, uncertain draft/status-read failure และอ่านบัญชีก่อน retry Relative links ที่ได้รับผล 107 links ผ่าน Review/commit receipt อยู่ใน Linear; HTTPS รวมอยู่ใน PAR-188

## PAR-186 — Auth

แยก Login/Sign Up Form Views, LogoutView, SettingsView และ ChangePasswordView สำหรับ trigger/failure/Dialog composition โดยคง RHF/validation/mutation/session reset/navigation และ refs/password binding/recovery ใน Containers โฟลเดอร์และ public component names เดิมไม่เปลี่ยน เปิด input types จาก schema ให้ Views ใช้แบบ type-only

รอบแรก tests ผ่าน 103/103 แต่ lint ไม่ผ่าน react-hooks/refs เมื่อรวม dialog refs กับสถานะใน object เดียว แก้ส่ง props แต่ละตัวและตรวจ revision ใหม่เทียบ `468d8c9`: Auth/routes/browser session transport ผ่าน 103/103 tests ใน 20 files; lint/build/TypeScript หลัง build ผ่านทั้งหมด Relative links ที่ได้รับผล 107 links ผ่าน Review/commit receipt อยู่ใน Linear; HTTPS รวมอยู่ใน PAR-188

## PAR-187 — Accounts Page

แยก AccountsPageView สำหรับรายการ/status และ dialog slots; Container คง reads/selection/RHF/mutation/conflict/dirty-draft/status-read recovery และประกอบ AccountFormDialog/AccountDraftConfirmation เดิมพร้อม bindings/refs/callbacks

รอบแรก tests หยุดที่ JSX syntax error ระหว่างแยก slots แก้แล้วตรวจ working tree ใหม่เทียบ `3793312`: Accounts และ route ผ่าน 26/26 tests ใน 4 files; lint/build/TypeScript หลัง build ผ่านทั้งหมด ครอบคลุม create/update, delayed errors/focus, version conflict, draft close/reopen/discard, unknown outcome/pending และ used-account guards Relative links ที่ได้รับผล 109 links ผ่าน Review/commit receipt อยู่ใน Linear; HTTPS ownership รวมอยู่ใน PAR-188

## PAR-188 — Boundaries และตรวจรวม

ESLint ตรวจ public entrypoints, shared layers, cross-directory aliases, client directives และ API/RHF/schema value imports ของ Views ทั้ง static imports/exports และ literal dynamic imports โดยคง type-only bindings/contracts และใช้ Next.js build ร่วมกับ lint; computed imports/transitive dependencies ยังต้อง review และตรวจ runtime ตาม [architecture](../architecture/frontend-architecture.md#โครงสร้างที่มี-implementation-หลัง-par-182) เพิ่ม tests ของ config จริงโดยไม่ลด assertions เดิม ปรับ aliases ของ public exports, test imports/mocks และ shared contract helper ที่ข้าม directory

ตรวจจาก working tree ต่อ `c578db7` บน branch เดิม ผลแต่ละ check และ read-only review receipt บันทึกใน Linear ของ PAR-188 หลังตรวจเสร็จ

รอบ Full Frontend แรกผ่าน 351/352 ใน 60 files แต่ test remembered Expense categories อ่าน options แบบ synchronous ก่อน popup พร้อม แก้ใช้ `findAllByRole` รอ accessible options โดยคงลำดับและ assertions เดิม แล้วตรวจ full revision ใหม่ ผลอยู่ใน receipt รอบสุดท้าย ไม่ใช้ 351 tests ที่ผ่านเป็นหลักฐานของ revision ที่แก้

รอบถัดมา full tests ผ่าน 352/352 แต่ lint พบ plugin scope ไม่ครอบคลุม generated files ย้าย plugin registration ไป config scope กลาง และเพิ่ม generated-boundary regression cases; focused boundary tests ของ revision นี้ผ่าน 28/28 ก่อนตรวจ full/lint/build/TypeScript อีกครั้ง

| Check รอบสุดท้าย (`par188-final`) | ผล |
|---|---|
| `corepack pnpm test --maxWorkers=1 --reporter=dot` | ผ่าน 354/354 tests ใน 60 files, 248.74s รวม boundary cases 28 ข้อ |
| `corepack pnpm lint` | ผ่าน |
| `corepack pnpm build` | ผ่าน, 48.68s |
| `corepack pnpm exec tsc --noEmit` | ผ่าน หลัง build |
| Relative links ใน Markdown ที่แก้/รายงาน | ผ่าน 134 targets; Markdown headings/tables/code fences และ diff ตรวจแบบ manual |

จำนวน tests เพิ่มจาก baseline 322 เป็น 354 จาก Dashboard route regressions 3 ข้อ, Onboarding focus regression 1 ข้อ และ boundary cases 28 ข้อ ส่วน shared helper tests ย้ายโดยคง assertions และจำนวน cases เดิม Logs/command exit codes อยู่ใน ignored `par188-final*.log`/`par188-final.json`; review receipt และ commit SHA อยู่ใน Linear

### HTTPS Preview — 4 ตุลาคม 2026

ใช้ `infra/app.sh preview` rebuild/start ตาม [คู่มือ infrastructure](../../infra/README.md) ด้วย configuration เดิม ไม่ reset volume/data หรือ rate-limit counters ไม่หมุน HMAC secrets จากนั้น `infra/app.sh smoke --mode preview` ผ่าน TLS, Web/static asset, liveness/readiness 200, routing และ error envelope

Preview build ใช้ working tree ต่อ `c578db7` หลังปรับ public-export aliases แล้ว การแก้หลัง rebuild มีเฉพาะ ESLint config, boundary/component tests และเอกสาร ไม่มี runtime UI/API source เปลี่ยน ผล production build/TypeScript รอบสุดท้ายตรวจ working tree ที่จะ commit แยกจาก Preview image นี้

`corepack pnpm test:e2e --workers=1 --output=test-results/fe-refactor-e2e` ใน enabled Sign Up mode: **18 ผ่าน, 1 ไม่ผ่าน, 1 ข้าม** (disabled Sign Up ตาม mode), 4.1 นาที Scenario รวมชน timeout 180 วินาทีระหว่างตรวจ established-account ownership ตอนท้าย; trace ยืนยัน steps Auth/Onboarding/Accounts/Password Change/session reset/Income/Expense/recent และ responsive stress presentation ก่อนหน้านั้นจบโดยไม่มี error HTTP 429 อยู่ในขั้นทดสอบ rate limits ตาม fixture ไม่ retry suite ทั้งชุดจนเพิ่ม Sign Up attempts

ตรวจ recent/recent stress presentation และ ownership/Expense isolation ด้วย fixtures เดิมผ่าน temporary continuation harness ที่ใช้ sessions สองเจ้าของจาก trace เดิม: **1/1 ผ่าน**, 26.7 วินาที ตรวจ owner-scoped Dashboard/Accounts ทั้ง reload, cross-owner PATCH safe 404 และ invalid/foreign Expense references safe 422 โดย snapshots ของทั้งสองเจ้าของไม่เปลี่ยน ไม่สมัคร/login หรือสร้างรายการเพิ่ม Harness และ storage states อยู่นอก commit; นำ temporary TypeScript harness ออกจาก compiler scope และลบ extracted session files หลังตรวจ ไม่ถือผล continuation เป็นผลผ่านของ suite ที่ timeout

Automated Chromium ตรวจ Light/Dark/System, viewports 320×568, 390×844, 768×1024, 1024×768 และ 1440×900 พร้อม keyboard/focus/labels/overflow/dock clearance ตาม fixtures เดิม เปิดดูตัวอย่าง screenshots ด้วยตนเองของ Onboarding calendar 320px, Accounts Dialog dark 320px และ Income select dark 1440px ไม่พบ horizontal overflow ในตัวอย่างเหล่านี้ ยังไม่ได้ตรวจ Safari/WebKit, อุปกรณ์จริง, browser zoom, Linux CI/race/database integration หรือ disabled Sign Up mode ในรอบ refactor; owner acceptance ยังรอเจ้าของ

### ขอบเขตการตรวจรับของเจ้าของ ณ ส่ง local commits

- [ ] ทดลอง Auth/Onboarding/Accounts/Income/Expense/recent/Settings บน HTTPS Preview
- [ ] ยืนยัน field focus, draft/retry/conflict และ intent เมื่อเปลี่ยนหน้า
- [ ] ยืนยัน responsive/keyboard/focus บนอุปกรณ์ที่เจ้าของใช้จริง
- [ ] ยืนยันผลรวมใน PAR-182 ก่อน Done; FT-12 ยังคงรอ parent

## หลักฐานและสถานะตรวจรับ

Logs/receipts ของแต่ละ revision อยู่ใน ignored `apps/frontend/test-results/fe-refactor/` ไม่ commit screenshots, traces, sessions หรือ credentials และไม่ใช้ผลเก่าแทน revision ใหม่ งานเดิม `TDG.md` อยู่นอกขอบเขตและไม่ stage

ณ ส่ง local commits ตรวจ critical HTTPS fixtures แล้วตามผลและข้อจำกัดข้างต้น ยังไม่ได้รับผลตรวจจากเจ้าของ การ commit หรือ automated checks ไม่แทน owner acceptance; [PAR-182](https://linear.app/parinyadagon/issue/PAR-182) ต้องรอเจ้าของตรวจรับผลรวมก่อน Done ตาม [AGENTS.md](../../AGENTS.md) และ [FT-12 / PAR-127](https://linear.app/parinyadagon/issue/PAR-127) ยังรอ parent ทั้งชุด ไม่มี push, PR หรือ production deploy ในรอบ local

## การยืนยันของเจ้าของ — 4 ตุลาคม 2026

หลังอ่านผลส่งมอบ เจ้าของยืนยันในแชตว่า “ok PR and squash and merge และจบงานได้” จึงอนุมัติสร้าง PR, squash merge และปิด PAR-188/parent PAR-182 เมื่อ GitHub checks และ review gates ครบ คำยืนยันนี้เป็น owner acceptance ของผลส่งมอบ ไม่ใช่หลักฐานเพิ่มว่าตรวจ Safari/อุปกรณ์จริง/browser zoom แล้ว ข้อจำกัดและผล local E2E ที่ timeout ข้างต้นยังคงตามจริง

หลักฐาน PR, CI, merge SHA และสถานะปิดงานจะบันทึกใน Linear หลังตรวจ merged state แล้ว ไม่มี production deployment ในขอบเขตที่อนุมัติ
