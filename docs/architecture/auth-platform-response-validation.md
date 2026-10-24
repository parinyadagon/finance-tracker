# Auth และ Platform response validation

[PAR-225](https://linear.app/parinyadagon/issue/PAR-225) ย้าย Auth และ Platform response shapes ไป standalone validators จาก Go DTO ตาม [DEC-0010](../decisions/0010-generated-schema-compatibility-pilot.md). ผู้ใช้ยังใช้ Auth, CSRF และ health checks ด้วย transport และ state lifetime เดิม. ผู้ดูแลแก้ DTO หรือ build-only overlay แล้ว regenerate types, schemas และ validators พร้อมกัน.

## Inventory ของ response consumers

[Catalog](../../apps/backend/cmd/contractschema/registry.go) มี 19 roots. [Auth overlays](../../apps/backend/internal/auth/adapter/http/contracts/auth_response_schema.go) และ [Platform overlays](../../apps/backend/internal/platform/httpapi/contracts/platform_response_schema.go) เพิ่มแปด roots จาก DTO เดิม. Production Go API ไม่ import schema compiler.

| Root | Consumer และ boundary policy |
|---|---|
| `current-session` | [Auth Server API](../../apps/frontend/features/auth/api/server.ts) สำหรับ Server Pages และ route guards |
| `login-response` | [Login API](../../apps/frontend/features/auth/login/api.ts) ผ่าน browser transport |
| `sign-up-response` | [Sign Up API](../../apps/frontend/features/auth/signup/api.ts) ผ่าน browser transport |
| `sign-up-availability` | Auth Server API และ Sign Up browser API ใช้ validator เดียวกัน |
| `csrf-response` | [Browser transport](../../apps/frontend/lib/api/browser.ts) ตรวจ bootstrap ก่อน unsafe request. Cache generation, reset และ retry intent คงเดิม |
| `health-response` | [Health probes](../../apps/frontend/lib/api/health.ts) ตรวจ live/ready success พร้อม HTTP status และ Content-Type |
| `error-response` | [Error parser](../../apps/frontend/lib/api/error.ts) ของ server/browser transports. Request ID ต้องตรง headerก่อนสร้าง safe error |
| `readiness-error` | Health readiness 503 ใช้ `ErrorResponse` DTO เดียวกันแต่คนละ compatibility overlay. Request ID ต้องตรง header |

Ledger อีก 11 roots มี consumers ใน [Transaction inventory](transaction-response-validation.md), [Detail inventory](transaction-detail-validation.md) และ [Account inventory](../product/account-schema-validation.md). Onboarding complete ใช้ Account validator ส่วน category preparation และ Account lists คง native collection traversal.

Logout และ Change Password ใช้ `requestVoid` ซึ่งรับเฉพาะ HTTP 204 และไม่ parse body. Form/request schemas, route UUID validation, canonical Undo token, collection limits, unique IDs, pagination relations และ identity/version equality ยังคงอยู่ที่ boundary เจ้าของ. ไม่มีการเปลี่ยน Container/Presentational หรือ state lifetime.

Handwritten shape guards ที่ถูกแทนถูกนำออกจาก production callers. Error/readiness wrappers เหลือ generated validation กับ header correlation. Safe conflict projection ยังตรวจ Account/Transaction snapshots แยกจาก envelope. Malformed snapshot ถูกละทิ้งโดยคง valid HTTP error. Raw message และ private snapshot fields ไม่ถูกนำเข้า `APIError`.

## Compatibility ที่คงไว้

Auth identity รับ `username` และ `email` เป็น string รวม empty string และค่าที่ไม่ตรง email format. Availability รับ boolean. CSRF ใช้ `^[A-Za-z0-9_-]{43}$` เดิมซึ่งแยกจาก canonical Undo token. Health success รับ `status: "ok"`.

Generic error ปฏิเสธ root arrays และ `fieldErrors` arrays. Code ใช้ uppercase pattern เดิม, message เป็น string และ request ID ไม่ว่าง. `fieldErrors` ตรวจเฉพาะ `Object.values` ของ own enumerable string keys. Message arrays ข้าม sparse holes แต่ตรวจ inherited numeric slots ตาม native `every`. Readiness error คง `fieldErrors` เป็น non-null object รวม arrays โดยไม่ตรวจ child messages.

[Renderer](../../apps/backend/internal/platform/contractschema/renderer.go) ย้าย reflected property map เข้า `x-ecmascript-properties` หลังยืนยันว่า fields ทุกตัว required. [Build compiler](../../apps/frontend/tools/schema-pilot-compiler.mjs) ตรวจ non-null object แล้วอ่าน properties จากต้นฉบับ จึงรักษา assigned/inherited array fields และ receiver ของ stable getters. `x-ecmascript-own-values` เรียก `Object.values` ครั้งเดียวแล้วใช้ `x-ecmascript-array-every` เดิม. Compiler ไม่ coerce, ใส่ defaults หรือ strip fields. Standalone output ไม่มี runtime compiler, imports หรือ dynamic compilation.

Parity proof ครอบคลุม decoded JSON และ direct JavaScript cases ที่กำหนด รวม null-prototype/frozen objects, inherited fields, sparse arrays และ stable getters. ไม่อ้าง total equivalence ของ Proxy traps, getters ที่เปลี่ยนค่าทุกครั้ง หรือ custom `Array.every` methods. Transport ปกติรับค่าจาก JSON decoding. Timestamp/calendar correction ยังแยกใน [PAR-226](https://linear.app/parinyadagon/issue/PAR-226).

## Regeneration และการตรวจ

จาก repository root ใน Git Bash:

```bash
bash infra/app.sh generate-contracts
bash infra/app.sh check --database
bash infra/app.sh preview
bash infra/app.sh smoke --mode preview
```

Pipeline สร้าง TypeScript modules สามไฟล์, registry, schema/validator/declaration ของ 19 roots และ manifest รวม 62 artifacts. `check` generate ลง temporary directory แล้วเทียบ inventory/bytes โดยไม่แก้ tracked output. Ajv และ `schema-ajv-formats` ยังคงจำเป็นสำหรับ build generation จึงคง dev dependencies ทั้งสองไว้.

จาก `apps/frontend`:

```bash
corepack pnpm exec vitest run --config vitest.runtime.config.mts test/auth-platform-schema.test.ts lib/api/health.test.ts test/schema-pilot.test.ts test/contracts-generation.test.ts
node tools/schema-pilot-proof.mjs --auth-platform
PAR225_E2E=1 E2E_BASE_URL=https://preview.finance-tracker.localhost corepack pnpm exec playwright test test/e2e/auth-platform-schema.spec.ts --workers=1
```

[Baseline](../../apps/frontend/test/fixtures/auth-platform-baseline.ts) เก็บ predicates ก่อนย้ายจาก main `ab0272f`. [Equivalence tests](../../apps/frontend/test/auth-platform-schema.test.ts) pin SHA-256 หลัง normalize LF และตรวจ expected acceptance กับ generated validators. [Corpus](../../apps/frontend/tools/auth-platform-fixtures.mjs) ใช้ร่วมกับ production browser/server proof. Proof สร้าง temporary Next route ภายใต้ CSP เดิม แล้วปิด process ลบ route และ build กลับใน `finally`. Test route และ baseline ไม่ใช่ production features.

## สถานะการตรวจรับ

หลักฐานการรันและผลรายข้ออยู่ใน [PAR-225](https://linear.app/parinyadagon/issue/PAR-225). Baseline ผ่าน 394 tests และ focused generated/Auth/error wiring ผ่าน 848 tests.

| การตรวจ | ผล local วันที่ 18 ตุลาคม 2026 |
|---|---|
| Backend และ PostgreSQL | `bash infra/app.sh check --database` ผ่าน production shell checks, Go formatting/architecture/deprecation/vet, unit/PostgreSQL tests และ API/migrator builds. Schema packages ไม่อยู่ใน production API dependency graph |
| Generation และ Frontend | Drift 62 artifacts, full lint และ typecheck ผ่าน. Static 175 tests ผ่าน. หลังแก้ negative fixture รัน runtime ใหม่ผ่าน 3,267 tests ใน 91 files พร้อม focused lint/typecheck และ production build exit 0 |
| Failure และการแก้ | รอบแรกหยุดที่ syntax ของ test helper ขณะแยกไฟล์. รอบถัดไป runtime ผ่าน 3,266 และล้มหนึ่ง negative DTO fixture เพราะ Go compiler ปฏิเสธ map type ก่อนถึง schema refinement. แก้ expectation ให้ตรวจ compile boundary จริงแล้วรัน runtime ใหม่ผ่าน. ไม่แก้ assertions ของฟีเจอร์เดิม. จึงรายงานผลสำเร็จของแต่ละขั้นตาม logs แยกจาก exit 1 ของคำสั่งรวมสองรอบแรก |
| Independent review | Reviewer แยกใช้ `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS. ตรวจ corpus 352 cases, baseline provenance เก้า functions, validators 19 roots และ manifest hashes ผ่าน. Comment review ลบ narration หนึ่งบรรทัด. Delta review แก้ลำดับ Logout/password change ใน E2E ก่อนรันจริง |
| Production browser/server CSP | Corpus 352 cases ตรง baseline/expected ทั้ง Next Server และ Chromium 153.0.8010.12. ไม่มี page error, CSP เดิมบล็อก Function และ client chunks มี emitted validators. ลบ temporary route แล้ว final ordinary build ผ่าน |
| Preview และ live HTTPS | Linux API/Web images build/start และ TLS/web/assets/health/routing/error-envelope smoke ผ่าน. Live Chromium 1/1 ผ่าน Sign Up/onboarding, session/availability/CSRF/health, secure cookie, Account/Transaction readers, Income create, missing-CSRF error, Logout 204, password change 204/session reset และ Login ด้วยรหัสใหม่. ไม่มี browser error |

Archive `par-225-validation-20261018.zip` ใน [PAR-225](https://linear.app/parinyadagon/issue/PAR-225) รวม logs/reports/screenshots ที่ redact แล้วพร้อม manifest. `full-check-final.log` รองรับ Backend/PostgreSQL/drift/lint/typecheck/static, `generation-diagnostic.log` เก็บ compiler failure ของ fixture และ `frontend-final.log` รองรับ runtime/build หลังแก้. `par-225-browser-server.json` รองรับ production CSP proof ส่วน `smoke.log`, `live-tests.log` และ `live-results.json` รองรับ Preview/live flow. Review reports และ decision trail อยู่ใน archive เดียวกัน. เก็บรอบที่ล้มแยกจากผลสุดท้าย.

คำสั่งเปิด Next server บน host ถูก automatic approval ปฏิเสธโดยไม่ระบุเหตุผลเพิ่มเติม จึงตรวจ live flow ผ่าน Preview containers ที่ Web/API ไม่มี published host ports ตาม configuration เดิม. ไม่เปลี่ยน CI/runtime policy. Linux Docker builds และ live flow ไม่แทน Linux full unit/race suites, Safari/iPad หรือ GitHub Actions ซึ่งยังไม่ได้รันในงานนี้.

CI ใหม่และ owner acceptance ยังไม่ได้รันในงานนี้. CI ปัจจุบันพัก runtime tests ตาม [infrastructure policy](../../infra/README.md). ผล local ไม่แทน CI หรือการทดลองใช้ของเจ้าของ. [PAR-220](https://linear.app/parinyadagon/issue/PAR-220) คงเปิดจนตรวจรับผลรวมครบ.
