# Account schema validation ของ PAR-224

[PAR-224](https://linear.app/parinyadagon/issue/PAR-224) ย้าย Account response shape validation จาก handwritten predicate ไป standalone validator ที่ generate จาก Go `AccountSummaryResponse`. ขอบเขตคือ Accounts, Onboarding, account gate, Transaction account reads และ `currentAccount` conflict snapshot โดยไม่เปลี่ยน wire DTO, request/form validation, SQL, business rules หรือ state owner.

ใช้ [pipeline เดิม](../architecture/schema-generation-pilot.md) ตาม [DEC-0010 accepted](../decisions/0010-generated-schema-compatibility-pilot.md). [Account overlay](../../apps/backend/internal/ledger/adapter/http/contracts/account_summary_schema.go) อยู่ใน build-only package และ catalog เดิม. [Account boundary](../../apps/frontend/lib/api/account.ts) export generated predicate ผ่านชื่อเดิมและคง native `Array.every` ของ list. ไม่มี runtime compiler, validator facade หรือ legacy Account shape guard สำรอง. Error envelope, version equality และ eight-field safe projection ยังคงอยู่ใน [error parser](../../apps/frontend/lib/api/error.ts).

## Inventory ของ response boundaries

| Boundary | Caller ที่ใช้ generated Account validation |
|---|---|
| Browser list/create/update | [Accounts browser API](../../apps/frontend/features/accounts/api/browser.ts) ใช้ `isAccountList` และ `isAccountSummary` ผ่าน entrypoint เดิม |
| Server initial reads และ protected account gate | [Accounts server API](../../apps/frontend/features/accounts/api/server.ts), authenticated/onboarding layouts และ Dashboard/Accounts routes ใช้ reader เดิม |
| Onboarding complete/recovery | [Onboarding browser API](../../apps/frontend/features/onboarding/api/browser.ts) ใช้ Summary predicate และ Account reader เดิม; prepare 204 คง `requestVoid` |
| Income/Expense/edit account references | [Transaction browser API](../../apps/frontend/features/transactions/api/browser.ts) และ [server API](../../apps/frontend/features/transactions/api/server.ts) ใช้ shared Account list guard |
| Account optimistic conflict | [Error parser](../../apps/frontend/lib/api/error.ts) ตรวจ generated Summary, HTTP status/code และ version ก่อน copy allowlist เดิม. Malformed snapshot ถูกทิ้งโดยไม่ทำ valid envelope หาย |

## Compatibility ที่รักษา

Shape, required fields และ primitive types derive จาก Go DTO เดิม. Constraints ใน overlay คง response acceptance ของ guard เดิม ไม่ใช่การเพิ่ม business rules จาก Frontend. Nonempty opaque ID/name รวม whitespace ผ่าน; enum ต้องเป็น primitive string `cash`, `bank` หรือ `e_wallet`; money เป็น signed digit string โดยไม่แปลงเป็น Number หรือเพิ่มขอบเขตความยาว; date ตรวจ lexical `YYYY-MM-DD`; version เป็น positive integer โดยไม่มี int32/safe-integer maximum. Missing/null/undefined และชนิดผิดถูกปฏิเสธ. Unknown fields, stable inherited fields และ input identity/prototype คงเดิม. List ยังคงรับ empty/duplicate/sparse arrays ตาม native `every`.

ใช้ `not: {const: ""}` สำหรับ nonempty string เพราะ `minLength` ของ pinned compiler เพิ่ม runtime helper ซึ่ง pipeline ปฏิเสธ. ไม่เปลี่ยน compiler options หรือเพิ่ม custom keyword. Calendar/timestamp correction ยังคงเป็น [PAR-226](https://linear.app/parinyadagon/issue/PAR-226) ซึ่งอยู่นอก migration นี้.

[Literal characterization fixtures](../../apps/frontend/tools/account-schema-fixtures.mjs), [acceptance tests](../../apps/frontend/test/account-schema.test.ts) และ [HTTP/conflict tests](../../apps/frontend/test/account-schema-transport.test.ts) รักษาผลที่ baseline ยอมรับ/ปฏิเสธ. Go tests ตรวจ reflected JSON fields กับ DTOจริงและ orphan/primitive drift. Generation tests ตรวจ deterministic outputs, missing/changed/stale artifacts, source fingerprints, removed roots และ empty registry. Managed inventory เพิ่มเป็น 11 artifacts โดย TypeScript contracts สาม modules และ Detail schema/validator/declaration เดิมไม่เปลี่ยน.

## ผลตรวจวันที่ 12 ตุลาคม 2026

| การตรวจ | ผลจริง |
|---|---|
| Baseline ก่อนย้าย production structure | ผ่าน 435/435 tests ใน 5 files หลังแก้ fixture setup และ expected final-newline admission ตาม guard เดิม |
| Targeted Account/Onboarding/transport/error/route suites หลังย้าย | ผ่าน 786/786 tests ไม่มี failed tests |
| Go overlay/CLI และ generation/compatibility | ผ่าน scoped Go สอง packages; focused 834/834 tests ในสาม files; generation รอบสุดท้าย 14/14 |
| Actual PostgreSQL tests | `go test -count=1 -json ./...` ผ่าน 21 packages, 374 top-level tests และ 1,199 test/subtest pass events; 0 failure และ 0 test skips. อีกห้า packages ไม่มี tests |
| Full checks และ ordinary production build | `bash infra/app.sh check` exit 0: Go gates/vet/tests/API+migrator builds, drift 11 artifacts, Frontend lint/typecheck, static 175/175 และ runtime 1,728/1,728 tests ผ่าน; Next.js production build ผ่าน. หลังนำ probe route ออก ordinary build ผ่านซ้ำและไม่มี probe route เหลือ |
| Actual production browser/server/CSP | Next.js production artifact กับ Chromium 153.0.8010.12 ผ่านฝั่งละ 189 fixtures, 0 mismatches; ทุกกรณีใช้ emitted validator ผ่าน alias เดิม. CSP บล็อก `Function` จริง; client chunks มี emitted validation code และไม่มี Ajv compiler/Node filesystem |
| Live Onboarding กับ Go API/PostgreSQL ผ่าน Dev HTTPS | Prepare พร้อมกันได้ 204/204; invalid complete ได้ 422 และยังไม่มี account. Active gate กลับ Onboarding. จำลอง response หายหลัง API commit 201 แล้ว draft ยังอยู่; retry อ่านสถานะได้โดยส่ง create เพียงครั้งเดียว มี account เดียวและ navigation ใช้ replace |
| Live Account create/edit/conflict และ server reload | สร้าง bank ได้ 201. Edit จากอีกคำขอได้ 200/version 2; stale UI ได้ 409 พร้อม currentAccount, เก็บ draft และบล็อก blind retry. โหลด snapshot ล่าสุดแล้วบันทึกได้ 200/version 3. Reload จาก server พบสอง accounts กับยอด −125075/50025 minor units ตามเดิม |
| Live concurrency, ownership และ session gate | ผู้ใช้ทดสอบอีกคนส่ง first-account complete พร้อมกันได้ 201/409 และมี e_wallet account เดียว; edit account ของคนแรกได้ 404. หลัง logout account read ได้ 401 และ protected route redirect Login |
| Independent review | PASS+NOTES จากผู้ตรวจแยกจากผู้เขียน ใช้ `gpt-6.1-sol` โมเดลเดียวกันตาม AGENTS; probe เทียบ HEAD guard กับ emitted validator ผ่าน 278 Summary และ 12 list comparisons; comment/suppression review ไม่มี actionable flag |

คำสั่งที่ใช้จาก `apps/frontend` คือ `node tools/contracts.mjs generate`, targeted `corepack pnpm exec vitest run ...`, `corepack pnpm exec vitest run test/contracts-generation.test.ts` และ checks จาก repository root คือ `bash infra/app.sh check`. PostgreSQL tests รับ prerequisites ของ Dev ที่ provision/migrate ตาม lifecycle จริงโดยรันใน isolated schemas. Worktree ไม่ยึด shared Compose project; infrastructure เริ่มจาก checkout ที่เป็นเจ้าของเดิม. Live UI ใช้ Playwright CLI กับ `corepack pnpm start --hostname 127.0.0.1 --port 3000`, task-owned Go API ที่ใช้ secure preview cookies และ Caddy Dev HTTPS; ยกเว้น trust ของ local certificate เฉพาะ test browser context.

Production proof รอบแรกตรวจ client bundle ไม่ครบเพราะ minifier ลบ marker ชื่อ DTO/artifact. ปรับเฉพาะตัว probe ให้ตรวจ emitted validation code แล้วรัน production proof ใหม่ผ่านครบ ไม่แก้ schema หรือ product CSP. Live gate probe รอบแรกตรวจ URL ก่อน redirect เสร็จ; เพิ่มการรอ URL แล้วรันทุกรายการใหม่ผ่าน. Console 404 จาก prefetch `/budget` และ `/reports` เป็น routes ที่ยังไม่มี implementation เดิม; 409 และ aborted request เป็น failure scenarios ที่ตั้งใจตรวจ.

## เกณฑ์ตรวจรับ

- [x] ครบ Account/Onboarding response boundaries รวม conflict parser และไม่มี legacy Account shape caller เหลือ ตาม inventory/source และ targeted tests.
- [x] Onboarding state owner, form/business rules, active account gate และ safe error policy คงเดิม โดยมีหลักฐาน live ประกอบ.
- [x] Targeted/full checks, generated drift และ live evidence ผ่านครบตาม scope พร้อมสรุปผลจริง.

หลักฐานที่คัด/redact แล้วแนบใน [PAR-224](https://linear.app/parinyadagon/issue/PAR-224) เป็น `par224-evidence-20261012.zip` (attachment `52ca9286-80e9-4916-b2cd-10417e0fbbcd`, 33 files, 346,048 bytes). อ่านกลับ attachment และดาวน์โหลด ZIP เปิดตรวจ inventory แล้ว SHA-256 ตรงกับ local archive: `c253e183206851b2da83b3fe9bad2353ab61bbe999c83dbf3d0bc0e57708506e`.

| เกณฑ์ | ไฟล์หลักใน ZIP |
|---|---|
| Boundary inventory/compatibility | `par-224-correctness-review.md`, `par-224-correctness-probe.json`, `par-224-targeted.json`, `source-files.sha256` |
| พฤติกรรม Onboarding/Account | `par224-live-summary.json`, `par224-onboarding-live.log`, `par224-account-live.log`, screenshots `par224-onboarding-unknown.png`/`par224-account-conflict.png`/`par224-accounts-persisted.png`/`par224-concurrent-account.png`/`par224-dashboard.png` |
| Full/generation/database/production | `par-224-full-check.log`, `par-224-implementation-generation-tests.log`, `par-224-go-summary.json`, `par224-go-events.jsonl`, `par-224-browser-server.json`/`.png`, `par-224-proof-final.log`, `par-224-final-build.log` |
| Final independent review และ mapping | `par-224-final-review.md`, `README.md`, `file-manifest.json` |

Run artifacts ทั้งหมดคงอยู่ใน ignored local storage และ attachment เท่านั้น ไม่ commit logs, reports, screenshots หรือ review receipts. เอกสารนี้ใช้ issue link ถาวรแทน local artifact paths หรือ signed download URLs.

ยังไม่รัน GitHub CI, Linux race หรือ Safari/Firefox สำหรับ revision นี้. Live UI ใช้ production build ผ่าน package `start`; ไม่ถือเป็นการตรวจ deploy standalone server และมี warning เดิมเกี่ยวกับ `output: standalone`. Main Windows CI failure เดิมติดตาม [PAR-229](https://linear.app/parinyadagon/issue/PAR-229) แยกและไม่ได้แก้ใน migration นี้. การส่งมอบรอบนี้เป็น local commit ตามคำสั่งเจ้าของ ไม่ push/PR/merge และไม่ปิด PAR-220 หรือกล่าวอ้าง owner acceptance ผลรวม.
