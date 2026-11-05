# Browser proof และผลตรวจรวมของ FT-18C

วันที่ 3 พฤศจิกายน 2026 สำหรับ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) และ parent [PAR-133](https://linear.app/parinyadagon/issue/PAR-133) ตาม [แผนตรวจรับ](ft-18c-validation-plan.md) และ [coverage matrix](ft-18c-coverage-matrix.md)

ช่วง 4 เสร็จในขอบเขต source และ focused readiness ของ R5–R8 ผล Actual HTTPS, Preview, PostgreSQL fixture และ browser journeys ณ จบช่วง 4 เป็น **NOT RUN** การมี assertions หรือ Playwright discovery ไม่ใช่ผลผ่าน browser ผลจริงที่รันภายหลังอยู่ใน [ผลช่วง 5](#ผลช่วง-5)

## ขอบเขตและโครงสร้าง

ใช้ branch `codex/ft18c-fresh-validation` ฐาน `7a478bb7b363107ee67533664657548a075b71cb` พร้อม test-only source ที่ยังไม่ commit รักษาผล [PostgreSQL ช่วง 3](ft-18c-postgres-validation.md) แยกจากผล Frontend ในรายงานนี้ ไม่เปลี่ยน production API, UI, migrations, configuration หรือ product timeout

ต่อจาก fixture, runtime binder, literal account oracle และ bounded await เดิม เก็บ B regression สำหรับ provider/session/revision/presentation และเพิ่มสามกลุ่ม C ที่เลือกผ่าน Playwright test title ได้ กรณีย่อยใช้ `test.step` และบัญชีใหม่ของ owner เดิม ไม่สร้าง campaign, acceptance compiler, catalog หรือ proof-ledger framework

กลุ่ม ownership ใช้สอง identities ส่วน archived history และ recovery ใช้กลุ่มละหนึ่ง รวม B เดิมเป็นห้าราย Default signup limit ใน [config loader](../../apps/backend/internal/platform/config/config_loader.go) คือห้าครั้งต่อชั่วโมง ช่วง 5 ต้องตรวจ configuration และ quota ที่เหลือจริงก่อนรัน ไม่ถือว่าแต่ละรอบมี quota เต็ม และไม่ reset หรือเปลี่ยน product policy เพื่อรัน tests

| ส่วน | ขอบเขต assertions ที่ต้องส่งมอบ |
|---|---|
| R5 Settlement และ failure attribution | รอ method/path receipt ก่อนอ่านผล ตรวจ status ภายหลัง รอ forwarded handlers และปิด owned contexts ก่อน cleanup ทุก outcome หาก quiescence ไม่ยืนยันให้ withheld เก็บ primary failure และ expected/actual/failed step |
| R6 Ownership และ archived history | Genuine foreign session, safe foreign/missing responses กับ unchanged protected rows, หก directed conversions, current original archived set, Transfer สอง legs, four-type archived Delete/Undo exact tuples และ Adjustment reason-only |
| R7 Loss, replay และ last-active | Forward real Archive/Delete ก่อนตัด delivery, อ่านล่าสุดก่อนตัดสินใจ, immutable no-op Reconcile replay และสาม last-active pairs ผ่านสอง contexts แบบ serial guard แยกจาก PG lock proof |
| R8 Selectors และ reads | Stale Expense/Transfer สอง roles/Reconcile, raw draft กับ zero effects, exact preference/deep-link ตาม contract, controlled mixed corpus และ actual admitted AsOf, Accounts failure ซ่อนยอดเก่าแล้ว explicit retry กลับ ready |

Data shape ใช้ `LiteralAccount` map เดิม, named financial tuple และ cleanup outcome แบบ passed/failed/withheld การอ่าน wire data ตรวจด้วย generated guards ก่อน assertions ไม่คำนวณ expected จาก production calculator หรือคัดลอก response มาเป็น oracle

Source เจ็ดไฟล์ที่ผูกกับ manifest ของรอบส่งมอบ:

- [Spec](../../apps/frontend/test/e2e/account-lifecycle.spec.ts) คง B และเพิ่ม C สาม tests โดยใช้ retries 0, workers 1 และ opt-in ของ binder เดิม
- [Fixture](../../apps/frontend/test/e2e/account-lifecycle-fixture.ts) เพิ่ม owned context/request settlement, exact mutation waits, conservative teardown และ test-source binding ก่อนกับหลังรัน คง B provider/session/revision/presentation flow
- [C journeys](../../apps/frontend/test/e2e/account-lifecycle-c-journeys.ts) เป็น source ใหม่เพียงไฟล์เดียว มี setup/assertions/failed step/cleanup ของสามกลุ่ม ไม่มี source production ใหม่
- [Await](../../apps/frontend/test/e2e/account-lifecycle-await.ts) เพิ่ม sticky settlement gate และ total deadline
- [Oracle](../../apps/frontend/test/e2e/account-lifecycle-oracle.ts) เพิ่ม financial tuple ที่รักษา microsecond instant และเทียบ ID/owner/version/lifecycle แยกใน journeys
- [Await tests](../../apps/frontend/test/account-lifecycle-await.test.ts) ตรวจ unresolved/rejected handlers และ work ที่เพิ่มระหว่าง settlement
- [Oracle tests](../../apps/frontend/test/account-lifecycle-oracle.test.ts) ตรวจสลับ roles และเวลาต่างหนึ่ง microsecond โดย reason/version เปลี่ยนได้ตาม operation

Mixed corpus เป็น controlled proof ใช้ owned SQL seeds สำหรับ future/pretracking และ guarded tombstone retention 24 ชั่วโมงเฉพาะ synthetic row เพื่อไม่ให้ background worker purge ก่อนอ่าน snapshot ตรวจ `deletedAt <= admitted.asOf < undoExpiresAt` จริง ส่วน public Delete/Undo ของ trigger และสี่ transaction types ใช้ product window 10 วินาทีเดิม ไม่เปลี่ยน policy หรือหยุด worker ข้อนี้ไม่ใช่หลักฐานว่า public API รับ pretracking date หรือมี Undo window 24 ชั่วโมง

## ผล focused checks

| การตรวจ | ผลจริง |
|---|---|
| Frozen dependency install | `corepack pnpm install --frozen-lockfile` ผ่าน ไม่เปลี่ยน lockfile |
| Existing focused baseline | Vitest ห้าไฟล์ 20 tests ผ่าน fail 0, pending 0 |
| R5 await/oracle checkpoint | Vitest สองไฟล์ 8 tests ผ่าน fail 0, pending 0 รวม unresolved handler และ rejection แบบ Error/undefined/null |
| R5 Frontend typecheck | `corepack pnpm typecheck` ผ่าน exit 0 |
| Final focused Vitest | ห้าไฟล์ **26 tests ผ่าน, fail 0, pending 0** เพิ่มหก tests จาก baseline |
| Final scoped ESLint | เจ็ดไฟล์ผ่าน exit 0 และ warnings 0 |
| Final typed deprecation lint | เจ็ดไฟล์ผ่าน exit 0 |
| Final Frontend typecheck | `next typegen && tsc --noEmit` ผ่าน exit 0 |
| Playwright discovery | พบ **4 tests ใน 1 spec** คือ B เดิมหนึ่งและ C ใหม่สาม ไม่เปิด browser |
| Source preservation | Production input hash ก่อน/หลังตรงกัน และ Go test source หกไฟล์ของช่วง 3 ไม่เปลี่ยน |
| Actual HTTPS/browser/full database check/CI | NOT RUN ในช่วงนี้ |

ผลต่างรอบมี tests ซ้ำกัน ไม่บวกจำนวนผ่านข้ามรอบ รันบน Windows amd64 โดยใช้ frozen dependencies เดิม ไม่มี Linux/browser/CI result ใหม่ เก็บ command arguments, exit codes และผลราย test ใน archive ด้านล่าง

คำสั่งจาก `apps/frontend` ที่ใช้ตรวจ source พร้อมส่งมอบ:

```powershell
corepack pnpm exec vitest run --config vitest.runtime.config.mts test/account-lifecycle.test.tsx test/account-lifecycle-await.test.ts test/account-lifecycle-oracle.test.ts test/retained-option-snapshots.test.tsx test/account-balance-admission.test.tsx
corepack pnpm typecheck
corepack pnpm exec playwright test test/e2e/account-lifecycle.spec.ts --list --workers=1
```

Scoped lint เรียก `corepack pnpm exec eslint --max-warnings 0` บนเจ็ดไฟล์ใน manifest และเรียกซ้ำด้วย `--config eslint.deprecated.config.mjs` สำหรับ typed deprecation checks ไม่รัน full infrastructure check หรือ build ในช่วงนี้

รอบระหว่างทำมี ESLint ไม่ผ่านเพราะ anonymous object variants สี่จุด แล้วแก้เป็น named types ต่อมา scoped lint พบ unused type import หนึ่งจุดและลบออก ส่วน intermediate integration typecheck เคยใช้ fixture checkpoint เก่ากับ journeys ใหม่จึงขาด `ownContext` เมื่อคัด source ครบแล้วผ่าน ผล `verified-*` เป็นรอบหลังแก้ครบ เก็บรอบไม่ผ่านไว้ ไม่ใช่ browser/product runtime failures และไม่ใช้ automatic retries ซ่อนผล

## Review และข้อจำกัด

ใช้ design candidates สาม entry และ independent cross-judge เลือก fixture scope กับสาม named groups เพื่อรักษาขอบเขตและ signup budget ทุก role ใช้ `gpt-6.1-sol` ตาม AGENTS.md จึงไม่มี model diversity Independent source review ให้ correctness GO และ comment review ไม่มี findings เป็น static/evidence review โดยผู้ตรวจแยกจากผู้เขียน ไม่ใช่การรัน browser ซ้ำโดย reviewer Final lint และ implementation reconciliation แก้ครบหลัง review ระหว่างทำ

คง B single-owner finally กับ C fixed multi-owner scope แยกกันเพื่อรักษาลำดับ B เดิม ส่วน critical settlement gate, context closure และ guarded cleanup ใช้ implementation เดียวกัน C cleanup ทำ secondary ก่อน primary และหาก secondary failed/withheld จะ withheld primary ด้วย

## หลักฐานส่งมอบ

Resources ของ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) มี attachment **FT-18C phase 4 browser proof source and focused readiness** ไฟล์ `par-238-phase4-browser-source-20261103.zip` ขนาด 62,762 bytes จำนวน 54 ไฟล์รวม manifest ซึ่งตรวจ 53 entries ดาวน์โหลดกลับแล้ว hash/ขนาดตรงครบทุก entry

```text
Attachment ID: 1a367fcb-d981-4455-855a-55264e4d0ee2
ZIP SHA-256: c4fb06435a42dd18db91013e9230143cd7bb2d288b40c1613d263d6c957901af
```

| หลักฐานใน archive | รองรับผล |
|---|---|
| `runs/verified-focused.json` และ `verified-*-summary.json` กับ logs | Final 26 tests, exit codes ของ scoped lint/typed lint/typecheck และ discovery สี่ tests |
| `runs/baseline-focused.json`, `r5-*`, `journeys-*`, `complete-*`, `final-*` | ประวัติ checkpoint และรอบไม่ผ่านที่แก้แล้ว ไม่ใช้แทน final verified source |
| `source/` กับ `source-manifest.json` | สำเนา tested source เจ็ดไฟล์และ SHA-256 รายไฟล์ |
| `production-preservation.json`, `final-qa.json` | Production hash ตรงกัน, source ช่วง 3 คงเดิม, ตรวจเอกสารเจ็ดไฟล์/335 relative targets/14 TC/6 AC/34 PRD IDs |
| `independent-review.txt`, `design.md`, `decisions.tsv`, `run-notes.txt` | ขอบเขต review, implementation reconciliation, ผลไม่ผ่านระหว่างทำ และข้อจำกัด |
| `environment.json`, `pnpm-version.txt`, `summary.json`, `manifest.json` | Environment, ขอบเขตส่งมอบและ package verification |

Runtime artifacts อยู่ใน ignored local output และ attachment เท่านั้น ไม่มี artifacts ถูก commit ไม่มี signed URL หรือ local artifact path เป็นลิงก์ถาวร ยังไม่มี root commit/push/PR และไม่มี merge

คำอธิบายใน sketch ไม่แทน product rules เช่น archived Reconciliation deep link คืน empty/invalid selection ตาม source ที่มีจริง ไม่สร้าง active fallback ขึ้นใหม่ และไม่เพิ่มข้อบังคับ disabled actions ที่ UI/PRD ไม่ได้กำหนด หากพบความขัดแย้งต้องรายงานก่อนเปลี่ยน expected

ช่วง 4 ไม่เริ่ม services, ไม่ bind runtime ใหม่ และไม่เปลี่ยน Compose ownership การส่งมอบ ownership, full `check --database`, Preview build, smoke และ actual browser อยู่ช่วง 5 ตามแผน Owner acceptance, commit/PR และการส่งตรวจผลรวมยังรอ

## ผลช่วง 5

สถานะระหว่างตรวจวันที่ 4 พฤศจิกายน 2026 บน base `7a478bb7b363107ee67533664657548a075b71cb` และ test source ที่ยังไม่ commit ผลรันช่วง 5 ครบสี่กลุ่มแล้ว แนบหลักฐานใน Resources และดาวน์โหลดกลับตรวจครบตามรายละเอียดด้านล่างของ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238)

| ส่วนที่ตรวจแล้ว | ผลจริงและขอบเขต |
|---|---|
| Full `check --database` วันที่ 3 พฤศจิกายน | Exit 0, Go 22 packages ผ่านและ 7 packages ไม่มี test files, contracts 86 artifacts, Frontend static 175 กับ runtime 3,432 รวม 3,607 tests ใน 119 files, lint, typecheck และ standalone build ผ่าน |
| Runtime และ HTTPS | ส่ง Compose ownership มา fresh checkout โดยรักษา volumes สี่ชุดและ configuration เดิม Capture/build/bind ผ่านหลัง rebuild API ที่ binder ปฏิเสธว่า cached image เก่า Verified HTTPS smoke ผ่านทั้งก่อน browser และหลังเริ่ม services เดิมกลับวันที่ 4 พฤศจิกายน |
| Production กับ test source | Production input hash `8ea5bd133b0b92cfcb21665657d068f0a647ab012d7e714c88d7c4fb45ecc86d` คงเดิม Full checks รันก่อนแก้ test harness ภายหลัง ไม่อ้างว่ารัน full checks ซ้ำบน final test source ใช้ focused 20 tests, lint, typed deprecation lint, typecheck และ actual probes กับ browser ที่ได้รับผลแทน |
| Data preservation หลัง B ล่าสุด | Preview สาม financial tables รวม 2,185 rows มี exact hashes ตรงก่อน handoff และ expired claims 324 รายการยังเท่าเดิม ไม่มี expired tombstones หรือ isolated schemas ค้าง Dev financial 349 rows หลัง full checks และ final readback มี exact hashes ตรง baseline Final readback ยืนยัน known fixture owners/resources ทั้งเจ็ดตารางเป็น 0, browser processes 0, services สี่ชุดใช้ IDs/images เดิม และ volumes สี่ชุดมี CreatedAt เดิม |

| Actual browser group | ผลล่าสุด |
|---|---|
| B lifecycle regression | **PASS** วันที่ 4 พฤศจิกายน run `7cbb88b2-79cb-4d81-b3f5-220bb7d6f146`, targeted exit 0, 45 receipts รวม cleanup, primary/failure เป็น null และ cleanup passed Root เปิดตรวจ screenshots ครบ 11 ภาพ ตรวจ presentation ห้า widths ทั้ง light/dark และ page health ไม่มี unexpected console หรือ framework errors โดยมี expected controlled-network console 18 รายการ |
| C archived history/conversions/Delete/Undo | **PASS** run `2476b809-d2cc-4e2f-b28f-c04e6bb21b6d`, 12 receipts รวม cleanup ใช้ C journeys hash `1be151e217d4413b88808b5f841a901f517ef9da0fdeeed8516d53f23c94b169` ผลของ successful R6 path ยังใช้ได้ เพราะการแก้ภายหลังจำกัดที่ R8 selector helper, ownership placeholder assertion และ failure reporting ซึ่งไม่ถูกเรียกใน successful history path ผู้ตรวจอิสระยืนยัน scope นี้แล้ว |
| C recovery/last-active/selectors/reads | **PASS** run `2fde289d-e32a-4e22-b1a0-f0ec3c8febe5`, targeted exit 0, 13 receipts รวม cleanup บน C source `6e2d9096…` ซึ่ง successful R7/R8 path ไม่เปลี่ยนจาก source ล่าสุด ครบ R7 และ R8 รวม stale selectors ทุก role, actual admitted mixed-AsOf Dashboard และ Accounts current-read hiding/retry รอบ failed ก่อนหน้าที่หยุดจาก locator/placeholder ยังเก็บไว้ตามจริง |
| C genuine cross-owner | **PASS** targeted exit 0 บน C source `5b71557a…` ใช้สอง genuine identities runs `00ad0ddc-f9d8-422e-9645-978fda6cb990` และ `27ab7e76-b1dd-44a8-a46d-5525fde17f64` ทั้งสอง directions ตรวจ foreign/missing 404, unchanged protected state และ browser privacy พร้อม cleanup passed ทั้งคู่ รอบ failed ที่ชน Next route announcer ยังเก็บไว้ |

แก้เฉพาะตัวทดสอบสองไฟล์ในช่วง 5 ไม่มี production API, UI, migrations, configuration, product timeout หรือ Undo window เปลี่ยน Fixture ปัจจุบัน SHA-256 `364388fffb8ce18d8f0c1c4b08c5dad5cbbfc916af77be290b369a5e41c42c38` และ C journeys `5b71557ad888eb9046b39b7b42d73c1300cb59476e7f8caefc58bc9b2a16999b` การแก้หลักมีดังนี้:

- ใช้ pending mutation WeakMap เดียว รับ terminal 204 และ authoritative forwarded response ที่ fetch พร้อมอ่าน body จบแล้ว โดยยังติดตาม handler แยก รอปิด owned contexts และคง sticky failure สำหรับ unknown abort
- จำกัด observer ที่ same-origin `/api/` mutations เพราะ POST ของ Next cache action ไม่เขียนข้อมูลการเงิน รอ onboarding ready ก่อนเดินต่อ
- ตรวจ options เฉพาะ list ที่ trigger เปิดผ่าน `aria-controls` รอ semantic close ตรวจ placeholder ใน SelectValue แทน icon ของ trigger และตรวจ error alert ใน main แยกจาก Next route announcer
- เก็บ failure actual ตามจริง รวม `null`, `0` และ `false` ไม่แทนด้วย success text ตรวจด้วย installed matcher และ AST ของ reporting code จริงแล้วสี่กรณีผ่าน

Root ทำซ้ำ settlement defect ด้วยผู้ใช้เดิมโดยไม่มี signup เพิ่ม ก่อนแก้มี observer promise ค้างแม้ forwarded Unarchive ตอบ 200 และ handler จบแล้ว หลังแก้ settlement ผ่าน ขณะ hold ยังมี handler ค้างตามที่คาด และ unknown abort ยัง withheld Independent source review, design candidates สาม entry กับ cross-judge และ comment audit ใช้ผู้ตรวจแยกจากผู้เขียน โดยทุก role เป็น `gpt-6.1-sol` ตาม override จึงไม่มี model diversity

เก็บ failed reports เดิมตามจริง รวม B ที่ functional assertions ผ่านแต่ cleanup withheld และ C ที่หยุดจาก test locators การกู้ fixture ใช้ exact identity, recorded snapshot, locks, quiescent API และ nonfixture fingerprint มีข้อผิดพลาดลำดับงานหนึ่งรอบที่ B2 cleanup ถูกเรียกก่อน reviewer ยืนยันรอบใหม่ จึงบันทึกเป็น post-execution audit ไม่อ้าง prior authorization Guard และ SQL readback ผ่าน ข้อมูลนอก fixture ไม่เปลี่ยน ส่วน B3 recovery รอ GO ก่อนรันตามลำดับแล้ว

ผลนี้ใช้ Windows และ Chromium emulation ไม่แทน Safari, physical devices, assistive technology หรือ full WCAG Console assertions เป็นของ B ไม่อ้างว่าทุก C group เก็บ console ครบ Fresh remote CI เป็น **NOT RUN** เพราะยังไม่มี push/PR และ runtime CI ตาม configuration ปัจจุบันเป็น **PAUSED** Local full checks ไม่ได้พัก runtime tests ส่วน Linux behavior และ race detector ไม่ได้รันใหม่ในช่วงนี้ Owner acceptance ยังรอ ช่วง 6 ยังไม่เริ่ม

ผลสี่กลุ่มมาจาก targeted runs ที่แยกได้ ไม่ใช่ invocation เดียวของ suite ที่ผ่านครบ B/recovery ใช้ C source `6e2d9096…` และ history ใช้ `1be151e2…` การแก้สุดท้ายจาก `6e2d9096…` เป็น `5b71557a…` มีเพียง alert locator ใน ownership หนึ่งบรรทัด จึงไม่เปลี่ยน successful paths ของอีกสามกลุ่ม ผู้ตรวจอิสระตรวจ exact diff และยืนยันขอบเขตการใช้ผลเดิมแล้ว

## หลักฐานช่วง 5 ที่ตรวจดาวน์โหลดกลับแล้ว

Resources ของ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) มี **FT-18C phase 5 full-stack validation and recovery evidence** ไฟล์ `par-238-phase5-validation-20261104.zip` ขนาด 1,823,448 bytes รวม 200 files กับ 199 manifest entries ดาวน์โหลดกลับ HTTP 200 ตรวจ ZIP CRC, ขนาดและ SHA-256 ทุก entry ตรงครบ

```text
Attachment ID: ab20c208-df71-4920-aa1a-524f178d3341
ZIP SHA-256: 004c1cb94c469c63dbc088566793debd0361b163cafd7418c48ed969e458109d
```

`summary.json` และ `browser/` รองรับผลสี่กลุ่ม `runs/` เก็บ full/focused checks และรอบไม่ผ่าน `checks/` มี binding, preservation, guarded recovery, causal probes และ visual audit `source-final/` กับ manifest ผูก source ล่าสุด 13 ไฟล์ `source-phase4/` ใช้เทียบ harness delta ส่วน `review.md` แยกขอบเขตผู้ตรวจกับ root runtime actor ไม่มี credentials, private journals หรือ raw financial snapshots แนบมา Runtime artifacts ไม่ถูก commit

ช่วง 5 เสร็จในขอบเขต checks, actual proof, cleanup และหลักฐาน ยังไม่มี root commit/push/PR/merge ซึ่งเป็นช่วง 6 Owner acceptance ของผลรวมยัง PENDING และไม่ปิด C หรือ parent จากผล agent/CI
