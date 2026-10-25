# FT-17 Full-stack validation

FT-17A และ FT-17B มี implementation แล้วตาม [Backend README](../../apps/backend/README.md#reconciliation-และเหตุผล-adjustment-ft-17a) และ [Frontend README](../../apps/frontend/README.md#reconciliation-และเหตุผล-adjustment-ft-17b). FT-17C เพิ่ม tests, owned fixture และเครื่องมือรวบรวมหลักฐาน โดยไม่เพิ่ม API, schema หรือ business rule. สถานะส่งตรวจ, PR, revision และหลักฐานที่เปิดได้อยู่ใน [PAR-235](https://linear.app/parinyadagon/issue/PAR-235). Parent [PAR-132](https://linear.app/parinyadagon/issue/PAR-132) ยังเปิดจนเจ้าของตรวจรับผลรวม.

## ขอบเขตและ source tests

ใช้ D1–D4 ที่สะท้อนใน [PRD ส่วน 9.2](prd-thai.md#92-สูตร-balance) และ [Reconciliation workflow](workflows/11-reconciliation/README.md) แล้ว. Signed actual bounds, delta magnitude, UTC microseconds, immutable as-of receipt และ Delete → Reconcile ใหม่ → Undo อ้างกฎเดิม ไม่สร้าง decision ใหม่. Expected values มาจาก synthetic inputs ก่อน mutation; response ใช้ผูก generated identity เท่านั้น.

| Source | สิ่งที่ตรวจ |
|---|---|
| [Pure oracle](../../apps/frontend/test/e2e/reconciliation-full-stack-oracle.ts) และ [negative controls](../../apps/frontend/test/reconciliation-full-stack-oracle.test.ts) | BigInt, UTC microseconds, same-instant grouping, exact row/account assignments, version, category NULL, first-used, impossible dates และ complete cleanup manifest |
| [Native PostgreSQL tests](../../apps/backend/internal/ledger/adapter/postgres/reconciliation_full_stack_integration_test.go) | Writer-first เจ็ด actors, exact PIDs/isolated-schema account locks, terminal commits ทั้งสองฝ่าย, failure → same-key retry/replay และ historical/future range boundaries |
| [Browser entry](../../apps/frontend/test/e2e/reconciliation-full-stack.spec.ts) และ [owned fixture](../../apps/frontend/test/e2e/reconciliation-full-stack-fixture.ts) | HTTPS/API/SQL oracle, lifecycle/read/recovery/ownership, keyboard, viewport และ cleanup |
| [Canonical catalog](../../apps/backend/test/ft17-acceptance-catalog.json) | A22 + B16 + C16 รวม 54 cases, exact wording, required clauses และ finite source/test/check/proof bindings |
| [Runner/compiler](../../apps/backend/test/ft17_acceptance_check.mjs) และ [controls](../../apps/backend/test/ft17_acceptance_check.test.mjs) | Current run envelopes, exact events, safe export paths/hashes และ refusal ของ missing/stale/unknown/duplicate/unsafe proof |
| [Runtime binder](../../apps/backend/test/ft17_runtime_target.mjs) | Explicit runtime root/revision, Compose config/project/services/images, database/schema/migration และ production input hash |

Browser เลือกวันที่และเวลา Bangkok ที่ประกาศไว้ก่อน submit. Fixture persist expected command ก่อนส่งและตรวจ outgoing instant ก่อน forward. Negative control ส่งเวลาเกิน expected หนึ่ง microsecond ต้องถูกปฏิเสธก่อน API โดยไม่มี row/claim delta.

Writer-first tests ให้ production UoW mutation สำเร็จแล้วค้างก่อน commit. Reader เริ่มภายหลัง ต้องถูก exact writer PID block บน `accounts` ของ isolated schema แล้วจึงปล่อย writer. ทั้งสอง commit ต้องสำเร็จก่อน serial oracle. Timeout release เป็น cleanup ไม่ใช่ผลผ่าน.

Query/insert/range/usage/finalize faults เป็น controlled repository error หลัง SQL สำเร็จ พร้อม real PostgreSQL rollback. Deferred constraint commit fault เป็น actual database failure. No-op ไม่มี insert/range/usage path จึงไม่อ้างว่าได้ตรวจ path เหล่านั้น. ทุก applicable failure ต้อง retry key/body เดิมและ replay ได้. Exact +5 นาทีใช้ controlled clock หลัง SQL clock read; live HTTPS near/far boundary แยกกัน.

Proof classes แยก HTTPS browser, HTTPS API/DB, PostgreSQL, HTTP/PG session-stub, controlled delivery/UI/repository/clock, component, unit และ schema contract. Broad package PASS ใช้สนับสนุน C-T15 เท่านั้น ไม่สร้างผลผ่านให้ financial clauses หรือทั้ง 54 rows.

## Ownership, cleanup และ privacy

C ใช้ `par235_` กับ private journal ของตัวเอง. Candidate identity ลง journal ก่อน Sign Up/clone และ planned intent/expected resources ลงก่อน write/intercept. Private C credential template ช่วยสร้างเจ้าของใหม่ในการรันซ้ำ ไม่มี template owner ค้างในฐานข้อมูลและไม่ reset auth budgets.

Lost commit-before-bind recover ได้เฉพาะ pre-registered intent ที่ตรง exact owner และ immutable input. Reconciliation ตรวจ owner/operation/key, canonical request hash, original expected snapshot และ exact rows รวม no-op SQL NULL. Cleanup ตรวจ username/email/UUID กับ complete registered resources/claims รวม purged-resource claims. Registered IDs/tuples ยังถูกตรวจเมื่อ owner หาย. Wrong tuple, extra resource/claim และ orphan ต้องปฏิเสธก่อน DELETE.

Recovered Adjustment ต้องเทียบ actual row ก่อน bind หรือ journal. Fixture มี actual owned SQL amount mismatch control และ valid-shaped account/time/category/version/deleted controls ที่ต้องปฏิเสธโดยไม่เปลี่ยน intent/manifest. ไม่ใช้ ID-set guard แทน row-content verification.

Cleanup ทำสองรอบและ residue ต้องว่าง. Nonfixture financial fingerprint เทียบทุก row โดยยอมรับเฉพาะ worker deletion ที่ระบุ eligible ตั้งแต่ baseline ไม่ละเว้น deleted rows ทั้งหมด. Primary assertion กับ cleanup error เก็บคนละ hash. Run ที่ cleanup ล้มเหลวไม่ผ่าน.

API และ UI Delete ตรวจ `serverTime`/`undoExpiresAt` ว่าเป็นช่วง Undo ณ `serverTime` และมีระยะไม่เกิน10วินาที แล้วลง owner/transaction ID/post-delete version/expiry ใน private journal ก่อน assertion ถัดไป. Successful Undo ถอน registration ก่อนตรวจ ledger. Journal เก็บ nonfixture baseline เริ่ม run ด้วยเพื่อให้ตรวจ recovery ภายหลังได้ โดยไม่ส่งข้อมูล private นี้เข้า safe export.

Ledger/cleanup ใช้เวลาฐานข้อมูลใน snapshot เดียวกับ rows/resources/claims. อนุญาตให้หายได้เฉพาะ deleted row ที่ลงทะเบียน tuple ตรงและหมดอายุแล้ว. Rows ที่ยังอยู่ต้องตรงทุก field รวม expiry ของ deletion. Owner, accounts, categories และ claims ยังคงตรวจครบตรงเดิม. Locked cleanup อ่าน registered IDs/claim tuples ด้วย scope เดียวกัน และยอมรับเฉพาะ registered row ที่หายหลัง expiry ระหว่าง observation กับ lock. Survivor ที่เปลี่ยน, foreign relocation, active/nonexpired disappearance และ extra resource/claim ต้องปฏิเสธก่อน DELETE. การยอมรับ worker disappearance ไม่เปลี่ยน expected lifecycle หรือ manifest ก่อน validation สำเร็จ.

Account/category ID set ต้องมี `accountOwners`/`categoryOwners` ที่เป็น `{id, owner}` ตรงกันหนึ่งต่อหนึ่งและ owner ตรง durable manifest. Shared registered scope เดียวกันส่ง ownership ทั้ง initial observation และ locked snapshot. จึงปฏิเสธ unused account/category ที่ย้าย owner ได้ตาม FK ก่อนลบข้อมูลใด โดยไม่อาศัยเพียง ID set หรือรอ post-commit orphan guard.

ปิด automatic screenshot/trace/video ก่อน auth. Explicit PNG จับเฉพาะ synthetic authenticated `main`. Credentials/session/Undo/raw keys/private payloads/journals/raw logs ไม่อยู่ใน safe export. localStorage และ sessionStorage ต้องว่าง โดย seeded non-marker financial draft negative control ต้องถูกตรวจพบ. Local compiler scan แยกจาก external redact/upload/download verification ของ AC5.

Safe export รับเฉพาะ JSON ที่ผ่าน field/value allowlists กับ PNG ที่มี signature/chunks/CRC/pixel stream ถูกต้อง ไม่มี ancillary หรือ trailing payload. ไม่รับไฟล์ text ที่เปลี่ยนนามสกุลเป็น PNG. Browser runner สร้าง nonce/run ID ใหม่และบังคับ Playwright JSON machine result ของ invocation นี้ ต้องมี executed passing spec หนึ่งรายการ ไม่มี skip/retry/error และ attachment ต้องตรง nonce/run/source/tree/time กับ owned checkpoint. Caller `--input` ใช้แทน attachment จริงไม่ได้. Raw machine report/nonce อยู่ private; export เก็บ sanitized execution summary กับ nonce hash.

## ผลตรวจและ source freeze

รอบ local วันที่ 25 ตุลาคม 2026 ต่อไปนี้เป็น qualification ก่อน freeze. Authoritative receipts ของ revision ที่ส่งตรวจอยู่ใน archive ของ PAR-235 และไม่ใช้ผล A/B เก่าแทน current rerun.

| การตรวจ | ผลที่รันจริง |
|---|---|
| Native PG focused | ผ่าน 24 leaf scenarios ได้แก่ writer-first 7, failure/retry 9, range 6 และ controlled clock 2; ไม่มี skip |
| Oracle | ผ่าน 6 tests. Calendar regression fail ก่อนแก้ และผ่านหลังแก้ทั้ง row/account admission |
| Empty-account component | ผ่านพร้อม existing reconciliation form tests |
| Compiler controls | ผ่าน 4 exact test groups รวม missing/duplicate/unknown, stale source, wrong proof/source/command, skip, hash/path corruption และ private/fake-human receipt refusal |
| Development HTTPS/browser | ผ่าน 42 checkpoints, 16 PNG, cleanup สองรอบ และ nonfixture fingerprint. Subsequent recent/PID/target refinements ต้องรันใหม่หลัง freeze |
| Full local qualification | รอบ 03 ผ่าน Go/PG, 74 generated artifacts, lint/typecheck, 175 static + 3381 runtime Frontend tests และ Go/Next builds. ผล clean final revision ต้องผูก run envelopes ใหม่ |
| Remote runtime CI | ยังไม่ได้รัน. Workflow ยังพัก runtime/component/integration/Playwright ด้วย `FINANCE_CI_PAUSE_RUNTIME_TESTS: "true"`; green CI ไม่แทน runtime proof |
| Human aggregate acceptance | ยังไม่ได้รับ; AC6 เป็น `manual_pending` เสมอใน automatic compiler |

Authoritative runs เริ่มจาก clean HEAD เดียวกันและจบด้วย input hashes เดิม. Compiler ผูก source tree, command, run ID, exact test/check และ proof kind. Source/tests/helper/docs เปลี่ยนหลัง freeze ต้องรันใหม่ ไม่มี option relabel ผลเก่า. `technical-matrix.json` ใน archive แสดงผลราย clause, counts และ limits; ไม่ใช้ local-only links หรือ signed download URLs ใน repository.

Qualification รอบ 01 ไม่ผ่าน import boundary ของ test ใหม่และแก้ด้วย test-owned token port. รอบ 02 พบ arrival-order race ใน FIX07 test เดิม. Controlled survivor-first RED ยืนยันเหตุ; test ที่รอทั้งสอง outcomes และยังบังคับ exact-one-40P01-victim/exact-one-successful-survivor ผ่าน 20 focused rounds ก่อน full รอบ 03. ไม่เปลี่ยน production diagnostic, timeout หรือ architecture gate.

Independent browser บน `c0601fd2` ผ่าน32 checkpoints แล้วไม่ผ่าน manifest guard หลัง expired Undo410 และ cleanup. พบ registered deleted rows หายสองรายการ ขณะที่ claims ยังอยู่ครบ; worker logs สอดคล้องกับช่วงรัน แต่ไม่มี log ที่ระบุ transaction ID ของ worker. Journal เดิมไม่เก็บ expiry หรือ whole-run baseline จึงไม่อ้างว่ากู้ข้อมูลสองส่วนนี้ได้ และไม่เปลี่ยน failed run เป็นผลผ่าน. Guarded repair แยกต่างหากตรวจ exact registered scope และ full locked snapshot ก่อนลบ16rows/8accounts/18categories/26claims/1owner แล้วตรวจ residue ว่างสองรอบ. Nonfixture equality ของ repair ครอบคลุมเฉพาะ transaction ที่มีหลักฐาน ไม่แทน whole-run comparison เดิม.

Qualification ของ C-F11 ก่อนพบ C-F12 ผ่าน pure oracle12 tests และ diagnostic ที่ execute cleanup SQL จาก fixture จริงใน unique schema ของ `finance_dev`. SQL เดิมปฏิเสธ controlled expired disappearance; SQL ที่แก้ผ่านสอง legal worker gaps และปฏิเสธ13 corruption controls โดยไม่ DELETE ข้อมูลเพิ่ม. Diagnostic ใช้ reduced tables และ controlled deletion แทน background worker จึงเป็น controlled PostgreSQL proof. Code/hashes/receipts ของ diagnostic ยังรอแนบใน PAR-235 พร้อมผลส่งตรวจ; ไม่แทน fresh canonical browser, full checks หรือ independent review ของ revision ที่ส่งตรวจ. Catalog ผูกหก pure purge controls เป็น `unit` ใน C-T10/C-T16 ด้วยชื่อจริงจาก Vitest JSON.

C-F12 พิสูจน์บน `6365ddc` ด้วย migrations จริงทั้ง8และ FK จริงว่า unused account/category ย้าย owner ได้. ทั้งสี่กรณีที่ย้ายก่อน observation หรือระหว่าง observation/lock ผ่าน ID guard แล้ว cleanup COMMIT ก่อนพบ orphan. Premise ที่ว่า complete resource IDs ยืนยัน ownership จึงใช้ไม่ได้. Canonical Vitest ของ revision นี้ผ่าน94 tests/40 checks แต่ full check ถูกยุติและไม่มี full envelope; revision นี้ยังไม่ verified และไม่ย้ายผลไปอ้างกับ source ที่แก้ใหม่.

Focused qualification ของการแก้ C-F12 ให้สอง named ownership/binding controls เป็น RED บน helper เดิมด้วย assertion ที่คาดว่าจะปฏิเสธแต่ไม่ปฏิเสธ แล้วผ่าน pure oracle14 tests หลังเพิ่ม typed ownership. Catalog ผูกสอง leaf titles จริงเป็น `unit` เพิ่มใน C-T16 รวม54 cases/67 clauses/139 checks. ก่อนเริ่ม full ใหม่ต้องมี independent SQL GREEN บน immutable revision สำหรับ entity ownership matrix, สี่ legal unused-resource relocations ที่ต้องปฏิเสธก่อน DELETE พร้อม fingerprint เดิม, valid cleanup สองรอบ และ legal expired-worker gaps. ดูผลของ revision ที่ส่งตรวจและข้อจำกัดจริงใน PAR-235.

## คำสั่งรันซ้ำ

ใช้ Git Bash จาก Git for Windows ตาม [Local Development](../../infra/README.md). ตรวจ Compose owner ก่อน lifecycle. `check --database` ใช้ `finance_dev`, provision/migrate Dev และ recreate Caddy จึงต้องจบก่อน Preview/browser. Native fixtures ใช้ isolated schemas ไม่สมมติว่ามี `finance_test`.

จาก repository root บน clean source:

```bash
node apps/backend/test/ft17_acceptance_check.mjs run --kind full --export .audit/par235/export -- "C:/Program Files/Git/bin/bash.exe" infra/app.sh check --database
bash infra/app.sh preview
bash infra/app.sh smoke --mode preview
node apps/backend/test/ft17_runtime_target.mjs --runtime-root "$PWD" --output .audit/par235/runtime-target.json
```

ตั้ง `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` และ `TEST_DATABASE_RUNTIME_ROLE` ไปยัง Dev ที่ตรวจ owner แล้วตาม [Backend configuration](../../apps/backend/README.md). จาก `apps/backend`:

```bash
node test/ft17_acceptance_check.mjs run --kind go --export ../../.audit/par235/export -- go test -json -count=1 ./...
node test/ft17_acceptance_check.mjs run --kind contract --export ../../.audit/par235/export -- node test/reconciliation_contract_check.mjs
node test/ft17_acceptance_check.mjs run --kind compiler --export ../../.audit/par235/export -- node --test --test-reporter=tap test/ft17_acceptance_check.test.mjs
```

จาก `apps/frontend` ให้ระบุ JSON output ใหม่ในแต่ละ run และ target path แบบ absolute:

```bash
node ../backend/test/ft17_acceptance_check.mjs run --kind vitest --export ../../.audit/par235/export --input ../../.audit/par235/current-vitest.json -- corepack pnpm exec vitest run features/transactions/reconciliation features/transactions/edit/adjustment-reason-content.test.tsx features/transactions/income/income-page-content.test.tsx features/transactions/expense/expense-page-content.test.tsx features/transactions/transfer/transfer-page-content.test.tsx features/transactions/lifecycle/transaction-read-state.test.ts test/reconciliation-full-stack-oracle.test.ts lib/api/browser.test.ts --reporter=json --outputFile=../../.audit/par235/current-vitest.json
FT17C_E2E=1 FT17C_TARGET_FILE="$(cygpath -m "$PWD/../../.audit/par235/runtime-target.json")" node ../backend/test/ft17_acceptance_check.mjs run --kind browser --export ../../.audit/par235/export -- corepack pnpm exec playwright test test/e2e/reconciliation-full-stack.spec.ts --workers=1 --reporter=json
```

จาก `apps/backend` หลังครบทุก run:

```bash
node test/ft17_acceptance_check.mjs run --kind export-scan --export ../../.audit/par235/export -- node test/ft17_acceptance_check.mjs audit-export --export ../../.audit/par235/export
node test/ft17_acceptance_check.mjs compile --export ../../.audit/par235/export
```

`export-index.json` มี safe relative paths/hashes กับ bound run envelopes/receipts. หลัง local compilation root สร้าง archive, redact/upload/download/open และเทียบ bytes/entries/hashes จริง. Archive เป็น snapshot ก่อน external delivery; AC5/PR summary แยกกันเพื่อไม่เกิด hash cycle. Runtime artifacts ทุกชนิดอยู่ใน ignored output และห้าม commit.

## ข้อจำกัดและเกณฑ์เจ้าของ

Chromium ตรวจ viewport 320/390/768/1440 ทั้ง light/dark พร้อม focus, controls และ Dock. ไม่ใช่ Safari, Firefox, physical devices หรือ full WCAG audit. Archived suffix ตรวจเฉพาะ list/filter และ detail flags ตาม contract; recent/reason editor ไม่มี suffix contract. Budget, Reports, full monthly Dashboard, FT-18/FT-20 และ production deployment อยู่นอกขอบเขต.

| เกณฑ์ | สถานะที่ต้องรักษา |
|---|---|
| AC1–AC3 | ใช้ current exact-clause receipts และแยก actual/controlled proof; A/B เก่าเป็นประวัติ |
| AC4 | Docs/generated/checks ตรงกัน; บันทึก PR, branch, commit และ CI status ใน PAR-235 เมื่อส่งตรวจ |
| AC5 และ external evidence ของ C-T16 | `external_pending` จนคัด/redact/upload/download/open/hash ผ่านจริง |
| AC6 | `manual_pending` จนเจ้าของยืนยันผลรวมและข้อจำกัดใน C กับ parent; tests/agent review/merge permission ไม่แทนการตรวจรับ |
| AC7 | Parent คงเปิด ส่ง C เป็น In Review ตามผลจริง และหยุดก่อน merge; Done/merge ใช้ gates แยกตาม AGENTS |
