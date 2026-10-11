# REF-01 validation

ผลของ [PAR-210 REF-01](https://linear.app/parinyadagon/issue/PAR-210) วันที่ 11 ตุลาคม 2026 บน `codex/par-210-intent-state` จาก `origin/main` ที่ `96795a9` อ่าน description, relations และ comments ของ PAR-210, [parent PAR-202](https://linear.app/parinyadagon/issue/PAR-202) และ [PAR-213](https://linear.app/parinyadagon/issue/PAR-213) ก่อน implement ทั้งสาม issue ไม่มี comments ในรอบที่อ่าน PAR-210 ไม่มี prerequisite และเป็น dependency ของ PAR-213

หลักฐานการรันเดิมทั้งหมดใน `docs/product/evidence/ref-01` ได้แก่ JSON และ PNG ย้ายไป attachment `ref-01-run-evidence-complete.zip` ใน [PAR-210](https://linear.app/parinyadagon/issue/PAR-210) แล้ว ลิงก์หลักฐานด้านล่างเปิด issue นี้และระบุชื่อไฟล์ที่ต้องค้นใน archive ผลตรวจเดิมไม่เปลี่ยนและไม่มีการรันตรวจซ้ำในการย้ายนี้

หลักฐานจากการรันใหม่จัดเก็บตาม [กติกาหลักฐานการรัน](../../AGENTS.md#การจัดเก็บหลักฐานการรัน)

## Implementation และขอบเขต

[Intent factory](../../apps/frontend/features/transactions/model/transaction-intent.tsx) เปลี่ยน optional-field state เป็น union สี่ phase พร้อม `beginIntent`/`completeAttempt` ที่ pure และไม่ export transition API [Failure classifier](../../apps/frontend/features/transactions/model/transaction-failure.ts) คง precedence เดิมและให้ type ของ terminal failure ที่แคบลง Containers ของ [Income](../../apps/frontend/features/transactions/income/income-page-content.tsx) และ [Expense](../../apps/frontend/features/transactions/expense/expense-page-content.tsx) narrow phase เพื่อเลือก draft/options/outcome และส่ง props ให้ Views เดิม

| Phase | ข้อมูลและคำสั่งที่รับได้ |
|---|---|
| idle | เริ่ม intent ใหม่ได้; capture frozen payload, raw draft, options และ key ครั้งเดียว |
| pending | มี intent; start/retry ซ้ำไม่ส่ง request; completion ตรวจ generation ก่อน publish |
| unresolved | มี intent และ unknown/conflict failure; explicit retry ใช้ snapshot/key เดิม |
| settled | มี success หรือ rejected outcome; consume ครั้งเดียวแบบ synchronous แล้ว idle |

Provider สอง operation ยังคงอยู่ใต้ authenticated layout `current` ref อัปเดตก่อน React state และก่อน request reset/unmount เพิ่ม generation เพื่อ ignore late response ทั้ง success/failure ซึ่งไม่ abort HTTP หรือย้อน server write ไม่มี wire/schema/generated contract, workflow behavior, persisted cache หรือ orchestration extraction ของ PAR-213 เปลี่ยน

## Test cases ของ issue

Baseline [controller characterization](../../apps/frontend/features/transactions/model/transaction-intent.test.tsx) ร่วม existing Income/Expense page/navigation/HTTP/regression suites ผ่าน **7 files / 57 tests** ก่อนเปลี่ยน structure และรันชุดเดียวกันหลัง refactor ผ่าน **57/57**

| Test case | สถานะ | หลักฐาน |
|---|---|---|
| success และ validation rejection ให้ outcome/draft เดิม | ผ่าน | controller mailbox/field mapping; Browser ทั้งสองประเภทได้ 201 และ server 422 พร้อม raw draft เดิมและไม่มี write |
| double-submit มี intent เดียวและ retry key เดิม | ผ่าน | same-tick start/retry ก่อน render; Browser ส่ง form สองครั้งใน task เดียวแต่ POST ครั้งเดียว แล้ว explicit retry key/body/result เดิม |
| response สูญหาย/unknown เก็บ frozen payload/options และไม่เริ่มใหม่ | ผ่าน | frozen snapshot และ option retention tests; Browser abort response หลัง server commit แล้ว fields/labels ยัง locked และ reads ไม่ส่ง mutation ใหม่ |
| เปลี่ยนหน้าแล้วกลับ resolve intent/outcome ได้ | ผ่าน | navigation/off-page mailbox tests; Browser สลับ Income/Expense และรายการแล้วกลับมาได้ draft เดิม ทั้งสอง contexts resolve แยกกัน |
| session reset ล้าง synchronously และ ignore late responses | ผ่าน | direct tests ตรวจ reset ใน tick เดียวกันและ late success/failure ขณะ generation ใหม่ pending; Browser Logout ขณะ hold 201 แล้ว login ใหม่ไม่มี draft/intent/outcome กลับมา |
| beforeunload และ explicit retry พฤติกรรมเดิม | ผ่าน | Chromium แสดง dialog จริงและ dismiss แล้ว intent อยู่ต่อ; settled reload และ Logout ไม่มี warning; accepted full reload ทิ้ง memory โดยไม่มี automatic retry |

## Checks และหลักฐานใช้งานจริง

| Check ที่รันจริง | ผลและตำแหน่งหลักฐาน local ในรอบเดิมที่ไม่ commit |
|---|---|
| focused baseline/after ชุดเดียวกัน | ผ่าน 57/57; `.audit/par-210-baseline.log`, `.audit/par-210-focused.log` |
| `corepack pnpm test` ใน Frontend รอบสุดท้าย | ผ่าน **750 tests / 83 files** แบ่งเป็น static 175/4 และ runtime/component 575/79 ไม่มี fail/skip; `.audit/par-210-frontend-test-final.log` |
| `corepack pnpm lint` | ผ่าน zero-warning ESLint, typed deprecation และ package gate ตาม ESLint exception เดิม; `.audit/par-210-frontend-lint.log` |
| `corepack pnpm typecheck` | ผ่าน route type generation และ `tsc --noEmit`; `.audit/par-210-frontend-typecheck.log` |
| `corepack pnpm build` | ผ่าน production build และมี `.next/standalone/server.js`; `.audit/par-210-frontend-build.log` |
| `bash infra/app.sh generate-contracts` | ผ่าน Platform/Auth/Ledger generated files ไม่มี diff; `.audit/par-210-contracts.log` |
| Preview Compose build/start | ผ่าน Web/API/migrator builds, migration และ healthy services; `.audit/par-210-preview-final.log`, `.audit/par-210-preview-api-final.log` |
| `bash infra/app.sh smoke --mode preview` จาก checkout เจ้าของ Compose | ผ่าน TLS/Web/assets/liveness/readiness/routing/error envelope; `.audit/par-210-smoke.log` |
| scoped Playwright spec ด้านล่าง | ผ่าน **1 test** ที่รวม scenarios ของทั้งสองประเภท; `.audit/par-210-browser-submit-fix.log`, `.audit/par-210-browser-evidence.log` |
| focused lint ของ browser spec หลังแก้ selectors | ผ่าน; `.audit/par-210-browser-lint-final.log` |
| relative file links และ `git diff --check` | ผ่าน 206 targets ไม่มีไฟล์หาย; `.audit/par-210-doc-links.log` |

รอบแรกของ `pnpm test` ไม่ผ่านเพราะ deprecation setup hook เกิน 30 วินาที ได้ static 151 pass และ 24 ไม่ได้รันจาก hook failure Runtime suite ยังไม่เริ่มในรอบนั้น รันคำสั่งเดิมซ้ำผ่านครบโดยไม่เปลี่ยน assertions, timeout หรือ configuration รอบแรกของ browser collection ไม่ผ่านเพราะ `test.use` ของ trace/video อยู่ใน describe ย้ายเป็น top-level แล้ว Browser สองรอบถัดมาหยุดที่ selectors ของ Select text และ submit accessible name ขณะ Spinner แสดง แก้เฉพาะ tests ให้ตรวจ selected value กับ submit element แล้วรันผ่าน ไม่มี production behavior เปลี่ยนจากการแก้เหล่านี้

Worktree เรียก Preview lifecycle ตรง ๆ ไม่ผ่าน checkout ownership guard จึงใช้ Compose project จาก checkout เจ้าของเดิมกับ override `build.context` ของ Web/API/migrator เป็น worktree นี้ แล้วรัน smoke จากเจ้าของ project ไม่มี reset volumes หรือแก้ infrastructure source

เลือก browser test จาก Frontend directory หลัง Preview พร้อมแล้ว:

```powershell
$env:REF01_E2E = '1'
corepack pnpm test:e2e test/e2e/transaction-intent.spec.ts --workers=1
```

[Browser spec](../../apps/frontend/test/e2e/transaction-intent.spec.ts) opt-in เฉพาะ local HTTPS Preview ใช้บัญชี fixture ใหม่หนึ่ง identity ต่อ run และปิด trace/video ไม่มี cookie/session/CSRF export รอบเก็บหลักฐานใช้ `--reporter=list,json` แล้วคัดเฉพาะ attachment ที่มี field allowlist ไป [redacted evidence ใน `browser.json`](https://linear.app/parinyadagon/issue/PAR-210) JSON นี้มาจาก run ที่ผ่านจริง มี request/status/replay/row/balance results แปดรายการ ไม่รวม raw key/body หรือ credentials

Browser ใช้ `route.fetch` ส่งถึง Go API ที่เชื่อม PostgreSQL จริงก่อนตัด response เฉพาะฝั่ง browser บัญชีเริ่ม 100000 minor; Income +125075 และ Expense -25025 ทำให้ยอด **200050** และมีหนึ่ง row ต่อประเภทแม้ส่งแต่ละ intent สองครั้ง การ validate ฝั่ง server ใช้ fault injection ให้ `amountMinor=0` ได้ 422 ทั้งสองประเภท และ ledger/balance snapshot เท่าเดิม เป็นการทดสอบ error mapping ด้วย invalid wire input ไม่ใช่เส้นทาง submit ปกติของฟอร์ม

Accepted full reload ของ Expense อีก intent ทิ้ง memory แต่ server row ยังคงอยู่ ยอดเป็น 199050 หลัง Income ที่ response ถูก hold ระหว่าง Logout ยอดสุดท้ายเป็น 201050 และมีรวมสี่ rows Browser document replacement อาจ cancel held request จึงใช้ direct-controller generation tests เป็นหลักฐานการ suppress late completion ภายใน provider ไม่อ้างว่า Browser Logout scenario พิสูจน์ generation guard เพียงอย่างเดียว

ภาพจาก run เดียวกับ JSON ผ่านการอ่านจริงแล้ว แสดง [Income unresolved หลัง navigation/read/cancel unload ใน `income-unresolved.png`](https://linear.app/parinyadagon/issue/PAR-210) และ [Expense server validation พร้อม raw draft/field error ใน `expense-validation.png`](https://linear.app/parinyadagon/issue/PAR-210)

Comment review ลบ narration สี่บรรทัดรวม comment เดิมหน้า factory ไม่มี suppressions หรือ workaround flags Independent correctness reviewer แยกจาก implementer ใช้ **gpt-6.1-sol โมเดลเดียวกัน** ตาม AGENTS.md พบ Playwright collection blocker ซึ่งแก้แล้ว ไม่มี implementation finding ค้างอยู่ ไม่ใช่ model-diverse review

ไม่ได้รัน full Backend unit/PostgreSQL regression suite, `infra/app.sh check --database`, Linux/race/GitHub Actions, Safari หรืออุปกรณ์จริงในรอบ local นี้ Backend implementation ไม่เปลี่ยน และ browser test ไม่แทน owner acceptance หรือคำยืนยันว่า beforeunload แสดงในทุก browser/mobile scenario

## เกณฑ์ตรวจรับ

| เกณฑ์จาก issue | สถานะ |
|---|---|
| ผลในขอบเขตพร้อม behavioral regression tests | **ผ่าน**; union/transition functions, characterization และ browser cases ตามตารางข้างต้น |
| หนึ่ง PR ครบ implementation/tests/generated ที่ได้รับผล/docs ใน logical change เดียว | **ครบใน change เดิม**; source, tests, README/index, validation และ redacted evidence ส่งใน logical change เดียว; ปัจจุบันหลักฐานเดิมจาก `docs/product/evidence/ref-01` ทั้งหมดอยู่ใน attachment ของ PAR-210; generated contracts ไม่ได้รับผล |
| ผ่าน checks ที่ตรงขอบเขตพร้อมบันทึกผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รัน | **ผ่าน local checks** ตามตาราง พร้อมบันทึกรอบไม่ผ่านและสิ่งที่ยังไม่ได้รัน |
| owner review ยืนยันผลและ limitations ก่อนปิด Task/parent | **รอเจ้าของยืนยัน**; agent review ไม่แทน owner acceptance |

## แหล่งอ้างอิง

- [PRD](prd-thai.md), TXN-21 ถึง TXN-24 และข้อจำกัด beforeunload
- [Frontend Architecture](../architecture/frontend-architecture.md), state/session lifetime
- [Create Income/Expense workflow](workflows/07-create-income-expense/README.md)
- [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md)
