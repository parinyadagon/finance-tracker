# FT-12B — Transaction list UI และ URL state

วันที่ตรวจ: 4 ตุลาคม 2026 · งาน: [PAR-190](https://linear.app/parinyadagon/issue/PAR-190) · Parent: [FT-12 / PAR-127](https://linear.app/parinyadagon/issue/PAR-127)

ขอบเขตคือ `/transactions` list/read UI, URL query, feature API validators/readers และ Container/View บน branch `codex/par-189-ft-12a-transaction-list` ต่อจาก FT-12A ไม่รวม Edit/Delete/Undo หรือ Transfer/Adjustment create การตรวจรับเจ้าของและผลรวมอยู่ [FT-12C / PAR-191](https://linear.app/parinyadagon/issue/PAR-191)

Requirements ใช้ [PRD](prd-thai.md) TXN-11–14, TXN-25 และ archived references เป็น source of truth พร้อม [Transaction List workflow](workflows/13-transaction-list/README.md), [Frontend Architecture](../architecture/frontend-architecture.md), [UI Style Guide](ui-style-guide.md) และ [Backend API contract](../../apps/backend/README.md#transaction-list-api-และ-filter-options-ft-12a) รายละเอียด implementation อยู่ใน [Frontend README](../../apps/frontend/README.md#transaction-list-และ-url-state-ft-12b)

## TDG และ baseline

- Baseline ก่อนเพิ่ม source: `corepack pnpm test` ผ่าน **354 tests / 60 files**
- ทดลอง `CI=true corepack pnpm exec vitest run --coverage` ไม่ผ่านเพราะไม่มี `@vitest/coverage-v8` ตามข้อจำกัดที่ `TDG.md` เดิมระบุ จึงไม่อ้าง coverage percentage และไม่เพิ่ม coverage dependency นอกงาน
- TDG helper SHA-256 คือ `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรง digest ใน skill จึงไม่ execute helper ใช้ผล tests จริงติดตาม Red → Green และ Conventional atomic commit ตาม AGENTS.md
- Red จริง: query model/Container ยังไม่มีจึง resolve import ไม่ได้; `page=0` ยังผ่าน parser ก่อนเพิ่ม Zod validation; list API reader ยังไม่มี; retry ไม่ปรากฏสำหรับ API validation failure ก่อนเพิ่ม retry สำหรับ valid URL; Server Page เดิมยังเรียก recent แทน list และไม่อ่าน async searchParams; UUID uppercase ยังไม่เลือก option ที่มี canonical lowercase จึง normalize control values เพิ่ม
- Green/refactor: รักษา runtime validation ของ recent20 และแยก full-page rows validator เพื่อไม่ตัดรายการหลัง20; ใช้ query model ร่วม server/browser; แยก Container/View และ error/state types ตาม feature boundary
- `TDG.md` เดิมของเจ้าของไม่แก้/stage; ไม่มี manual generated-contract changes

## สิ่งที่ตรวจด้วย unit/component/route tests

- URL deep link: คำค้น literal `%`, ช่วงวันที่/type/account/category/sort/page/pageSize ใช้ร่วมกัน; UUID lowercase/NFC โดยไม่ trim คำค้น; query keys คงที่ไม่ขึ้นกับลำดับ fields
- Validation: duplicate/unknown keys, integers/range, calendar/Asia-Bangkok civil dates, leap day และ inverted date range, UUID/type/sort, search limit/NUL; คง invalid values เพื่อแก้และไม่ส่ง invalid query ไป API
- Generated page/options contracts: rows ทุกตัวรวมลำดับเกิน20, decimal-string total เกิน JS safe integer, exact money, page metadata/empty beyond end และ archived options; malformed response เป็น typed protocol error
- Container: initial SSR snapshot ไม่อ่านซ้ำ, filter apply กลับหน้าแรก, paging คง filters, URL navigation คืน controls, query ใหม่ไม่แสดง rows เก่า, abort/ignore responses ที่ reader ยังส่งมาหลัง abort และ Back/Forward ไม่ใช้ initial snapshot เป็น cache
- Failure: safe API message/request ID, validation field labels ไม่ echo raw internal details, retry URL เดิม, response metadata ผิด page ไม่แสดง และ invalid URL แก้ผ่าน controls ได้
- Session reset: ล้าง rows/options และไม่รับ late results หรือเรียกอ่านต่อจาก history ใน document ที่ reset แล้ว
- View: archived labels, Transfer source → destination, Adjustment เพิ่ม/ลดจาก destination/source พร้อมเหตุผล, empty actions, labeled controls และ keyboard submit
- Server Page: async searchParams/initial reads, invalid URL ไม่ query, 401 redirect, typed safe failure กับ URL เดิม และ programming defect ไม่ถูกแปลงเป็น empty success

## ผล checks

| Check | ผล |
|---|---|
| Baseline Frontend | ผ่าน 354 tests / 60 files; coverage ไม่พร้อมตามที่ระบุด้านบน |
| Focused query/API/Container/View/Server Page | ผ่าน 22 tests ใน 5 files ไม่มี fail/skip ในการรันรวม |
| `bash infra/app.sh check` ผ่าน Git Bash บน Windows | ผ่าน production Bash syntax, Go formatting/vet/unit/API+migrator builds, generated-contract drift, Vitest **368/368 ใน 64 files**, ESLint และ Next.js production TypeScript/standalone build; รอบนี้ไม่ได้ใช้ `--database` จึงไม่อ้างผล PostgreSQL integration ซ้ำ |
| `corepack pnpm exec playwright test --list` | ผ่าน discovery 22 scenarios ใน 2 files หลังแยก recent presentation และ FT-12B browser scenarios ใช้ session เดิมจาก Auth suite |
| `bash infra/app.sh preview` | ผ่าน build/start และ migration 7 บน HTTPS Preview โดยไม่ reset volumes หรือแก้ `infra/.env.local` |
| `bash infra/app.sh smoke --mode preview` | ผ่าน verified TLS chain/hostname, Web/assets, liveness/readiness=200, routing และ error envelope |
| `SIGNUP_E2E_MODE=enabled corepack pnpm exec playwright test sign-up.spec.ts --workers=1` | ผ่าน 10 scenarios / ข้าม disabled Sign Up 1 scenario ตาม mode; รวม Auth/Onboarding/accounts/Income/Expense/isolation เดิม, recent และ FT-12B fixture; ไม่ได้รัน System Status browser suite ซ้ำในงานนี้ |
| Dev request logging | ตรวจ actual `ignoreLoggingIncomingRequests` ของ Next.js ที่ติดตั้งกับ `next.config.ts`: transaction URLs ถูก ignore และ `/system-status` ยัง log ได้; config ไม่เปลี่ยน `agentRules: false` |
| Markdown/relative links/diff | ตรวจ headings/tables/fences และ diff แบบ manual; relative targets 240 รายการใน6ไฟล์ผ่าน, `git diff --check` ผ่าน |

คำสั่งใช้จาก root สำหรับ infrastructure และจาก `apps/frontend` สำหรับ pnpm; Full checks และ browser logs อยู่ใน ignored `infra/.state/par190-check.log`, `infra/.state/par190-preview-final.log`, `infra/.state/par190-smoke-final.log`, `infra/.state/par190-browser.log` ไม่มี credentials ใน commit

## HTTPS/browser scope และข้อจำกัด

[transaction-list-fixture.ts](../../apps/frontend/test/e2e/transaction-list-fixture.ts) เป็น scenario แยกหลัง Auth suite โดย reuse identity ผ่าน storage state ใน memory ไม่เพิ่ม Sign Up attempts สร้าง Expense fixtures3รายการผ่าน APIจริงแล้วเทียบ filters/sort/page กับข้อมูลที่ทราบผล ตรวจ deep link/reload/Back–Forward, Calendar, retry หลัง browser-boundary503, empty page และ read-only ledger state ตามด้วย Light/Dark ที่320×568,390×844,768×1024,1024×768,1440×900 เก็บ screenshots ใน ignored `test-results`

Browser รอบแรกไม่ผ่านเพราะ Income fixture ใช้ card locator เดิมบน `/transactions`; ปรับเป็น semantic list row โดยคง amount/account assertions รอบต่อมาชน timeout180วินาทีของ Auth scenario ที่รวมหลาย presentation flows จึงแยก recent presentation เป็น test ต่อเนื่องบน session เดิม ไม่เพิ่ม timeout Auth และไม่เพิ่ม Sign Up attempts รอบที่แยกแล้วผ่าน10/ข้าม1 ตรวจ screenshots320px Light และ1440px Dark แบบ manual เพิ่มจาก automated geometry/focus assertions

รอบ browser ใช้ temporary random `PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET` เพื่อแยก rate-limit keys ของ fixture โดยไม่ลบ counters/ข้อมูลเดิม หลังจบคืน API configuration จาก `infra/.env.local` และตรวจ healthy ไม่มี secret/session files ใน commit

`recent-transactions-fixture.ts` ย้ายการตรวจ recent20 ไปฟอร์ม Income เดิม เพราะ `/transactions` ใช้ full list แล้ว ไม่เปลี่ยน recent API/component หรือ providers ของ Income/Expense การตรวจ initial Server Page failures ใช้ route tests; browser intercept ไม่ครอบคลุม server fetch

Owner acceptance, archived/soft-deleted fixtures และ isolation สองผู้ใช้บน full list API/UI ร่วมกันยังอยู่ FT-12C; unit/FT-12A integration evidence ไม่แทนการตรวจรวมดังกล่าว ยังไม่ได้รัน Safari/อุปกรณ์จริง, Linux/race/GitHub Actions, PR review หรือ production deployment ยังไม่ merge/ปิด parent FT-12

## แก้ review finding: หมวดชื่อเดียวกันต่างประเภท

4 ตุลาคม 2026 — ปรับ labels ของตัวกรองหมวดเป็น `ชื่อ — รายรับ` หรือ `ชื่อ — รายจ่าย` และต่อท้าย `(เก็บถาวร)` เมื่อ archived ตาม CAT-07/CAT-12 ใน PRD ใช้ `type` จาก filter-options เดิม คง IDs/ลำดับ/options ทุกประเภทไว้และไม่เปลี่ยน type/category query semantics หรือตัวเลือกบัญชี ไม่มี API/generated contract/database changes

- TDG Red: regression test ที่มี `อื่น ๆ` สองประเภทล้มเหลวจริง เพราะ label เดิมไม่มีประเภท (1 fail / 2 tests ข้ามด้วย name filter); Green หลังเพิ่มประเภทผ่าน test เดิม
- เพิ่ม Container regression: เลือก `อื่น ๆ — รายจ่าย` จาก label แล้วตรวจ `categoryId` ฝั่ง expense และ `type=expense` ใน URL กับ arguments ที่ส่งให้ API reader รวม selected value หลังโหลด; View ตรวจ IDs/ลำดับ, archived suffix และ account label เดิม
- Focused View/Container tests รอบสุดท้ายผ่าน **9 tests / 2 files**, ไม่มี fail/skip; `corepack pnpm test` ผ่าน **370 tests / 64 files**, ไม่มี fail/skip
- `corepack pnpm lint` และ `corepack pnpm exec tsc --noEmit` ผ่าน; TypeScript รอบแรกพบ test option `exact` ที่ Testing Library ไม่รองรับ จึงลบ option นี้แล้วตรวจ focused tests และ TypeScript ผ่าน
- ตรวจ diff/Markdown/relative links ของเอกสารนี้ด้วย manual checks และ `git diff --check` ผ่าน Logs อยู่ใน ignored `infra/.state/par190-category-{red,green,focused,tests,lint,types}.log`
- Helper digest ยังไม่ตรง TDG skill จึงไม่ execute; coverage provider ยังไม่มีตาม `TDG.md` เดิม ไม่แก้/stageไฟล์นี้ ใช้ atomic Conventional fix commit ตามแผนที่เจ้าของอนุมัติ

รอบแก้ review นี้ตรวจเฉพาะ Frontend tests/lint/types และเอกสาร ไม่ได้รัน production build, HTTPS Preview rebuild/smoke/browser หรือ PostgreSQL integration ซ้ำ ผลเดิมข้างต้นเป็นหลักฐานของ revision ก่อนแก้ label; owner/full-stack acceptance ยังคงอยู่ FT-12C และยังไม่ push/merge

## ปรับ controls เป็น shadcn Select และ Date Range Picker

4 ตุลาคม 2026 — รอบหลัง commit `6d166e6` ใช้ working-tree changes ที่ส่งใน commit เดียวกับส่วนรายงานนี้ เปลี่ยน dropdown ทั้งห้าตัวเป็น `OptionSelect` ที่ Income/Expense ใช้อยู่ รักษา labels/IDs/ลำดับ และ map placeholder กลับเป็น default `newest`/`20` โดยไม่สร้างค่าว่างที่ผิด contract

เพิ่ม DateRangePicker จาก Calendar/Popover/Button เดิม แสดงหนึ่งเดือนต่ำกว่า 768px และสองเดือนตั้งแต่ 768px; เลือกวันเดียว/ช่วงเต็ม/วันที่ด้านเดียวได้ มีปุ่มล้างแต่ละขอบเขต/ทั้งช่วงและ “เสร็จสิ้น” ใช้ civil-date strings/UTC Calendar/ปีคริสต์ศักราชเดิม Container อัปเดต `from`/`to` พร้อมกันและคง Apply/URL/page-reset semantics ไม่เปลี่ยน Backend/contracts/database/dependencies หรือ DatePicker ของ flows เดิม

| Check | ผลรอบ controls ใหม่ |
|---|---|
| TDG Red → Green | Red ของ Select ล้มเหลวจริงที่ native SELECT แทน popup BUTTON; Red ของ range ล้มเหลวเพราะไม่มี trigger “ช่วงวันที่”; Green และ focused tests ล่าสุดผ่าน 27 tests/3 files |
| Range/control regressions | ผ่าน defaults/deep page size, category IDs/order/archived labels, partial bounds/clear, วันเดียว/leap day/ข้ามเดือน/ข้ามปี, invalid controlled values ไม่เขียนบน mount, draft → URL/API เมื่อ Apply และ keyboard/focus |
| `bash infra/app.sh check --database` | ผ่านรอบซ้ำ: Go fmt/vet/unit/PostgreSQL integration/builds, generated-contract drift, Frontend 391 tests/66 files, ESLint และ Next.js production TypeScript/standalone build |
| Preview rebuild/HTTPS smoke/full enabled browser suite | ผ่าน rebuild และ verified TLS/Web/assets/routing/readiness=200 ก่อน browser; enabled suite ทั้งหมดด้วยหนึ่ง worker ผ่าน 23/ข้าม 1 ตาม disabled-mode case ใน 6.1 นาที รวม FT-12B 19.5 วินาที, FT-12C 48.0 วินาที และ System Status 11 scenarios |
| Browser controls และผล filter จริง | ผ่าน from-only/to-only/วันเดียวเทียบ expected IDs, URL ไม่เปลี่ยนก่อน Apply, defaults/deep page size, หมวดชื่อซ้ำ/archived labels และ URL/reload/Back–Forward; คง sort/pagination/isolation/failure/race/ledger/cleanup assertions เดิม |
| Responsive และภาพ | ผ่าน popup ไม่ล้นแนวนอนที่ 320/390/768/1024/1440px ทั้ง Light/Dark, หนึ่ง/สองเดือนตาม breakpoint, cells ≥44px บน Mobile/≥36px บน Desktop และ Escape คืน focus; ตรวจภาพ Light 320px/Dark 1440px เพิ่มด้วยตา |
| Markdown/relative links/diff | ตรวจ headings/tables/fences ด้วยตา, relative targets 136 รายการใน3เอกสารไม่มี broken targets และ diff check ผ่าน |

Component integration cases ที่เปิดหลาย portalled controls ใช้ budget 15 วินาทีเฉพาะสอง Container cases; ไม่เปลี่ยน assertions, global timeout, timeout ของ Auth หรือจำนวน Sign Up attempts Popup assertions รอ mount ด้วย `findByRole` Testing Library ใช้ string-name matching เดิม ไม่ใช้ Playwright-only `exact` option; TypeScript รอบแรกตรวจพบและแก้ option นี้ก่อน full checks

Full checks รอบแรก Go/PostgreSQL integration ผ่าน แต่ Frontend ได้ 363 ผ่าน/28 ข้าม เพราะ `beforeAll` โหลด ESLint config เกิน hook budget 10 วินาที Focused boundary retry ผ่าน 28 tests ใน 8.53 วินาทีโดยไม่เปลี่ยน source/assertions/hook timeout แล้วรัน full checks ทั้งชุดซ้ำ ไม่ถือผลรอบที่ข้ามเป็นหลักฐานผ่านทั้งหมด

Browser รอบแรกได้ 19 ผ่าน/1 timeout/1 ข้าม/3 ยังไม่ได้รัน เพราะ Income/Expense regression เดิมเกิน 120 วินาทีก่อน FT-12B/C และ trace archive ไม่สมบูรณ์ จึงรัน enabled suite ทั้งหมดซ้ำโดยไม่แก้ source/assertions/timeout การเตรียม retry ครั้งแรกเรียก Windows `bash` ที่ชี้ WSL จึงหยุดก่อน browser เพราะไม่มี Go; คืน API configuration/healthy แล้วเรียก Git Bash ตาม infra README และ HTTPS smoke ก่อนรอบซ้ำ

Browser รอบสองได้ 21 ผ่าน/1 ไม่ผ่าน/1 ข้าม/1 ยังไม่ได้รัน: regression เดิมผ่าน แต่ geometry assertion ใหม่กำหนด Calendar cells ≥44px บน Desktop ด้วย ทั้งที่ `globals.css` ใช้ control height 36px ตั้งแต่ 768px และ 44px บน Mobile/จอสัมผัส จึงปรับ assertion ให้ตรวจขั้นต่ำ 44px ต่ำกว่า 768px และ 36px บน Desktop โดยคง assertions ไม่ล้นจอ/จำนวนเดือน/focus และไม่เปลี่ยน production component; ตรวจ TypeScript/ESLint ของ fixtures แล้วรัน enabled suite ทั้งชุดซ้ำ

Browser รอบสามได้ 22 ผ่าน/1 timeout/1 ข้าม: FT-12B และ System Status ผ่าน รวม from-only/to-only/วันเดียวใน FT-12C ก่อน timeout ที่ click option หลัง Back/Forward Trace แสดง popup หายหลังอ่าน option และ draft คำค้นย้อนเป็นค่า URL จึงเพิ่มการรอ focus ของผลการค้นหา ซึ่ง Container ส่งหลัง URL read พร้อมแล้ว ก่อนเริ่ม interaction ถัดไปหลัง Back/Forward; รักษา URL/row assertions และ timeout เดิม ไม่มี production change จากการปรับ synchronization นี้

รอบสี่ผ่านทั้งหมดตามตาราง ไม่เปลี่ยน production source หลัง full checks/Preview rebuild; หลังปรับ fixtures ตรวจ TypeScript/ESLint ซ้ำก่อน browser ใช้ temporary hex rate-limit secret เฉพาะ process และคืน API configuration จาก `infra/.env.local` ใน `finally` พร้อม healthy ไม่มี services changes ระหว่าง suite ไม่มี credentials/session tokens ใน commit เก็บรอบที่ไม่ผ่านเป็น `shadcn-filters-browser-first/second/third.log` และผลผ่านเป็น `shadcn-filters-browser.log` พร้อม `shadcn-filters-api-restore.log`

Helper digest ยังไม่ตรง TDG skill จึงไม่ execute และไม่มี Frontend coverage provider ตาม `TDG.md` เดิม Logs อยู่ใน ignored `infra/.state/shadcn-filters-*.log` ผลตรวจรวมหลังเปลี่ยน controls และ owner checklist อยู่ใน [FT-12C validation](ft-12-validation.md) Safari/อุปกรณ์จริง/GitHub Actions/owner acceptance ยังไม่ได้รัน ยังไม่ push/merge

## PR follow-up: late RSC snapshot — 5 ตุลาคม 2026

แก้ Server Page/Container ให้ RSC snapshot ที่มาช้าหลัง Back/Forward อัปเดตรายการโดยไม่ remount ฟอร์มและล้าง draft/popup; snapshot ต่าง URL ถูกข้าม คง URL draft reset และ session isolation เดิม Regression tests ล้มเหลวก่อนแก้ 2 tests จากนั้น focused Server Page/Container ผ่าน 20 tests/2 files พร้อม TypeScript/ESLint เฉพาะส่วนที่แก้ รายละเอียด CI ที่พบ defect และข้อจำกัดอยู่ใน [FT-12C validation](ft-12-validation.md#pr-ci-รักษา-draft-เมื่อ-rsc-snapshot-มาช้า--5-ตุลาคม-2026); ผล CI/merge revision ใหม่บันทึกใน PR/Linear หลังยืนยันจริง
