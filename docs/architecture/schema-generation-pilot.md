# Schema generation compatibility pilot

[PAR-225](auth-platform-response-validation.md) เพิ่ม Auth/Platform roots และย้าย production shape guards ที่เหลือแล้ว โดยคง transport relations และ safe projection. Catalog ปัจจุบันมี 19 roots. ผล migration นี้แยกจากประวัติ pilot ด้านล่าง.

[PAR-223](transaction-response-validation.md) เพิ่มเก้า Transaction roots สำหรับ create, categories, Summary/Page, filter options, preferences และ Delete. Catalog ปัจจุบันมี 11 roots และ generated inventory 38 artifacts. Renderer เดิน nested DTO occurrences แยกกัน ส่วน compiler รักษา native `Array.every` semantics ผ่าน `x-ecmascript-array-every`. รายละเอียดการต่อยอดนี้แยกจากผล pilot ในอดีตด้านล่าง.

[PAR-221](https://linear.app/parinyadagon/issue/PAR-221) เพิ่ม pipeline และ validator pilot ของ `TransactionDetailResponse`. [PAR-222](transaction-detail-validation.md) ย้าย production GET/PATCH/Undo/conflict ให้ใช้ standalone validator ผ่าน public predicate เดิมแล้ว โดยคง safe snapshot projection และ operation checks. [PAR-224](https://linear.app/parinyadagon/issue/PAR-224) เพิ่ม AccountSummary root และย้าย shared Account boundary ให้ใช้ generated validator ตาม [Account migration](../product/account-schema-validation.md). ผลของทั้งสอง migration แยกจากประวัติ pilot ด้านล่าง. [DEC-0010](../decisions/0010-generated-schema-compatibility-pilot.md) คงสถานะ `accepted` ตามคำยืนยันเจ้าของวันที่ 11 ตุลาคม 2026

## Source และ artifacts

| ตำแหน่ง | หน้าที่ |
|---|---|
| [Transaction DTO](../../apps/backend/internal/ledger/adapter/http/transaction_dto.go), [Account DTO](../../apps/backend/internal/ledger/adapter/http/account_dto.go) | Wire fields และ embedded Summary เดิม |
| [Build renderer](../../apps/backend/internal/platform/contractschema/renderer.go) | `For[T](name, refine)` ผูก actual type กับ callback; reflect fresh schema ต่อ root, derive flattened fields/pointer nullability |
| [Detail overlay](../../apps/backend/internal/ledger/adapter/http/contracts/transaction_detail_schema.go) | Endpoint constraints; checked lookup ปฏิเสธ target ที่หายหรือเปลี่ยน primitive |
| [Account overlay](../../apps/backend/internal/ledger/adapter/http/contracts/account_summary_schema.go) | Constraints ของ AccountSummary boundary เดิม แยกจาก Detail; ไม่เพิ่ม request/domain validation |
| [CLI catalog](../../apps/backend/cmd/contractschema/registry.go) | Explicit entries; derive DTO symbol และ package จาก actual type ไม่กำหนด TS module ซ้ำ |
| [Go CLI](../../apps/backend/cmd/contractschema/main.go) | Render ทุก root เรียงตาม artifact name และเขียน versioned registry |
| [tygo config](../../apps/backend/tygo.yaml) | Existing package/output mapping ของ Platform/Auth/Ledger |
| [Generation tool](../../apps/frontend/tools/contracts.mjs) | Generate-to-temp, derive declaration imports จาก exact tygo package mapping, ตรวจ exported DTO จาก emitted TypeScript AST, compile, manifest และ complete inventory/byte comparison |
| [Build compiler](../../apps/frontend/tools/schema-pilot-compiler.mjs) | Ajv2020 8.20.0, formats 3.0.1 ผ่าน alias และ finite Date.parse keyword |
| [Manifest](../../apps/frontend/lib/api/generated/contracts-manifest.json) | Sorted source/output hashes และ pins/options ไม่มี timestamp, machine path หรือ self hash |
| [Production Detail predicate](../../apps/frontend/lib/api/transaction.ts) | `unknown → TransactionDetailResponse` ผ่าน root-object policy และ emitted function เดียวกันใน browser/server; pilot wrapper ถูกลบใน PAR-222 |
| [Account production predicate](../../apps/frontend/lib/api/account.ts) | Named alias ของ generated AccountSummary validator และ native list traversal; conflict projection อยู่ error parser เดิม |

Schema เป็น Draft 2020-12 Shape ของ Detail มี 15 top-level fields ตาม DTO Required มาจาก JSON tags ส่วน pointer nullability มาจาก actual flattened fields Overlay ไม่สร้าง field inventory อีกชุด แต่ละ root มี schema tree ของตนเอง Production HTTP packages ไม่ import renderer/overlay และไม่มี DTO `JSONSchemaExtend` method

Ajv/formats เป็น build/test dependencies Alias `schema-ajv-formats: npm:ajv-formats@3.0.1` คง optional resolver formats 2.1.1 เดิม ไม่มี peer override Form imports ยังคง `@hookform/resolvers/zod` Compiler ใช้ strict mode และปิด coercion/defaults/property removal ผล emit เป็น ESM ที่ไม่มี runtime imports, require, eval หรือ new Function Generation ปฏิเสธ output ที่ต้องใช้ dependency/dynamic compilation เพิ่ม

## Regenerate และ drift gate

จาก repository root ใน Git Bash:

```bash
bash infra/app.sh generate-contracts
bash infra/app.sh check
```

`generate-contracts` install frozen lockfile แล้วสร้าง TypeScript, registry, schemas, validators และ declarations ครบใน temporary directory ก่อน publish การ publish หลายไฟล์ไม่ atomic เมื่อ process ถูกหยุด ให้ rerun เพื่อ repair; `check` ตรวจ mixed output ได้ Stale files ลบเฉพาะภายใน managed root ที่ตรวจ containment และ symlinks แล้ว

`check` regenerate ลง temporary tree โดยไม่เขียน checkout แล้วเทียบ complete file set และ bytes รวม manifest จับ missing/deleted, changed, extra/stale, DTO/metadata drift และ tygo output rename [CI](../../.github/workflows/ci.yml) ใช้ `infra/app.sh check` เดียวกัน

Fingerprints รวม local Go CLI dependency closure จาก `go list`, non-test Go files ของทุก tygo-configured HTTP package, Backend/tools module pins, tygo config, Frontend package/lockfile และ generator/compiler source เพิ่ม/ลบ metadata file จึงเปลี่ยน input inventory แม้ schema bytes คงเดิม Normalize CRLF เป็น LF เฉพาะ source hashes ส่วน output bytes เทียบจริง ข้อแลกเปลี่ยนคือ implementation-only edits ใน source packages ทำให้ต้อง regenerate manifest ด้วย

## Compatibility matrix

[Fixtures](../../apps/frontend/tools/schema-pilot-fixtures.mjs) แยก JSON responses กับ direct JavaScript values [Tests](../../apps/frontend/test/schema-pilot.test.ts) เทียบ [frozen historical baseline](../../apps/frontend/test/fixtures/transaction-detail-baseline.ts) กับ [production predicate](../../apps/frontend/lib/api/transaction.ts) และตรวจ input immutability โดยไม่ผ่อน tests เดิม ตารางนี้ระบุ acceptance ที่ต้องรักษา ส่วนผล production proof อยู่ในหัวข้อ validation

| Boundary / กรณี | Acceptance ที่คงไว้ |
|---|---|
| Detail missing/null | ทุก field required แต่ pointer IDs/labels/note รับ null; Income ต้อง source null และ destination/category non-null ส่วน Expense กลับด้าน source/destination |
| Primitive enum | income/expense/transfer/adjustment; array/object/scalar ที่ชนิดผิดถูกปฏิเสธ |
| Detail UUID | ASCII hex pattern เดิม รับ uppercase/nil UUID โดยไม่เพิ่ม version constraint |
| Detail amount | Positive decimal string 1–14 digits; leading zeros รับและ precision คงเดิม; zero/signed/decimal/non-ASCII/whitespace ปฏิเสธ |
| Detail version | Integer 1–2147483647 ไม่ coerce string/fractional/null |
| Labels/note/archived | Required nullable strings รวม string ว่าง และ required boolean flags |
| Additional fields | รับโดยไม่ strip; safe conflict snapshot ใช้ allowlist เดิม |
| Malformed conflict snapshot | คง valid HTTP envelope และละทิ้ง optional snapshot; valid snapshot extras ไม่รั่ว |
| Direct JavaScript | เทียบ undefined/NaN/Infinity/BigInt/inherited/null-prototype แยกจาก JSON และตรวจ properties/prototype ไม่เปลี่ยน |
| Summary/page | Baseline รับ opaque IDs, signed amount และ positive safe-integer version ห้าม inherit Detail constraints; [PAR-223](transaction-response-validation.md) ย้าย production boundary แล้ว |
| Filter options | Accounts cash/bank/e_wallet; categories income/expense แม้ใช้ shared Go option struct; [PAR-223](transaction-response-validation.md) แยก nested occurrences และย้าย production boundary แล้ว |

Timestamp ใช้ regex เดิมกับ `Number.isFinite(Date.parse(value))` ผ่าน `x-ecmascript-date-parse` ไม่ใช้ strict date-time แทน Tests ใช้ pinned ajv-formats แยกและทดสอบ standalone format dependency integration จริง ตัวอย่าง `2026-02-30T12:00:00Z` และ `2025-02-29T12:00:00Z` ถูก baseline Date.parse normalize แต่ standard format ปฏิเสธ ส่วน lowercase t/z ไม่ผ่าน baseline lexical pattern แม้ standard format รับ ความต่างกับ [PRD §12.4](../product/prd-thai.md#124-api-contract) อยู่ [PAR-226](https://linear.app/parinyadagon/issue/PAR-226) ไม่มี semantic correction ใน PAR-221 Date.parse ขึ้นกับ ECMAScript host จึงต้องเทียบ frozen baseline/production บน host เดียวกัน

ตรวจรอบสุดท้าย 72 Markdown files / 945 relative target paths ไม่มี target หาย และ `git diff --check` ผ่าน การตรวจนี้เป็น manual source validation แยกจาก browser proof ไม่ใช่การตรวจ anchors ทั้งหมด

## การต่อยอดสองสาย

เพิ่ม entry ใน CLI catalog โดยผูก actual DTO กับ overlay ของ boundary นั้น Renderer/Node emitter วนทุก entry และ resolve exact Go package กับ tygo config ไม่มี fallback ไป Ledger Missing/ambiguous owner หรือ path escape ทำให้ generation fail หลัง resolve owner แล้ว Node emitter ใช้ TypeScript AST ของไฟล์ที่ tygo สร้างใน temporary tree ตรวจว่ามี exported interface หรือ type alias ชื่อเดียวกับ registry DTO ก่อน emit validator/declaration หาก DTO อยู่ในไฟล์ที่ tygo exclude หรือไม่มี export generation จะ fail โดยไม่อาศัย `skipLibCheck`

PAR-222 และ PAR-224 ย้าย Detail กับ Account production boundaries แล้ว โดยใช้ entrypoints เดิมของแต่ละชนิด. เมื่อนำสองสายมารวมให้ regenerate และตรวจผลทั้งชุด ไม่เลือก ours/theirs ให้ manifest หรือคัด hashes ข้าม branch. [PAR-223](transaction-response-validation.md) เพิ่ม Transaction Summary/Page/filter/preferences/create/Delete โดยใช้ nested DTO occurrences และ compiler keyword สำหรับ native array traversal.

## Validation ของ PAR-221 และข้อจำกัด

วันที่ 11 ตุลาคม 2026 ตรวจ implementation ของ PAR-221 ตามตารางนี้; ผลหลัง production adoption อยู่ใน [PAR-222 validation](transaction-detail-validation.md) ผลรอบที่ยกเลิกวันที่ 10 ตุลาคมไม่ใช่หลักฐานของ source นี้

| การตรวจ | สถานะรอบปัจจุบัน |
|---|---|
| Focused Go renderer/overlay/CLI และ architecture gate | หลังแก้ review ผ่าน `go test -count=1 -json ./cmd/contractschema ./internal/platform/contractschema ./internal/ledger/adapter/http/contracts` รวม 6 top-level tests / 17 test-and-subtest passes ไม่มี fail/skip และ `go run ./cmd/archcheck` exit 0 |
| Generation สองครั้ง/inventory/drift/immutable failure/compatibility | หลังแก้ review ผ่าน 462 tests ใน 2 files ด้วย `corepack pnpm exec vitest run test/schema-pilot.test.ts test/contracts-generation.test.ts` รวม negative excluded `PublicError` และ positive `ErrorResponse`; `bash infra/app.sh generate-contracts` exit 0 สร้าง 8 artifacts และ tygo TS ทั้งสามไฟล์ไม่มี diff |
| Frontend lint/typecheck | หลังแก้ review `corepack pnpm lint` และ `corepack pnpm typecheck` ผ่าน exit 0 ทุก ESLint/deprecation/package gates โดยคง ESLint 9 exception เดิม |
| Full infrastructure check/Next production build | ก่อนแก้ review ผ่าน `bash infra/app.sh check` exit 0 รวม static 175 tests ใน 4 files และ runtime 1,098 tests ใน 85 files พร้อม Next production build; หลังแก้ review ผ่าน targeted checks ข้างบนและ production proof/final ordinary build exit 0 |
| Production Next browser/server/CSP proof | Root รัน `node tools/schema-pilot-proof.mjs` จริงบน Node 24.21.0/Chromium 153.0.8010.12: 222 fixtures (213 JSON + 9 direct JS) ตรง baseline ทั้งสอง host ไม่มี page error, CSP เดิมบล็อก Function และ actual client chunk มี emitted validator ไม่มี compiler/Node fs; ปิด browser/server ลบ route แล้ว final ordinary build ผ่าน |
| Overhead/profile | Profile แยกจาก unprofiled run ผ่าน exit 0: 40 samples/12.52 ล้าน calls, accepted/rejected/checksums ตรงกันและ 0 exceptions; adoption verdict inconclusive ตามข้อจำกัดด้านล่าง |
| GitHub Actions/Linux/database integrations/owner acceptance | ก่อนเปิด PR ยังไม่ได้รัน remote CI; ผล final commit ติดตามใน PR/issue ไม่อ้างว่า local database integrations ผ่านเมื่อไม่มี prerequisites; owner ยืนยัน DEC-0010 แล้ว; PR/parent owner acceptance ยังรอ |

[Proof tool](../../apps/frontend/tools/schema-pilot-proof.mjs) สร้าง disposable Server Page กับ Client Component เพื่อ import validator จริงบน production Next ภายใต้ CSP เดิม เทียบ corpus ทั้งสอง host และให้ Client Component ลอง Function เพื่อยืนยัน CSP หลังรันปิด browser/server ลบ route และ regenerate route types ภาพ/report/logs เป็น ignored local artifacts

[Overhead tool](../../apps/frontend/tools/schema-pilot-overhead.mjs) แยก modeled success-heavy Detail 95% valid จาก invalid-heavy compatibility corpus โดยไม่อ้างว่าเป็น traffic จริง วัด predicate และ JSON.parse + predicate อย่างละ 5 alternating samples ต่อฝั่ง พร้อม CPU, accepted/rejected/exception counts และ checksum มี fresh-process import interval กับ raw/gzip module bytes ผลนี้ไม่แทน HTTP/DB/UI latency หรือ incremental production bundle delta ต้องรายงาน noise/ข้อจำกัดก่อนใช้ตัวเลขตัดสินใจ

ผล unprofiled บน Windows/Ryzen 5 2600/Node 24.21.0 ตารางแสดง median milliseconds ต่อ sample ของ baseline → pilot ไม่ใช่ latency ของ HTTP request:

| Corpus / calls ต่อ sample | Predicate only | JSON.parse + predicate |
|---|---|---|
| Modeled 100 Detail, 95 valid / 200,000 calls | 367.9 → 268.7 ms | 913.9 → 857.8 ms |
| Compatibility 213 cases, 40 valid / 426,000 calls | 525.1 → 578.5 ms | 1,463.2 → 1,515.1 ms |

Predicate ranges ทับซ้อนบางส่วน; parse regions ของสอง workloads เปลี่ยนไปคนละทิศทาง จึงไม่มีข้อสรุป adoption หรือ end-to-end speedup Fresh-process import interval ไม่รวม startup/transpile มี median 3.85 → 5.51 ms; emitted validator 27,536 raw / 3,883 gzip bytes เป็น module size ไม่ใช่ incremental Next bundle delta CPU/wall ratios ของ timed regions มี median 0.995 ใกล้หนึ่ง logical CPU; profile ของ whole process พบ measured loop/parse/counters, baseline และ generated validation เป็น hot paths แต่ไม่แยก native parse กับ harness ได้ทั้งหมด ไม่ใช้ profiled timings คำนวณผล ตารางใช้ unprofiled run แยกที่ไม่มี build/test suite ของ task นี้รันพร้อมกัน Windows loadavg ไม่รองรับ และยังมี machine noise/JIT/cache ของ process เดียวกัน

จาก `apps/frontend`:

```bash
node tools/schema-pilot-proof.mjs
node --cpu-prof --cpu-prof-dir=../../infra/.state --cpu-prof-name=par-221-overhead.cpuprofile tools/schema-pilot-overhead.mjs
node tools/schema-pilot-overhead.mjs
```

หลักฐานรอบปัจจุบันแนบที่ [PAR-221](https://linear.app/parinyadagon/issue/PAR-221) ก่อนส่งตรวจ ได้แก่ archive ของ logs/reports/profile/screenshot และ independent review พร้อม inventory/checksums ไม่มีหลักฐานการรันใน commit DEC-0010 accepted หลังเจ้าของยืนยัน; PR ยังหยุดก่อน merge และ parent PAR-220 ยังต้องตรวจรับ migration ผลรวม
