# BE-R05 — Backend refactor regression และตรวจรับผลรวม

งาน: [PAR-200](https://linear.app/parinyadagon/issue/PAR-200) · Parent: [PAR-195](https://linear.app/parinyadagon/issue/PAR-195) · วันที่: 7 ตุลาคม 2026

Branch `codex/par-200-backend-regression-validation` ต่อจาก R04 `a32cf5c` รวม R01 `ed98ea0`, R02 `cc591b3` และ R03 `51ee2e2` งานนี้ตรวจ implementation ที่มีอยู่ตาม [PRD](prd-thai.md), [Backend README](../../apps/backend/README.md), [Backend Architecture](../architecture/backend-architecture.md) และ [Local Development](../../infra/README.md) ไม่เพิ่ม product feature, schema, dependency หรือ API fields และรักษา `TDG.md` เดิมนอก commit

## ขอบเขตและ fixture

ใช้ [Auth browser suite](../../apps/frontend/test/e2e/sign-up.spec.ts) เดิม ซึ่งใช้สองผู้ใช้ร่วมกันสำหรับ Auth/Onboarding/Accounts, Income/Expense, ownership, response-loss/replay, list และ edit; ไม่สมัครเพิ่มต่อ scenario รายละเอียด matrix และ cleanup ของ SQL fixtures อยู่ใน [FT-12 validation](ft-12-validation.md) และ [FT-13 validation](ft-13-validation.md)

เพิ่ม [Backend refactor fixture](../../apps/frontend/test/e2e/backend-refactor-validation-fixture.ts) โดยใช้ `FT13_E2E_DATABASE_FIXTURES=1` และ `FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend` บน exact local HTTPS Preview ตาม guards เดิม อ่าน database/schema identity และ session ของ Auth suite เท่านั้น ไม่มี SQL mutation ใหม่ เปรียบเทียบ cookie expiry ของ Sign Up, Login rotation และ session หลัง Change Password/Login กับ `floor(extract(epoch FROM expires_at))` ของ persisted session โดย hash token ก่อน query และไม่แนบ token/hash/credentials ใน evidence

Live decoder matrix ส่ง empty/malformed/non-object/unknown/trailing JSON และ bodies เกิน 16 KiB จาก field, trailing whitespace และ trailing JSON ให้ทั้ง Sign Up/Login/Change Password รวม 36 requests: HTTP 400/413, error envelope/fieldErrors/request ID และ cookie เดิมคงอยู่ Sign Up ใช้ anonymous context เพื่อผ่าน current-session guard โดยไม่สร้างผู้ใช้ใหม่ ขอบเขตต่ำกว่า/เท่ากับ limit, business validation, precondition precedence และ invalid body ไม่ถึง use case ตรวจด้วย Auth HTTP tests; ไม่อ้างว่า browser สังเกต use-case call count ภายใน server

อ่าน structured API logs จาก Preview container ตาม project/service labels เทียบ request ID/status ของ matrix และ Transaction GET success/GET not-found/PATCH bad-request กับ `/api/transactions/:id` รวม 39 responses; duration ไม่ติดลบ, fields มีเฉพาะ allowlist และไม่มี marker จาก body/query/client request ID, raw session token หรือ UUID จริง การตรวจ GET/PATCH success/conflict/guards/fallback ครบใช้ Platform/Ledger HTTP regressions ของ R04 ร่วมกับ UI suite

## คำสั่ง

จาก root รัน lifecycle ให้จบก่อนเริ่ม browser; ไม่ restart Caddy/API ระหว่าง suite:

```bash
bash infra/app.sh check --database
bash infra/app.sh preview
bash infra/app.sh smoke --mode preview
```

จาก `apps/frontend`:

```bash
corepack pnpm exec tsc --noEmit
corepack pnpm exec eslint test/e2e/backend-refactor-validation-fixture.ts test/e2e/sign-up.spec.ts
SIGNUP_E2E_MODE=enabled \
FT12_E2E_DATABASE_FIXTURES=1 FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT13_E2E_DATABASE_FIXTURES=1 FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend \
corepack pnpm test:e2e --workers=1 --output=test-results/par-200-browser
```

รอบ disabled ตั้ง `AUTH_SIGNUP_ENABLED=false` ชั่วคราวเฉพาะ `api-preview` ด้วย Compose command ใน [คู่มือ infrastructure](../../infra/README.md) แล้วจาก `apps/frontend` รัน:

```bash
SIGNUP_E2E_MODE=disabled corepack pnpm test:e2e --workers=1 --grep 'disabled public Sign Up' --output=test-results/par-200-disabled
```

คืน `api-preview` ด้วย `docker compose --project-name finance-tracker-backend --file infra/compose.yaml --env-file infra/.env.local --profile preview up -d --no-deps --wait api-preview` จาก root โดยไม่มี environment override แล้วรัน smoke ซ้ำ

## ผล checks และหลักฐาน

| Check | ผลจริง |
|---|---|
| `bash infra/app.sh check --database` | ผ่าน exit 0 ในรอบแรก: production Bash syntax, Go formatting/vet/tests/API+migrator builds, Dev PostgreSQL integration และ generated contract drift; Frontend **455/455 tests ใน 73 files** (329.87 วินาที), ESLint และ Next.js TypeScript/production standalone build |
| Fixture TypeScript / lint | ผ่าน `corepack pnpm exec tsc --noEmit` และ scoped ESLint ของ fixture/Auth suite หลังแก้ไฟล์ |
| Preview / HTTPS smoke | ผ่าน Docker production/standalone build, provisioning/migrations และ healthy API/Web/PostgreSQL; smoke ผ่าน verified TLS/Web asset/health/readiness/routing/error envelope |
| Enabled browser suite พร้อม FT-12/FT-13 SQL opt-ins | ผ่าน **26 scenarios** ใน 7.0 นาที ข้าม disabled-Sign Up 1 scenario ตาม mode; Auth/Onboarding/Accounts, Income/Expense/replay/ownership, recent/list, edit conflict/recovery, live decoder/log checks และ System Status/CSP/headers ผ่าน |
| บันทึก JSON evidence หลังปรับ artifact output | ผ่าน **1 scoped scenario** ใน 9.7 วินาที ใช้ Login ของ identity เดิม ไม่สมัครใหม่; ตรวจ fixture ซ้ำและยืนยัน JSON file/attachment มีอยู่จริง Temporary harness/config ถูกนำออกหลังตรวจ |
| Disabled Sign Up / คืน configuration | ผ่าน **1 scenario** ใน 5.1 วินาที: disabled UI และ guard ให้ 403 `SIGNUP_DISABLED` ทั้ง valid/non-object/oversized bodies ก่อน decoder; คืน API configuration เดิมแล้ว healthy และ HTTPS smoke ผ่านซ้ำ |

`check --database` ใช้ Dev database environment ที่ entrypoint เตรียมให้ ได้แก่ `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE=finance_dev` โดยไม่แนบ credentials PostgreSQL suites ใช้ isolated schemas/runtime grants เดิม ไม่ใช้ผล unit แทน PostgreSQL migrations รอบนี้เป็น no-op มี 4 Go packages ที่ไม่มี test files ซึ่งแยกจาก test ที่ถูกข้าม

Preview รอบ browser ใช้ temporary random `PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET` ผ่าน environment เพื่อแยก rate-limit keys จากรอบเดิม ไม่แก้ `infra/.env.local` ไม่ลบ users/sessions/counters เดิม ส่วน scoped disabled ใช้ `AUTH_SIGNUP_ENABLED=false` ชั่วคราวกับ API container แล้วคืน configuration จากไฟล์เดิมและตรวจ health/smoke

Logs อยู่ใต้ `infra/.state/`: `par-200-check-first.log`, `par-200-preview.log`, `par-200-smoke.log`, `par-200-browser-first.log`, `par-200-artifact.log`, `par-200-disabled.log`, `par-200-restore.log` และ `par-200-smoke-restored.log` Screenshots อยู่ใต้ `apps/frontend/test-results/par-200-browser/` และ `par-200-disabled/`; JSON evidence อยู่ใต้ `par-200-artifact/` ซึ่ง Git ignore มีเฉพาะผลเทียบ expiry, จำนวน invalid bodies, request ID, route template และ status ไม่แนบ session/credentials

รอบ enabled ผ่านก่อนปรับ body attachment ให้บันทึกเป็นไฟล์ JSON เพราะ list reporter ไม่เก็บ body attachment ไว้เป็นไฟล์ให้ตรวจย้อนหลัง หลังปรับตรวจ fixture ซ้ำตาม scoped scenario ด้านบน ไม่เปลี่ยน production code หรือ assertions เพื่อทำให้ tests ผ่าน ภาพ Onboarding Light 320×568 และ Edit Dark 1440×900 ตรวจด้วยตาเพิ่มเติม: fields/labels/focus อ่านได้, warning ยอดติดลบมีอยู่ และ save ไม่ทับ dock

## หลักฐานตามชั้นและข้อจำกัด

| พฤติกรรม | หลักฐานรอบ R05 |
|---|---|
| Owner lock, account version/rollback, Income/Expense idempotency และ Transaction atomicity | Go application/PostgreSQL/API suites ใน `check --database`; browser ใช้สอง owners/concurrent contexts และ SQL snapshot cleanup ตาม fixture เดิม |
| Session absolute/idle expiry, touch interval, revocation และ commit failure | Auth application/PostgreSQL/API tests กับ Dev database จริง; browser ยืนยัน rotation/Logout/password change และ persisted cookie expiry ไม่จำลองว่าเจ้าของใช้งานครบ 30 วัน |
| Invalid body / security guards | Live 36-body matrix ร่วมกับ Auth HTTP boundary/limit/precedence tests; disabled mode ตรวจ Sign Up guard ก่อน invalid/oversized decoding |
| Logs / contracts | Live JSON log matching 39 responses, R04 Platform/Ledger regressions และ generated contract drift check; generated Auth/Ledger/Platform files ไม่มี diff |
| Read views / UI recovery | Enabled full-stack fixtures ตรวจ ID/version/derived balance, list/filter/query/reload, Accounts/Dashboard และ response-loss/conflict recovery ที่มี implementation |

Environment: Windows/Git Bash, Docker local HTTPS Preview, Go API/PostgreSQL จริง, Next.js 16.3.4 และ Playwright 1.63.0/Chromium Light/Dark ที่ 320–1440px ไม่มี production defect จาก scenarios ที่ผ่าน ยังไม่ได้รัน Linux/race/GitHub Actions, Safari/อุปกรณ์จริง, production deployment หรือ owner acceptance รายการเหล่านี้ไม่ถูกแทนด้วย automated checks ของ local environment

## Checklist เจ้าของ

ผลอัตโนมัติแยกจากการทดลองใช้ของเจ้าของ ยังไม่ปิด parent หรือปลด prerequisite ของ FT-14 จากผล tests เพียงอย่างเดียว:

- [ ] ทดลอง Sign Up/Login/Logout/Change Password และตรวจ session หลังเปลี่ยนรหัสผ่าน
- [ ] ทดลอง Onboarding, เพิ่ม/แก้บัญชี, duplicate name และ conflict โดยตรวจข้อมูลผู้ใช้แต่ละคน
- [ ] สร้าง Income/Expense, ตรวจยอดหลัง reload และแก้ Transaction ผ่าน list พร้อม conflict recovery
- [ ] ยืนยันผลรวม R01–R05 พร้อมข้อจำกัดและแจ้ง defects ก่อนปิด PAR-200/PAR-195

Delete/Undo, Transfer/Adjustment mutation APIs, Budget/Reports และ production deployment อยู่นอกขอบเขตนี้
