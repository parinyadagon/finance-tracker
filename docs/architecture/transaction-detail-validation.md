# Transaction Detail generated validation

[PAR-222](https://linear.app/parinyadagon/issue/PAR-222) เปลี่ยน production `isTransactionDetail` ให้เรียก standalone ESM ที่ pipeline ของ [PAR-221](schema-generation-pilot.md) สร้างแล้ว Public predicate อยู่ที่เดิมและยังปฏิเสธ null, primitive และ array ก่อนเรียก generated validator ลบ pilot wrapper และ handwritten Detail field guard ออกจาก production แล้ว ไม่เปลี่ยน Go DTO, schema overlay, generated output หรือ contract ของ Account

## Inventory ของ Detail boundaries

| Boundary | Source และ validation ที่มี implementation |
|---|---|
| Public predicate | [transaction.ts](../../apps/frontend/lib/api/transaction.ts) เรียก [generated ESM](../../apps/frontend/lib/api/generated/validators/transaction-detail.mjs) กับ [narrowing declaration](../../apps/frontend/lib/api/generated/validators/transaction-detail.d.mts) โดยไม่มี cast หรือ runtime compiler |
| Browser GET และ edit recovery reads | [readTransactionDetail](../../apps/frontend/features/transactions/api/browser.ts) ส่ง predicate ให้ shared browser transport แล้วตรวจ requested ID แบบ case-insensitive ก่อนคืนข้อมูล |
| Server GET และ initial Edit | [readTransactionEditViews](../../apps/frontend/features/transactions/api/server.ts) ใช้ predicate เดียวกัน ตรวจ requested ID ก่อนอ่าน references |
| PATCH success | [updateTransaction](../../apps/frontend/features/transactions/api/browser.ts) ตรวจ requested ID และ `request.version + 1` หลัง generated admission |
| PATCH/Delete conflict | [readAPIError](../../apps/frontend/lib/api/error.ts) เก็บ snapshot เฉพาะ HTTP 409 `RESOURCE_CONFLICT` ที่ Detail ผ่านและ `currentVersion === snapshot.version`; [safeTransactionDetail](../../apps/frontend/lib/api/transaction.ts) คง allowlist เดิม ส่วน PATCH/Delete adapters ยังเปลี่ยน foreign snapshot เป็น protocol 409 |
| Undo success และ recovery | [undoTransaction](../../apps/frontend/features/transactions/api/lifecycle.ts) ใช้ predicate เดียวกัน; [TransactionLifecycleProvider](../../apps/frontend/features/transactions/lifecycle/transaction-lifecycle-provider.tsx) คง entry ID, version+2, retry intent, expiry และ lifetime ใต้ authenticated layout |
| Backend response mapping | [transaction_edit.go](../../apps/backend/internal/ledger/adapter/http/transaction_edit.go) และ [transaction_lifecycle.go](../../apps/backend/internal/ledger/adapter/http/transaction_lifecycle.go) ใช้ `transactionDetail()` ร่วมกันสำหรับ GET/PATCH/Undo และ conflict snapshot ไม่มีการแก้ Backend ใน migration นี้ |

UUID helper และ safe projection ยังคง handwritten เพราะทำหน้าที่ตรวจ route identity และเลือกข้อมูลที่เปิดเผย มิใช่ Detail field validator Summary/page/filter guards ยังใช้ acceptance ของ endpoint ตนเอง โดย Summary รับ opaque IDs, signed amount และ positive safe-integer version ตามเดิม Timestamp คง regex กับ finite `Date.parse`; calendar normalization debt อยู่ [PAR-226](https://linear.app/parinyadagon/issue/PAR-226) ไม่แก้ semantics ในงานนี้

## Baseline และ regression checks

[Frozen source fixture](../../apps/frontend/test/fixtures/transaction-detail-baseline.ts) มาจาก `lib/api/transaction.ts` ที่ base `b2fe4a3d8d360895e2ceb4969c32797fea203e28` และ Git blob `90c1a4cee9f6f540b10060b7688b944f718458a9` ทั้งไฟล์ ไม่ import production runtime หรือ generated validator เพื่อสร้าง oracle [Compatibility tests](../../apps/frontend/test/schema-pilot.test.ts) ตรวจ Git blob SHA-1 หลัง normalize CRLF เป็น LF และเทียบ 213 JSON กับ 9 direct JavaScript fixtures รวม input properties/prototype immutability

Tests ตรวจ positive import ownership ของ generated Detail เฉพาะ `transaction.ts` และห้าม production static import, re-export หรือ dynamic import เข้าถึง frozen baseline, pilot หรือ compiler Rule เจาะจง Detail จึงไม่ขัดกับ Account lane ของ [PAR-224](https://linear.app/parinyadagon/issue/PAR-224) ไม่แก้ accepted [DEC-0010](../decisions/0010-generated-schema-compatibility-pilot.md)

[Transport regressions](../../apps/frontend/test/transaction-detail-boundaries.test.ts) ใช้ shared browser/server transports จริงกับ MSW-controlled HTTP bodies แยกจาก live HTTPS proof ตรวจ Income/Expense cross-field failures, missing nullable fields, primitive enum, int32 version, requested ID, PATCH version, exact strings/extras, conflict currentVersion/status/code, safe projection และจำนวน mutation ที่ไม่มี automatic retry คง assertions เดิมใน runtime DTO, edit และ lifecycle tests

[Browser/server proof tool](../../apps/frontend/tools/schema-pilot-proof.mjs) และ [optional overhead tool](../../apps/frontend/tools/schema-pilot-overhead.mjs) เปรียบเทียบ frozen baseline กับ production predicate ทั้งคู่ ไม่เทียบ generated กับ generated Proof ใช้ disposable Next route ภายใต้ CSP เดิม แล้วปิด processes ลบ route และ rebuild ordinary app แม้ proof ล้มเหลว ไม่ต้องวัด overhead ซ้ำเพื่อยืนยัน behavior migration

## ผลตรวจวันที่ 12 ตุลาคม 2026

Root ตรวจ source หลังรับ worktree คืนและยืนยันผลตามตารางนี้ หลักฐานที่ redact แล้วอยู่ใน attachment `par-222-validation-20261012.zip` ของ [PAR-222](https://linear.app/parinyadagon/issue/PAR-222), attachment ID `e6aab3b5-00b7-4968-9b46-a3dad20f0fcb` รวม 23 files, 366739 bytes และ SHA256 `ccd8766161090b24ce4121e36811557d32c839790a92306dda35195fe4544f72` อ่านกลับและดาวน์โหลดตรวจ hash ตรงแล้ว ไม่ commit run artifacts

| การตรวจ | ผลที่มีหลักฐานจริง |
|---|---|
| Baseline ก่อนเปลี่ยน production | Existing 5-file suite ผ่าน 511 tests; frozen fixture pin กับ characterization ผ่าน 453 tests ขณะ production ยังใช้ body เดิม |
| หลัง adoption | Focused 6-file suite ผ่าน 568 tests รวม compatibility 453 และ transport regressions 56 โดยคง tests เดิมทั้งห้าไฟล์ |
| Lint ของไฟล์ที่แก้ | `corepack pnpm exec eslint` กับ production predicate, compatibility/transport/E2E tests และ proof/overhead tools ผ่าน `--max-warnings 0` หลังแก้รายละเอียด E2E ครั้งสุดท้าย |
| TypeScript และ full lint | `corepack pnpm typecheck` ผ่านหลัง Next typegen; `corepack pnpm lint` ผ่านทั้ง zero-warning ESLint, typed deprecation และ package gate พร้อม exception ESLint เดิมของ repo |
| Full frontend | `corepack pnpm test` ผ่าน static 175/175 ใน 4 files และ runtime 1155/1155 ใน 86 files; `corepack pnpm build` ผ่านและมี standalone output |
| Generated/Backend/PostgreSQL | `node tools/contracts.mjs check` ตรวจ 8 artifacts ผ่าน; Go contract checks ผ่าน 4 packages และ `go test -json ./...` ใช้ PostgreSQL แยกจริง ผ่าน 21 packages/1181 test-and-subtest pass events ไม่มี test case ข้าม Backend source และ generated output ไม่เปลี่ยนจาก baseline ที่ตรวจแล้ว |
| Next production browser/server proof | `node tools/schema-pilot-proof.mjs` ผ่าน 222 fixtures ต่อ host, 42 accepted/180 rejected, zero mismatch/page errors และ CSP บล็อก Function จริง; ปิด processes ลบ probe route และ build ordinary app กลับสำเร็จ |
| True HTTPS mutation proof | [Focused spec](../../apps/frontend/test/e2e/transaction-detail-schema.spec.ts) ผ่าน 1/1, zero skipped/failed/flaky, 38.2s และ page errors 0 บน Docker Preview/API/PostgreSQL จริง; Income/Expense อ่านกลับ version 4, Income amountMinor `400`, stale 409 เก็บ draft และใช้ explicit recovery; lifecycle/retry/session proof ผ่าน |
| Independent review | Reviewer แยกจาก implementation owner ใช้ `gpt-6.1-sol high` โมเดลเดียวกันตาม AGENTS ให้ PASS + NOTES ไม่มี actionable P1/P2; no-comments deletion/MUST KILL 0 และ deslop ไม่พบสิ่งที่ต้องแก้ใน scope |
| Owner acceptance, Account integration และการส่งมอบ | ส่ง local commit ให้เจ้าของตรวจ ไม่มี push/PR/merge และไม่ปิด parent ล่าสุด Account lane ยัง In Progress และยังไม่มีผลที่รวมเข้า main ก่อน delivery นี้ จึงข้ามเงื่อนไข combined-branch integration โดยไม่อ้างว่าทดลองรวมสอง branch แล้ว Baseline Account/Transaction readers และ drift ผ่านใน full checks |

| เกณฑ์ตรวจรับ | ผลและสมาชิก archive ที่รองรับ |
|---|---|
| Inventory ครบและไม่มี production caller ของ legacy Detail shape guard | ผ่าน ตาราง inventory, `par-222-targeted.log`, `par-222-full-test.log` และ `independent-review.md` |
| Error projection/status และ cross-field invariants มี regression evidence ไม่มี casts ซ่อน drift | ผ่าน `par-222-targeted.log`, `par-222-browser-server.json`, `par-222-production-proof.log`, `par222-income-conflict.png` และ `par-222-live-detail.json` |
| Targeted/full frontend/affected Backend/generated และ live edit/conflict/Undo ผ่าน | ผ่าน `par-222-full-test.log`, `par-222-full-lint.log`, `par-222-typecheck.log`, `par-222-build.log`, `par-222-contracts-check.log`, `par-222-go-database-summary.json`, `par-222-e2e.json`, `par-222-lifecycle-evidence.json` และ `ref03-undo-unknown-committed.png` |

`acceptance-report.md` ใน archive แยกผล Test cases ทั้งเจ็ดและ limitations พร้อม file mapping เพิ่มเติม Windows `-race` probe รันไม่ได้เพราะ CGO ไม่มี จึงไม่อ้างว่า race checks ผ่าน GitHub CI ไม่ได้รันสำหรับ local-only delivery นี้ TLS readiness ใช้ exported public Caddy CA กับ Node `rejectUnauthorized=true` และตรวจ socket authorization จริงผ่าน; Windows curl Schannel ไม่ผ่าน revocation check ของ local CA จึงไม่นับเป็น pass Known follow-ups ของ timestamp, keyboard focus, cleanup synchronization และ main Windows CI ยังเป็นงานแยก ไม่ปิดจากผลรอบนี้

เตรียม Preview สำหรับตรวจซ้ำจาก repository root ใน Git Bash โดยใช้ project, ports และ volumes แยกจาก Dev/Preview ของงานอื่น คำสั่ง `init` เตรียม credentials ในไฟล์ที่ Git ignore และไม่เปลี่ยน Windows certificate trust:

```bash
bash infra/app.sh init
mkdir -p .audit
cat > .audit/par-222-compose.yaml <<'YAML'
services:
  caddy:
    ports: !override
      - "127.0.0.1:8442:443"
  postgres-preview:
    ports:
      - "127.0.0.1:5442:5432"
  api-preview:
    environment:
      TRUSTED_ORIGINS: https://preview.finance-tracker.localhost:8442
YAML
docker compose -p par222-preview -f infra/compose.yaml -f .audit/par-222-compose.yaml --env-file infra/.env.local --profile preview up -d --build web-preview caddy
```

จาก `apps/frontend` เมื่อ isolated Preview พร้อม:

```bash
PAR222_E2E=1 E2E_BASE_URL=https://preview.finance-tracker.localhost:8442 corepack pnpm exec playwright test test/e2e/transaction-detail-schema.spec.ts --workers=1
```

หลังตรวจ หยุดเฉพาะ project นี้จาก repository root โดยเก็บ volumes ไว้:

```bash
docker compose -p par222-preview -f infra/compose.yaml -f .audit/par-222-compose.yaml --env-file infra/.env.local --profile preview down
```

Spec สร้าง dedicated local identity ผ่าน Sign Up/Onboarding จริงโดยไม่ใช้ SQL และไม่ bypass guards ของ fixtures เดิม ตรวจ Expense edit/lost response ด้วย `verifyTransactionEdit`, Income edit/stale 409/explicit recovery, persisted version/amount และ HTTP mutation counts จากนั้นใช้ `verifyTransactionLifecycleState` และ `verifyLifecycleSessionReset` ตรวจ real Delete/Undo, conflict, committed/unsent retry, expiry และ logout ระหว่าง recovery Screenshots กับ redacted JSON เก็บใน ignored `test-results` แล้วคัดแนบ archive ที่ [PAR-222](https://linear.app/parinyadagon/issue/PAR-222) ตามข้อมูลและ file mapping ข้างต้น

Account, Summary/filter และ nested occurrence waves ยังเป็นงานแยก หากรวม Account lane ก่อนส่งมอบ ให้รวม source แล้ว regenerate/check ครบชุดตาม [กติกาสองสาย](schema-generation-pilot.md#การต่อยอดสองสาย) ไม่คัด hashes หรือเลือก generated artifacts ข้าม branch

## การส่ง PR และ CI บน self-hosted runner

เปิด [PR #52](https://github.com/parinyadagon/finance-tracker/pull/52) ตามคำสั่งวันที่ 15 ตุลาคม 2026 แล้ว [CI รอบแรก](https://github.com/parinyadagon/finance-tracker/actions/runs/38740100183) ล้มเหลวทั้งสาม jobs ก่อนเริ่ม steps เพราะ GitHub แจ้งปัญหา account payment หรือ spending limit ผล local วันที่ 12 ตุลาคมข้างต้นเป็นหลักฐานเดิมและไม่แทนผล CI รอบใหม่

เจ้าของอนุญาตให้ใช้ self-hosted runners ที่ติดตั้งไว้ จึงเปลี่ยนเฉพาะ routing ของ Full-stack CI ตาม labels `self-hosted`, `Linux` หรือ `Windows`, `X64`, `finance-tracker-ci` โดยคงสาม jobs, commands, permissions และชื่อ checks เดิม Windows runner จริงเป็น Windows 11 แต่ชื่อ check ยังคง `windows-2022` เพื่อรักษา required-check identity ส่วน Linux image มี Chromium OS dependencies อยู่แล้ว จึงติดตั้งเฉพาะ browser และปิด hosted Go cache เฉพาะ Windows ตาม runtime ที่เตรียมไว้ Jobs รับเฉพาะ PR จาก repository เดียวกัน และมี timeout 60 นาที

งานติดตั้งและ lifecycle ของ runners อยู่ใน [PR #51](https://github.com/parinyadagon/finance-tracker/pull/51) ซึ่งเป็นงานแยก งานนี้ไม่รวม source หรือ test fixes ของ PR นั้น หลักฐาน CI ใหม่ ผล independent review และสถานะ merge บันทึกใน [PAR-222](https://linear.app/parinyadagon/issue/PAR-222) และ PR #52 เมื่อรันจริง อนุญาต rebase merge หลัง checks ผ่านครบและยืนยัน revision แล้วเท่านั้น โดยคง PAR-220 เปิดไว้
