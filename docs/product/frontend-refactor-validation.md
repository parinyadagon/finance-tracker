# Frontend Refactor — PAR-182

งานชุดนี้จัดโครงสร้างและแยก Container/Presentational ของ Frontend ที่มี implementation แล้วตาม [Frontend Architecture](../architecture/frontend-architecture.md) โดยรักษา requirements ใน [PRD](prd-thai.md), API contracts และ state owner/lifetime เดิม ไม่มี feature ใหม่หรือ Backend/database/generated DTO change

## ลำดับส่งมอบ

[PAR-183 — Transactions](https://linear.app/parinyadagon/issue/PAR-183) → [PAR-184 — Accounts API/Dashboard](https://linear.app/parinyadagon/issue/PAR-184) → [PAR-185 — Onboarding](https://linear.app/parinyadagon/issue/PAR-185) → [PAR-186 — Auth](https://linear.app/parinyadagon/issue/PAR-186) → [PAR-187 — Accounts](https://linear.app/parinyadagon/issue/PAR-187) → [PAR-188 — ตรวจรวม](https://linear.app/parinyadagon/issue/PAR-188)

แต่ละงานผ่าน implementation → tests/checks → subagent review แบบอ่านอย่างเดียว → แก้ findings/ตรวจซ้ำ → atomic commit ก่อนเริ่มงานถัดไป Commit SHA และ review receipts บันทึกใน Linear ของแต่ละ issue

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

## หลักฐานและสถานะตรวจรับ

Logs/receipts ของแต่ละ revision อยู่ใน ignored `apps/frontend/test-results/fe-refactor/` ไม่ commit screenshots, traces, sessions หรือ credentials และไม่ใช้ผลเก่าแทน revision ใหม่ งานเดิม `TDG.md` อยู่นอกขอบเขตและไม่ stage

ยังไม่ได้ตรวจรวม HTTPS ของ refactor หรือรับผลตรวจจากเจ้าของ การ commit หรือ automated checks ไม่แทน owner acceptance; [PAR-182](https://linear.app/parinyadagon/issue/PAR-182) ต้องรอเจ้าของตรวจรับผลรวมก่อน Done ตาม [AGENTS.md](../../AGENTS.md) และ [FT-12 / PAR-127](https://linear.app/parinyadagon/issue/PAR-127) ยังคงรอ parent ทั้งชุด
