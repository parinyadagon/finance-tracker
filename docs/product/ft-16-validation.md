# FT-16 Transfer และการเปลี่ยนประเภทธุรกรรม

งาน [PAR-131](https://linear.app/parinyadagon/issue/PAR-131) วันที่ 20 ตุลาคม 2026. เอกสารนี้เป็นรายงาน focused checks และแผนตรวจจริงที่ยังรอ ไม่ใช่ owner acceptance. ใช้ [PRD](prd-thai.md), [Transfer workflow](workflows/08-transfer/README.md), [Edit workflow](workflows/09-edit-transaction/README.md), [Backend README](../../apps/backend/README.md), [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md) เป็นแหล่งอ้างอิง.

## ขอบเขตที่มี source implementation

Backend เพิ่ม `POST /api/transactions/transfer` แบบ idempotent และ complete replacement edit สำหรับ Income/Expense/Transfer. หนึ่ง Transfer มี ID เดียว ทั้งสอง account effects, usage markers และ replay metadata อยู่ transaction เดียว. Edit คง ID และเพิ่ม version ครั้งละหนึ่ง ล็อก account union แบบเรียง ID และเก็บ original archived account set ทั้งสอง roles ได้. Generic Delete/Undo เดิมใช้กับทั้งรายการ.

Frontend เพิ่ม route `type=transfer`, Container/View/schema/provider, browser/server reads และ generated creation validator. Source-only preference ไม่เลือก destination ให้อัตโนมัติ. Editor ใช้ schema-derived variants, แสดง source/destination จริง, ไม่ส่ง fields ที่ไม่ใช้ และคง original subsecond instant เมื่อ wall-clock input ไม่เปลี่ยน. Shared intent/orchestration/read-admission และ recovery reducer เดิมยังถือ state ตาม lifetime เดิม. Unknown PATCH อ่าน latest ก่อนตัดสินใจโดยไม่ replay mutation อัตโนมัติ.

## ผลตรวจระหว่างพัฒนา

คำสั่ง Frontend รันจาก `apps/frontend` ด้วย project pnpm 10.30.3, `NODE_OPTIONS=--max-old-space-size=2048` และไม่เกินสอง workers. คำสั่งที่ระบุ pass เป็นผลรันจริง; logs อยู่ local ignored artifacts และยังไม่ได้แนบ issue/PR ในช่วงส่งมอบส่วน Frontend.

| การตรวจ | ผล | ขอบเขตและข้อจำกัด |
|---|---|---|
| `corepack pnpm exec vitest run features/transactions/transfer/transfer-schema.test.ts` ก่อนมี module | FAIL ที่คาดหมาย | Missing-feature module red, 0 tests; ไม่อ้างเป็น behavioral assertion red |
| Focused Transfer/edit/schema-pilot/detail run | PASS | 9 files / 594 tests ใน checkpoint ระหว่างพัฒนา; ครอบคลุม role/conversion/recovery และ baseline compatibility |
| Runtime integration รอบแรก | FAIL | Fixture ขาด CSRF และ static named-type hook timeout; เก็บผลเดิมและแก้ fixture โดยไม่เพิ่ม timeout |
| `corepack pnpm exec vitest run test/named-object-types.test.ts --maxWorkers=1` | PASS | 52 tests; รันแยกจาก runtime หลัง timeout เดิม |
| `corepack pnpm typecheck` | PASS | Next typegen และ TypeScript ของ source release; แก้ captured unknown ของ baseline count ด้วยค่าที่ผ่าน guard แล้ว |
| `corepack pnpm exec vitest run features/transactions app/income-route.test.tsx app/transaction-edit-route.test.tsx app/transfer-route.test.tsx test/schema-pilot.test.ts test/transaction-detail-boundaries.test.ts test/transaction-response-schema.test.ts test/transfer-generated-contract.test.ts` | FAIL แล้ว reconcile | 42 files / 1940 tests ผ่าน; 1 assertion เดิมคาด edit links 2 ตัว แต่ Transfer ทำให้เป็น3 จึงแก้ expectation ให้รวม Transfer และยังไม่รวม Adjustment |
| `corepack pnpm exec vitest run features/transactions/list/transaction-list-view.test.tsx features/transactions/api/transfer-api.test.ts features/transactions/transfer/transfer-schema.test.ts app/transfer-route.test.tsx` | PASS | 4 files / 32 tests หลัง reconcile assertion เดิม ไม่มี product failure ค้างจาก focused sweep |
| `corepack pnpm exec vitest run test/feature-boundaries.test.ts test/runtime-boundaries.test.ts test/deprecated-gates.test.ts --maxWorkers=1` | PASS | 3 files / 123 tests รันแยกจาก runtime |
| `corepack pnpm lint` | PASS | ESLint zero-warning, typed deprecation และ package metadata; known pinned ESLint9 exception เดิม |
| `corepack pnpm exec playwright test test/e2e/transfer.spec.ts --list` | PASS เฉพาะ collection | 1 reusable test collect ได้ ไม่เปิด browser และไม่อ้าง behavioral acceptance |
| Markdown file targets และ `git diff --check` | PASS | 317 relative file targets ในเอกสาร5ไฟล์ ไม่มี target หาย; ตรวจ heading/table/fences และ diff ตามจริง |
| Backend real PostgreSQL / HTTP / generated contracts | PASS ตาม Backend checkpoint | ส่งมอบก่อนเริ่ม Frontend; root ต้องรวมหลักฐานและ final aggregate อีกครั้งก่อนส่งตรวจ |
| Official `preview`, `smoke --mode preview` และ FT16 Playwright | NOT RUN | เป็น gate ถัดไปหลัง focused handoff; ห้ามใช้การ collect spec แทนผล browser |
| Full local aggregate / build / contract drift หลังรวม Frontend | NOT RUN | root รันต่อหลัง Frontend หยุดเขียน |
| CI runtime / real Safari hardware | NOT RUN | ไม่อ้าง local focused tests แทน CI หรือ Safari |
| Owner acceptance | PENDING | ต้องให้เจ้าของยืนยัน implementation ใหม่ก่อนติ๊กเกณฑ์รวม |

## Reusable HTTPS oracle

[transfer.spec.ts](../../apps/frontend/test/e2e/transfer.spec.ts) และ [transfer-fixture.ts](../../apps/frontend/test/e2e/transfer-fixture.ts) เป็น opt-in `FT16_E2E=1` สำหรับ official `https://preview.finance-tracker.localhost` เท่านั้น. ใช้ `FT16_OWNER_IDENTIFIER`/`FT16_OWNER_PASSWORD` กับ `FT16_FOREIGN_IDENTIFIER`/`FT16_FOREIGN_PASSWORD` ระบุ `FT16_OWNER_REGISTER=1`/`FT16_FOREIGN_REGISTER=1` เมื่อต้องสมัครด้วย provided credentials ใน run แรก; ค่าเริ่มต้นของ provided credentials คือ login เพื่อรันซ้ำโดยไม่สมัครเพิ่ม หรือสุ่ม credentials แล้วสมัครไม่เกินสองผู้ใช้ต่อ run. ไม่ลด auth quota, ไม่ reset counters, ไม่ seed SQL และไม่แก้ infrastructure. New account pair เริ่มผ่าน public API เป็น A=100000/B=200000 minor units; เก็บ unfiltered transaction count ก่อนสร้างบัญชีและตรวจทุกขั้นว่าไม่มี opening Income/fee/extra row ที่หลุด marker.

| ขั้นตอน | T1 version | A | B | รวม A+B | จำนวนรายการใหม่ที่ยังไม่ลบ |
|---|---|---|---|---|---|
| เปิดบัญชี A/B | ไม่มี | 100000 | 200000 | 300000 | 0 |
| T1 A → B100 | 1 | 90000 | 210000 | 300000 | 1 |
| T2 B → A40 | 1 | 94000 | 206000 | 300000 | 2 |
| แก้ T1 เป็น150 | 2 | 89000 | 211000 | 300000 | 2 |
| Transfer → Income150 เข้า B | 3 | 104000 | 211000 | 315000 | 2 |
| Income → Expense150 ออกจาก A | 4 | 89000 | 196000 | 285000 | 2 |
| Expense → Transfer150 A → B | 5 | 89000 | 211000 | 300000 | 2 |
| Transfer → Expense150 ออกจาก A | 6 | 89000 | 196000 | 285000 | 2 |
| Expense → Income150 เข้า B | 7 | 104000 | 211000 | 315000 | 2 |
| Income → Transfer150 A → B | 8 | 89000 | 211000 | 300000 | 2 |
| Delete T1 | ไม่อ่าน detail ของรายการลบ | 104000 | 196000 | 300000 | 1 |
| Undo T1 | 10 | 89000 | 211000 | 300000 | 2 |

Spec สร้าง T1 ผ่าน UI โดย `route.fetch` commit จริงก่อน abort response แล้วเปลี่ยน route/กลับมา explicit retry. ตรวจ double-submit, frozen key/body/result, one row และ changed-body409. การแก้150ทำผ่าน UI พร้อม commit/abort แล้ว latest-read resolution โดยไม่มี PATCH ซ้ำ. หก directed conversions ทำผ่าน editor จริงทุกครั้ง ตรวจ same ID/version+1, reference/null category และ unchanged instant. Delete/Undo ใช้ UI ภายในเวลา10วินาที แล้วตรวจ durable reload.

มี keyboard submit, desktop1440, form320 และ mobile390 captures, page identity/overlay/overflow checks, current account balances และ Dashboard total จาก baseline อื่นที่ไม่เปลี่ยน พร้อม two-owner GET/PATCH/DELETE404 โดยส่ง valid own references ของ foreign user. Session probe ใช้บัญชี C/D แยกที่เริ่ม0 เพื่อไม่เปลี่ยน A/B oracle; commit201จริง, hold แล้ว fulfill หลัง Logout/reset, ยืนยันไม่มี beforeunload dialog และ fresh login ไม่มี stale intent/success. การลองนี้ตรวจ normal logout/document flow ส่วน synchronous provider reset กับ late result ที่ mounted ใช้ source unit test เสริม ไม่อ้างเป็น same-document native delivery proof.

ปิด automatic screenshots/video/trace ขณะ credentials ถูกกรอก มีเฉพาะ safe screenshots ที่เลือกหลัง login และ JSON receipts ของ expected/actual amounts, ID/version/count และ wire equality booleans. ไม่แนบ headers, cookies, storage state, passwords, raw key/body หรือ Undo token. Runtime artifacts อยู่ ignored output directory และยังต้อง redact/upload/read-back ผ่าน PAR-131 หรือ PR ก่อนอ้างว่าหลักฐานครบ.

## เกณฑ์ที่ยังรอ

- [x] รัน final focused checks และบันทึก command/exit พร้อมผลจริง โดยแยก first failures กับ focused reruns.
- [ ] รัน official HTTPS Preview + smoke + reusable FT16 spec และเทียบ receipts กับ oracle.
- [ ] รัน full local checks/build/contracts และ independent review หลังรวมทุกส่วน.
- [ ] แนบหลักฐานที่ redact แล้วใน PAR-131/PR และตรวจว่าเปิดได้จริง.
- [ ] เจ้าของทดลองใช้และยืนยันผลรวมของ implementation ใหม่.
- [ ] เปิด PR target `main` และหยุดก่อน merge ตามขอบเขตงาน.
