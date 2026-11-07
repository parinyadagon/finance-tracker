# FT-19B Category lifecycle UI validation

งาน [PAR-240](https://linear.app/parinyadagon/issue/PAR-240) เพิ่ม Category Settings UI ตาม CAT-01–12/SET-02 บน FT-19A ที่ merge เข้า main แล้ว เริ่มจาก commit `1771640fc58306582ef1310fbadbc644564f63a6` บน branch `codex/ft19b-category-lifecycle-ui` ส่งแบบ local commit และหยุดก่อน push/PR ตามคำสั่งเจ้าของ ไม่ใช้ผลอัตโนมัติแทน owner acceptance หรือผลรวม FT-19C/parent

## ขอบเขต implementation

Server Page ทำ initial reads/redirect ส่วน Category Container/hook ถือ reducer ของ intent/phase และ RHF draft ชุดเดียว View/dialogs รับ props และไม่เรียก API ใช้ generated request/response validators กับ safe Category/conflict projections และ exact target/type/state/version boundary สี/icon derive จาก generated request JSON schema ชื่อ mirror Go White_Space, NFC, 1–50 codepoints, no NUL/invalid Unicode ส่วน full Unicode case-fold uniqueness ให้ API เป็น authority

Create/Edit/Archive/Unarchive/Delete รอผล API ก่อนเปลี่ยนรายการ หมวดระบบ `อื่น ๆ` จำกัดเฉพาะ rename/archive/delete; seeded หมวดทั่วไปยังใช้ lifecycle ได้ Recovery แยก explicit read, adoption และ new submit โดยไม่ replay อัตโนมัติ Unknown network/protocol/5xx ต้องอ่านก่อนตัดสินใจใหม่ การพบชื่อเหมือนกันหรือไม่พบหมวดไม่พิสูจน์ว่า command เดิม commit

Known same-session success ใช้ shared revision/invalidation เดิมรวม Category Settings และยัง invalidate หลัง Container unmount ส่วน session reset ล้าง draft/dialog ซ่อนข้อมูล session เดิม และกั้น late results ไม่มีการเปลี่ยน transaction providers, financial policies หรือ CSRF bootstrap/abort/retry

## ผลตรวจราย Test case

ผลทางเทคนิคด้านล่างผ่านตามชั้นที่ระบุ Run actual browser ใช้ real Go API/PostgreSQL และแยก controlled faults ออกจาก business validation ไม่มีการอ้างว่า component tests เป็น actual browser หรือเป็น owner acceptance

| ข้อ | Source assertions และผลปัจจุบัน | Actual browser |
|---|---|---|
| TC-B01 | Component type/group/ID/empty projection และ read-failure retry ผ่าน | Settings link/page/groups ผ่าน; empty state ใช้ controlled component เพราะระบบมี Other เสมอ |
| TC-B02 | Generated adapter/schema 36 assertions รวม Unicode/appearance/422 retained draft ผ่าน | Create 201, Edit 200, สี/icon/version 2 และ reload ผ่าน |
| TC-B03 | Other protection/appearance และ ordinary action component ผ่าน | ปรับ Other ทั้งสอง type และ preparation re-entry คงค่า; ordinary seeded Archive/Unarchive ผ่าน |
| TC-B04 | Existing active/historical references และ shared invalidation regression ผ่าน | Used/unused Archive ผ่าน, active choices/preferences หาย, history/detail/filter ยังอ้าง archived ID และ financial rows/balances fingerprint เท่าเดิม |
| TC-B05 | Component archived collision เปิด rename โดยไม่มี replay ผ่าน | Unarchive ชื่อชน 422, archived rename 200 และ explicit Unarchive ใหม่ 200 ผ่าน |
| TC-B06 | Component pending/rejected Delete ไม่ลบ optimistic row ผ่าน | Unused Delete 204; สร้าง transaction หลังเปิด dialog ทำ eligibility เปลี่ยนจริงแล้ว Delete 422, row คงอยู่และอ่านล่าสุดได้ |
| TC-B07 | Component conflict คง draft/read/adopt/submit แยกผ่าน | สอง contexts ใช้ independent Login session, 409 คง draft, อ่าน v3 แล้วเลือกใช้และกด submit แยกจนบันทึก v4 ผ่าน |
| TC-B08 | Component network/protocol/503 unknown, read failure retry และ Delete absence observation ผ่าน | Controlled read failure/retry ผ่าน; forward real Create 201 แล้วตัด JSON body และ real Delete 204 แล้วทำ response หาย คง unknown/read/user decision โดยแต่ละ command ส่งครั้งเดียว |
| TC-B09 | Component duplicate synchronous submit, pending close, dirty discard, session reset และ same-session/reset late success ผ่าน; existing shared read/transport regressions ผ่าน | ใช้ navigation จริงร่วม journeys; late/session/out-of-order และ duplicate guard รายละเอียดยืนยันจาก component/read-owner tests ไม่อ้างเป็น device/session browser fault ใหม่ |
| TC-B10 | คง existing create/edit/intent owners และ full regression ผ่าน | Remote Archive ระหว่าง transaction Create/Edit ทำ 422 คง amount/note draft; original archived edit 200 และ archived หมวดอื่นเลือกไม่ได้ |
| TC-B11 | Full runtime suite 3,492 ข้อรวม Income/Expense/edit/intent/navigation/list/Transfer/DeleteUndo/Accounts/Reconciliation ผ่าน | Expense choices ใช้ประเภทที่ถูกต้อง และ Transfer/Reconciliation/Adjustment reason editor ไม่มี category control ผ่าน |
| TC-B12 | Component labels/focus/error messages/discard และ legacy fallback ผ่าน | Keyboard trap/focus return ผ่านทั้ง 10 viewport/theme combinations ในสอง run; ชื่อ 50 codepoints/actions ไม่ล้นหรือ clip, run ละ 32 screenshots, page errors 0/unexpected console 0/ไม่มี framework overlay |

## คำสั่งและผล

เรียกคำสั่ง Frontend จาก `apps/frontend` และ infra จาก repository root โดยไม่แก้ flag ที่พัก CI

| คำสั่ง | ผล |
|---|---|
| `corepack pnpm exec vitest run --config vitest.runtime.config.mts features/categories/schema.test.ts features/categories/api/browser.test.ts --maxWorkers=1` | ผ่าน 36/36 ใน 2 files |
| `corepack pnpm exec vitest run --config vitest.runtime.config.mts features/categories/categories-page-content.test.tsx test/schema-pilot.test.ts --maxWorkers=1` | ผ่าน 477/477 รวม Category 23 และ schema-pilot 454 หลังแก้ registry/P2; รอบ component แรก 17 ผ่าน/2 ไม่ผ่านจาก test import ที่แก้แล้ว |
| `corepack pnpm typecheck` | ผ่านหลังแก้ test import/Testing Library options และผ่านซ้ำบน source สุดท้าย |
| Focused ESLint ของ Category/shared boundary/owned proof | ผ่าน zero warnings |
| `FINANCE_CI_PAUSE_RUNTIME_TESTS=false bash infra/app.sh check --database` | exit 1 ที่ runtime suite 3,487 ผ่าน/1 ไม่ผ่านใน 119 files เพราะ exact-owner registry ยังไม่มี Category imports; Backend/PostgreSQL, contract drift 107 artifacts, lint/typecheck และ static 175 ผ่านแล้ว Build ยังไม่ถึงขั้นรัน |
| `corepack pnpm test` หลังแก้ registry/P2 | exit 0; static 175/175 ใน 4 files และ runtime 3,492/3,492 ใน 119 files ครอบคลุม Income/Expense/edit/intent/navigation/list/Transfer/DeleteUndo/Accounts/Reconciliation เดิม |
| `corepack pnpm exec vitest run --config vitest.runtime.config.mts features/categories --maxWorkers=1` หลัง CSS delta สุดท้าย | ผ่าน 59/59 ใน 3 files; full suite ก่อนหน้าใช้ source ก่อน CSS-only wrapping delta ที่ row actions/editor ส่วน behavior ไม่เปลี่ยน |
| `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm build` หลัง CSS delta | ผ่าน exit 0 แบบ sequential; lint รวม deprecation/package gates และมี standalone `server.js` พร้อม `/settings/categories` dynamic route |
| `node tools/contracts.mjs check` หลัง source สุดท้าย | ผ่าน 107 artifacts; ไม่มี generated drift และไม่แก้ output ด้วยมือ |
| Owned no-cache API/Web build และ `bash infra/app.sh preview` | ผ่าน exit 0; runtime root/config/images/database bind กับ source เดียวกัน |
| `bash infra/app.sh smoke --mode preview` | ผ่าน verified TLS, Web/Next.js asset, liveness/readiness 200, routing และ error envelope |
| `FT19B_E2E=1` กับ `corepack pnpm exec playwright test test/e2e/category-lifecycle.spec.ts --workers=1 --retries=0` | ผ่านครั้งแรก 1/1 ใน 47.1 วินาที ไม่มี retries; cleanup ผ่าน และ proof/production source hashes ตรงทั้งต้น/จบ |
| Independent focused run หลังหยุด implementation agent | ผ่าน 579/579 ใน 10 files; source hashes ทั้งแปดไม่เปลี่ยนระหว่างรัน |
| Independent actual browser run ด้วยคำสั่งเดิม | ผ่าน 1/1 ใน 40.2 วินาที ไม่มี retries; 28 receipts/32 images และ cleanup ผ่าน โดยใช้ production/proof hashes เดียวกับ run แรก |

Independent focused run ใช้คำสั่งนี้จาก `apps/frontend`:

```text
corepack pnpm exec vitest run --config vitest.runtime.config.mts features/categories test/schema-pilot.test.ts lib/api/browser.test.ts lib/api/error.test.ts features/transactions/api/revalidate.test.ts features/transactions/lifecycle/transaction-lifecycle-provider.test.tsx features/accounts/api/browser.test.ts features/transactions/api/browser.test.ts --maxWorkers=1
```

Known package exception เดิมคือ ESLint 9 ที่ lint stack ยังใช้อยู่ ไม่ได้เพิ่ม exception หรือเปลี่ยน flags เพื่อให้ checks ผ่าน ไม่มี GitHub Actions run ใหม่เพราะงานนี้หยุดก่อน push/PR ไม่ได้รัน race/Linux CI, Safari/อุปกรณ์จริง หรือ owner acceptance รอบนี้

## Runtime proof และหลักฐาน

Source ที่รันซ้ำได้อยู่ใน `apps/frontend/test/e2e/category-lifecycle.spec.ts`, `category-lifecycle-fixture.ts`, `category-lifecycle-journeys.ts` และ `apps/frontend/tools/category-lifecycle-runtime.mjs` ใช้ target file ที่ bind runtime root/commit/production-input hash/config/images/database ก่อน auth ตรวจ remaining quota โดยไม่แก้ counters/limits หนึ่ง run ใช้หนึ่ง synthetic signup กับอีกหนึ่ง login และ cleanup เฉพาะ identity `par240_` ที่ตรวจ owner/manifest แล้ว

Capture และ bind หลัง Preview build:

```text
node apps/frontend/tools/category-lifecycle-runtime.mjs --capture --output .audit/ft19b/before-preview.json
bash infra/app.sh preview
node apps/frontend/tools/category-lifecycle-runtime.mjs --before .audit/ft19b/before-preview.json --output .audit/ft19b/target.json
```

API/Web images ต้องใหม่กว่าการ capture รอบนี้ใช้คำสั่ง PowerShell ต่อไปนี้ก่อน `preview` เพื่อไม่พึ่ง timestamp ของ cached API image โดยไม่ลด provenance gate:

```powershell
docker compose --project-name finance-tracker-backend --file (Resolve-Path infra/compose.yaml).Path --env-file (Resolve-Path infra/.env.local).Path --profile preview build --no-cache api-preview web-preview
```

จากนั้นรันจาก Frontend ด้วย environment `FT19B_E2E=1`, `FT19B_TARGET_FILE` เป็น absolute target path และ `corepack pnpm exec playwright test test/e2e/category-lifecycle.spec.ts --workers=1 --retries=0`

ถ้าเปิด `FT19B_RETAIN_FAILURE=1` แล้ว run ไม่ผ่าน fixture จะปิด contexts และตรวจ exact owned scope/foreign fingerprint ก่อนเก็บ private manifest สำหรับ `FT19B_RESUME_FILE` การ resume ใช้ public Login ของ identity เดิมและ marker/resources ใหม่ใน run นั้น รายงานระบุจำนวน prior owned accounts จึงไม่อ้างว่าเป็น fresh onboarding ทุกครั้ง Successful run ล้าง owned identity และทุก marker เดิมโดยไม่แก้ global auth counters

Independent review พบ legacy color/icon ที่เป็น `__proto__`/`constructor` ผ่าน read contract แต่ plain object label lookup ทำ React render ล้มเหลว TDD รอบแดงทั้งสี่กรณีได้ `Objects are not valid as a React child` หรือไม่มี fallback ที่ต้องแสดง แก้เฉพาะ own-property label lookup แล้ว component/schema regression 477 ข้อผ่าน Registry เพิ่ม exact validator-owner pairs ของ Category สี่ตัว โดยคง completeness guard เดิม

Run logs/screenshots/reports/private manifests อยู่ ignored `.audit/` เท่านั้น ไม่ commit และไม่ upload private manifest/cookies/credentials/CA private keys Run ของผู้ implement `39e4d6ae-7609-48e8-bdfa-3f328267cada` และ independent run `c69da561-767a-4fe9-a2aa-ff11807036ec` ผูก production-input SHA-256 `1eee5c21a3aea6ebac2e7f7b13ec4b26da413a5b4debbae2e1f42ecc29c473bb` และ proof source hashes เดียวกันทั้งต้น/จบ

แนบ `par-240-validation-20261107.zip` ใน Resources ของ [PAR-240](https://linear.app/parinyadagon/issue/PAR-240) แล้ว ชื่อ attachment `FT-19B validation 2026-11-07` ประกอบด้วย 44 selected files และ `manifest.json` รวมภาพที่ตรวจจริง 14 ภาพ รายงานแต่ละ run มี inventory ภาพครบ 32 ภาพ แต่ภาพที่ไม่คัดยังเก็บ local และไม่ได้อ้างว่าแนบทั้งหมด ดาวน์โหลด archive กลับตรวจ ZIP CRC, ขนาดและ SHA256 ของทุก member และ archive ตรงกันแล้ว SHA256 `eb9f6aa2564c70d73b1d9e4fab1b36d1307eb434acc68403f72840aa6d421bbc` ขนาด 1,464,396 bytes

ภายใน archive ใช้ `evidence-readme.md` อธิบาย mapping กับข้อจำกัด, `runs/<run-id>/report.json` รองรับ actual TC-B01–08/B10–12, `root-focused.log` กับ `frontend-test-final.log` รองรับ detailed TC-B09 และ regression และภาพ TC-B07/B08/B12 รองรับ retained recovery กับ presentation ชื่อ member มี prefix `.audit/ft19b/` ตาม manifest นี่เป็น path ภายใน attachment ไม่ใช่ลิงก์ local สำหรับผู้ตรวจ

ก่อน run แรกมี signup quota คงเหลือแบบ conservative 5 และ Login IP 20 แต่ละ run ใช้หนึ่ง signup กับหนึ่ง independent Login โดยไม่เปลี่ยน counters/limits หลัง independent run อ่านกลับ signup เหลือ 3 และ Login IP 19 ณ เวลาตรวจ ซึ่งเปลี่ยนตาม window ได้ Cleanup ของทั้งสอง run ลบ owned identity/financial rows แล้ว foreign fingerprint ตรงเดิม อ่านกลับไม่พบ `par240_` identity คงเหลือ ไม่มี retained identity และไม่ต้องใช้ resume ในผลรอบนี้ Dev PostgreSQL ที่ check เริ่มไว้หยุดคืนสถานะเดิม ส่วน Preview คงไว้สำหรับตรวจงาน

Strict Node HTTPS ตรวจ public CA ด้วย `rejectUnauthorized: true` แยกจาก browser policy `ignoreHTTPSErrors: true` Controlled faults label แยกจาก actual API/PostgreSQL business validation Chromium viewports เป็น emulation ยังไม่ได้ตรวจ Safari, อุปกรณ์จริง, assistive technology หรือ contrast audit เต็มรูปแบบ

## เกณฑ์ตรวจรับ

- [x] AC1 Lifecycle UI และ behavior tests ครบตาม CAT-01–12/SET-02 พร้อม actual A integration ตามตารางรายข้อ
- [x] AC2 Generated contracts และ relevant static/type/lint/build/component checks ผ่าน โดยแยก full suite ก่อน CSS-only delta จาก focused/type/lint/build/actual หลัง delta ชัดเจน
- [x] AC3 Container/Presentational และ intent/session lifetimes เดิมผ่าน independent source review; reviewer ใช้ `gpt-6.1-sol` เช่นเดียวกับผู้ implement ตาม model override
- [x] AC4 มี actual browser evidence ของ lifecycle/recovery/references/keyboard/responsive และ inspected screenshots; attachment ใน PAR-240 ดาวน์โหลดกลับตรวจ CRC/manifest/hashes แล้ว
- [ ] AC5 เอกสาร/checklists/evidence ส่ง In Review พร้อม branch/local commit ตามคำสั่งหยุดก่อน push/PR และเจ้าของตรวจรับ B จริง

Owner acceptance ยังรอ ไม่ปิด B/parent จาก tests และไม่อ้าง Budget/Reports/full-stack acceptance ของ C
