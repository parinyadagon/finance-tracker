# Frontend

[FT-19C validation](../../docs/product/ft-19c-validation.md) บันทึก two-owner C-owned browser/API/SQL proof, retained resume, exact ledger/archived-reference regressions และ viewport/keyboard checks พร้อมข้อจำกัดและ owner acceptance ที่ยังรอ

FT-19B เพิ่ม `/settings/categories` จาก Settings สำหรับหมวดรายรับ/รายจ่ายและ active/archived พร้อม Create, Edit, Archive, Unarchive และ Delete ตาม eligibility ของ API หมวดระบบ `อื่น ๆ` แก้สี/icon ได้ ส่วนหมวดเริ่มต้นทั่วไปใช้ lifecycle ตามปกติ `useCategoriesWorkspace` ถือ reducer ของ intent/recovery และ RHF draft หนึ่งชุด ส่วน View/dialogs รับ props ไม่มี API calls ใช้ generated Category validators และ write choices จาก generated JSON schema ชื่อ mirror Go White_Space/NFC/codepoints โดย API ตรวจ Unicode uniqueness อีกครั้ง ผลตรวจและข้อจำกัดอยู่ใน [FT-19B validation](../../docs/product/ft-19b-validation.md)

Category conflict/unknown outcome แยกการอ่านล่าสุด การเลือกใช้เวอร์ชันล่าสุด และการกดส่งคำขอใหม่ ค่าที่กรอกไม่หายเมื่ออ่านหรือได้ 422/409 ไม่มี automatic replay หรือ receipt ของ Category การลบไม่เอา row ออกก่อนรู้ผล Known success ใช้ shared confirmed revision/invalidation เดิม รวม `/settings/categories` โดยคง transaction intent providers และ archived-original edit เดิม

Browser proof เฉพาะ B อยู่ใน `test/e2e/category-lifecycle.spec.ts` เปิดด้วย `FT19B_E2E=1` และ `FT19B_TARGET_FILE` ที่สร้างจาก `tools/category-lifecycle-runtime.mjs` หลัง Preview build ใช้หนึ่ง synthetic signup กับอีกหนึ่ง login, ตรวจ target/quota ก่อนเขียน, ไม่เปลี่ยน rate counters และ cleanup เฉพาะ `par240_` identity ของ run ปิด automatic screenshots/video/trace ก่อน auth รายงานแยก strict Node TLS จาก browser policy `ignoreHTTPSErrors: true` และแยก controlled commit-then-response-loss จากเส้นทางปกติ

FT-18B เพิ่ม Accounts active/archived groups, Archive/Unarchive/Delete, archived metadata และ Dashboard total ที่รวมบัญชีที่เก็บไว้แล้ว ใช้ `useAccountsWorkspace` เป็นเจ้าของ RHF/draft/recovery และ management snapshot เดียวจาก generated validators Active-only options และ retained transaction providers คงเดิม ผล full checks และ actual HTTPS/browser ที่ผ่านพร้อมข้อจำกัดอยู่ใน [FT-18B validation](../../docs/product/ft-18b-validation.md) ซึ่งยังแยกผลที่ไม่ได้รันและ owner acceptance ไว้

FT-18C ใช้ B regression เดิมกับ C สามกลุ่มใน `test/e2e/account-lifecycle.spec.ts` ผ่าน fixture/binder เดิม `FT18B_E2E=1` กับ `FT18B_TARGET_FILE` และ retries 0 ผู้ควบคุม runtime มีคนเดียว ครบชุดใช้ห้า signup identities จึงตรวจ remaining quota ก่อนรันโดยไม่เปลี่ยน product limit ช่วง 5 รัน full checks, verified HTTPS และ actual B/C ครบสี่กลุ่มพร้อม cleanup แล้ว แนบหลักฐานและดาวน์โหลดกลับตรวจครบแล้ว ส่งตรวจเป็น In Review พร้อม PR #66 ส่วน owner acceptance ยังรอ ดู [ผลและข้อจำกัดล่าสุด](../../docs/product/ft-18c-browser-proof-source.md#ผลช่วง-5) ไม่มี production UI change จากงานตรวจนี้

PAR-225 ย้าย Auth/CSRF/health/error response shapes ไป generated Go DTO validators แล้ว คง header correlation, safe snapshots, 204 และ state lifetime เดิม ดู [inventory, compatibility และผลตรวจ](../../docs/architecture/auth-platform-response-validation.md). Owner acceptance ของ migration รวมยังรอ.

PAR-223 ย้าย create/category/recent/list/filter/preferences/Delete response guards ไปใช้ generated Go DTO schemas แล้ว คง native collection checks, pagination relations และ state ownership เดิม ดู [inventory และ validation](../../docs/architecture/transaction-response-validation.md).

REF-05 เพิ่ม [transaction read protocol](features/transactions/lifecycle/transaction-read-state.ts) เพื่อ retire deleted IDs หลัง authoritative browser read และปฏิเสธ old initial/RSC รวมถึง snapshot ของ consumer อื่นหลัง prune. List และ Income/Expense/Transfer recent/balances ใช้ admission เดียวกัน โดย form/intent ownership คงเดิม ดู [protocol, ผลตรวจและ owner checklist](../../docs/product/ref-05-validation.md)

REF-04 ให้ Income/Expense Containers ใช้ [useTransactionFormOrchestration](features/transactions/model/use-transaction-form-orchestration.ts) ร่วมกันสำหรับ consume outcome, reload/read lock, reset และ focus โดยยังถือ RHF/schema, views, API, account-field mapping และข้อความของ operation เดิม Providers สอง contexts และ lifetime ใต้ authenticated layout คงเดิม ดู [ผลตรวจและ owner checklist](../../docs/product/ref-04-validation.md)

FT-14 เพิ่มการยืนยันลบจากรายการ/หน้าแก้ Income/Expense และ Undo notification ผ่าน `TransactionLifecycleProvider` ใต้ authenticated layout แล้ว ดู [ผล validation](../../docs/product/ft-14-validation.md)

Next.js Web ใช้ App Router, TypeScript, ESLint, Tailwind CSS และ shadcn/ui ปัจจุบันมี vertical slice แรกที่หน้า `/system-status` สำหรับตรวจเส้นทาง `Browser → Next.js → Go API → PostgreSQL` หน้า `/` เป็น Dashboard ปัจจุบันที่รวมยอด active/archived และแสดงแยกกลุ่ม

Frontend มี shared server/browser transports, typed API errors, CSRF bootstrap, current-session reader, Auth server/client entrypoints, theme foundation, reusable Auth/App shells, Public Sign Up ที่ `/sign-up`, Login ที่ `/login`, Logout action และ Settings แบบ protected ที่ `/settings` สำหรับดู profile แบบ read-only กับเปลี่ยนรหัสผ่านแล้ว `/onboarding` เตรียม default categories และสร้างบัญชีการเงินแรกผ่าน Onboarding API โดยใช้ generated Ledger DTOs ที่ [ledger.ts](lib/api/generated/ledger.ts) หน้า `/settings/accounts` แสดง active/archived เพิ่ม แก้ และจัดการ lifecycle ได้แล้ว; FT-10D เพิ่มฟอร์ม Income ที่ `/transactions/new` และรายการล่าสุดขั้นต่ำที่ `/transactions` FT-11B เพิ่ม Expense form ที่ `/transactions/new?type=expense` พร้อมบัญชีล่าสุด/หมวดใช้บ่อย FT-12B ขยาย `/transactions` เป็นรายการเต็มพร้อมค้นหา/กรอง/เรียง/แบ่งหน้าและ URL state แล้ว FT-16 เพิ่ม Transfer create ที่ `/transactions/new?type=transfer` และ editor สำหรับ Income/Expense/Transfer แล้ว ส่วน Budget และ Reports ยังไม่มี UI API transports ใช้ TypeScript DTO ที่ tygo สร้างจาก Go ดูขอบเขตเป้าหมายใน [Frontend Architecture](../../docs/architecture/frontend-architecture.md) และ requirements ใน [PRD](../../docs/product/prd-thai.md)

FT-10C มี [generated Income/read-view contracts](lib/api/generated/ledger.ts) และ `hasBeenUsed` ใน account summary แล้ว FT-10D ใช้ flag นี้ล็อกยอดตั้งต้น/วันที่เริ่มติดตามเมื่อแก้บัญชีที่เคยมีธุรกรรม โดยยังแก้ชื่อและประเภทได้ Account transport รักษา flag ใน safe conflict snapshot ด้วย รายการล่าสุดขั้นพื้นฐานและขอบเขต API อยู่ใน [Backend README](../backend/README.md#income-http-และ-read-views-ขั้นต่ำ-ft-10c)

FT-11A เพิ่ม generated `CreateExpenseRequest`, `ExpenseResponse` และ `ExpenseCategoryResponse` ใน [Ledger DTOs](lib/api/generated/ledger.ts) พร้อม [Expense Backend/API](../backend/README.md#expense-backendapi-และ-generated-contracts-ft-11a) แล้ว FT-11B เชื่อมฟอร์ม Expense และพฤติกรรม Mobile แล้ว รายละเอียด implementation อยู่ใน [FT-11B validation](../../docs/product/ft-11b-validation.md) ส่วนหลักฐานยอด/รายการหลัง reload, validation/conflict/isolation ผ่าน browser/API และ checklist เจ้าของตรวจรับรวมอยู่ใน [FT-11C validation](../../docs/product/ft-11-validation.md)

## UI foundation, responsive shells และ Dashboard เริ่มต้น (UI-01–UI-03)

นำ Modern Minimal palette, Inter/Noto Sans Thai, semantic text-action token และขนาด controls ตาม [UI Style Guide](../../docs/product/ui-style-guide.md) มาใช้กับ primitives กลางแล้ว Card รองรับ `variant="hero"` โดยรักษา props เดิม Theme ยังคงใช้ cookie/SSR เดิม App Shell ใช้ floating sidebar ตั้งแต่ 768px กับ bottom dock ที่รองรับ safe area เมื่อจอแคบกว่า และ Auth Shell ใช้ tokens เดียวกัน

[Navigation model](components/shells/navigation-model.ts) ระบุสถานะความพร้อมของแต่ละเมนู เมนูหลักคงหกช่อง โดย Budget และ Reports เป็นปุ่ม disabled พร้อมข้อความสำหรับ assistive technology ว่า “ยังไม่พร้อมใช้งาน” จึงไม่มีลิงก์หรือ route prefetch ส่วนหน้าแรก รายการ เพิ่มรายการ และตั้งค่ายังคงเป็น Next.js Links และเน้น route ปัจจุบันรวมถึงหน้าย่อย

ปุ่มหลักเปลี่ยนสี hover ทันทีโดยไม่มี animation/การยกหรือเพิ่มเงา ส่วน pressed ยังมีสีและการยุบเมื่อกด; reduced motion ปิดการเคลื่อน/ย่อขนาด เมนูเน้นเฉพาะ route ปัจจุบัน รายรับ/รายจ่ายใช้ [Tabs](components/ui/tabs.tsx) ผ่าน [TransactionTypeNavigation](features/transactions/components/transaction-type-navigation.tsx) กับเส้นใต้แท็บที่เลือก, tabpanel และ keyboard โดย Container เปลี่ยน URL เดิม ปุ่ม “โหลดตัวเลือกอีกครั้ง” อยู่เฉพาะ alert เมื่อไม่มีตัวเลือกหรือบันทึกถูกปฏิเสธ กรณีอ่านข้อมูลล้มเหลวใช้ retry เดิม Focus ใช้ outline 2px เว้นระยะ 2px โดยไม่เพิ่ม border/ring ซ้อน รักษา API และ draft/retry intents เดิม

Small เป็นค่าเริ่มต้นทั่วหน้าที่ implement แล้ว: controls 36px/fields 14px บน Desktop ตั้งแต่ 768px; Mobile และ `pointer: coarse` คง 44px/16px ผ่าน tokens กลาง Card padding 12px/hero 16px, หัวข้อหน้า 20px/22px, sidebar 208px และ field gap 12px ทั้ง light/dark ดูผลตรวจรอบ Small ใน validation ด้านล่าง

Dashboard เริ่มต้นปรับยอดเงินรวมเป็น hero ขนาด 28px/32px และรวมบัญชีเป็นแถวแยก active/archived sections แล้ว ชื่อยาว wrap ได้และยอดติดลบมีข้อความ/ไอคอนกำกับ ใช้ complete management snapshot และ exact `BigInt` money formatting เดิม ชื่อเดือนแสดง Gregorian calendar/ปี ค.ศ. ตาม PRD ไม่มี monthly aggregates, balance as-of หรือกราฟของ FT-20 ดูผล focused/full checks, HTTPS Preview และข้อจำกัดการตรวจ browser ใน [UI Foundation validation](../../docs/product/ui-foundation-validation.md)

## รายการธุรกรรมล่าสุด (UI-06)

`RecentTransactions` อยู่ในฟอร์ม Income/Expense และแสดงผลจาก props ด้วย semantic list เดียวทุก breakpoint ชื่อบัญชี/หมวดมาจาก history response จึงแสดง archived references ได้แม้ไม่อยู่ใน active options; ไม่ infer สถานะ archived หรือเพิ่ม badge จากข้อมูลที่ contract ไม่มี Amount ใช้ exact minor-unit strings/BigInt และ `formatTransactionAmount` ร่วมกับรายการเต็ม โดย Adjustment ใช้ magnitude บวกตาม backend contract และแสดง `−` เมื่อมี source account หรือ `+` เมื่อมี destination account วันที่ใช้ Asia/Bangkok และปี ค.ศ. ดู [ผลตรวจ FIX-04](../../docs/product/fix-04-validation.md)

เพิ่ม component/server-reader/Server Page regressions สำหรับประเภททั้งหมด, nullable references, empty state, read failure/401, explicit retry, ข้อความยาว และจำนวนเงินหลายหลัก Browser helpers [recent-transactions-fixture.ts](test/e2e/recent-transactions-fixture.ts) ตรวจ API snapshot/ลำดับ/reload/keyboard/dock และ Light/Dark ห้า viewport รวม 320px ด้วย session เดิม ส่วน [presentation fixture](test/e2e/recent-transactions-presentation-fixture.ts) render component จริงกับ CSS/fonts จาก Preview เพื่อทดสอบชื่อบัญชี80/หมวด50/หมายเหตุ500ตัวอักษรและยอดสูงสุด ไม่ mock server reads หรือเพิ่ม production route ข้อมูล fixture ไม่ใช่หลักฐานการ archive หรือ mutation บน Preview; archived joins ตรวจด้วย PostgreSQL isolated-schema test เดิม ดูผลจริงและข้อจำกัดใน [UI Foundation validation](../../docs/product/ui-foundation-validation.md)

Recent API/component คงขอบเขตล่าสุดไม่เกิน20รายการ; `/transactions` ใช้ FT-12 list แยกจาก recent แล้ว ดูรายละเอียดด้านล่าง Income/Expense edit มี UI ใน FT-13B แล้ว ส่วน Delete/Undo เพิ่ม UI ใน FT-14 แล้ว Read error ของ Server Page ตรวจด้วย route tests เพราะการ intercept fetch ใน browser ไม่ครอบคลุม server-side request

## Transaction list และ URL state (FT-12B)

หน้า [/transactions](app/(app)/transactions/page.tsx) ใช้ asynchronous `searchParams` และ [query model](features/transactions/list/query.ts) ตรวจ allowed fields, duplicates, date range, UUID, type/sort/page/pageSize/search ด้วย Zod ก่อน initial read ผ่าน [server API](features/transactions/api/server.ts) และ Go-generated DTOs จาก [FT-12A](../backend/README.md#transaction-list-api-และ-filter-options-ft-12a) Query ที่ผิดยังคงอยู่ใน URL พร้อม safe error ให้แก้หรือล้าง ไม่เปลี่ยนเป็นผลสำเร็จว่าง ๆ

[TransactionListContent](features/transactions/list/transaction-list-content.tsx) เป็น Client Container ของ control drafts, URL navigation, browser reads/error/retry และ session reset ส่วน [TransactionListView](features/transactions/list/transaction-list-view.tsx) รับ data/status/callbacks ผ่าน props ใช้ list เดียวทุก viewport, shadcn `OptionSelect` ทั้งห้าตัว และ [DateRangePicker](components/ui/date-range-picker.tsx) ที่ประกอบจาก Calendar/Popover/Button เดิม พร้อม semantic tokens

Server Page ส่ง snapshot ใหม่โดยคง component identity เพื่อไม่ล้าง draft หรือ popup ที่เปิดอยู่เมื่อ RSC response มาช้าหลัง Back/Forward; Container รับ snapshot เฉพาะ URL ปัจจุบันและอัปเดตรายการโดยคง draft การเปลี่ยน URL ยังเริ่ม draft ใหม่และอ่านใหม่ ไม่ใช้ snapshot เดิมเป็น history cache

- กด “ค้นหาและกรอง” เพื่อใช้คำค้น/ช่วงวันที่/ประเภท/บัญชี/หมวด/sort/pageSize ร่วมกันและกลับหน้าแรก; pagination เปลี่ยนเฉพาะ `page` Presets ต่อหน้าคือ 20/50/100 ส่วน deep link ใช้ 1–100 ได้ตาม API
- Range picker รวมสองวันไว้ใน trigger “ช่วงวันที่” ใช้ civil-date helpers/ปีคริสต์ศักราชเดิม รองรับวันเดียว, ช่วงเต็ม, `from` หรือ `to` อย่างเดียว และล้างแต่ละขอบเขตแยกกันได้ แสดงหนึ่งเดือนต่ำกว่า 768px และสองเดือนตั้งแต่ 768px; “เสร็จสิ้น”/Escape/outside click ปิด popup โดยไม่ apply query Container อัปเดต date draft สอง field พร้อมกัน ส่วน invalid URL ยังคง validation จนผู้ใช้แก้/ล้างและกด Apply
- URL เป็น committed query source; control draft ที่ยังไม่ส่งไม่โหลดรายการ Native `history.pushState` ที่ Next.js รองรับเชื่อม `useSearchParams` และ Back/Forward เพื่อโหลด query นั้นใหม่ Reload/refresh อ่าน Server Page ใหม่
- แต่ละ URL ถือ data/error ของตัวเอง ไม่มีการแสดง rows ของ query ก่อนหน้าระหว่าง loading และ abort/ignore late responses เมื่อ query เปลี่ยน Retry ส่ง query เดิม ไม่เพิ่ม automatic mutation retry
- Runtime guards ตรวจ rows ทุกตัว (ไม่ใช้ขีดจำกัด recent20กับ full page), exact decimal-string total/money, pagination metadata และ archived filter options; จำนวนเงินใช้ BigInt/THB และเวลาตาม Asia/Bangkok Adjustment ใช้ source/destination เพื่อแสดงเครื่องหมาย ลด/เพิ่ม และแสดงเหตุผล ส่วน Transfer แสดงต้นทาง → ปลายทาง
- List labels มาจาก history response และ archived markers จาก filter-options ของ owner; ไม่เปลี่ยน active-only options ของ Income/Expense
- Session reset ล้าง list/options และ ignore late results ก่อน full-document auth navigation; ไม่ persist responses หรือ query drafts ใน browser storage และคง Income/ExpenseIntentProviders ใต้ layout เดิม
- Error แสดง safe Thai copy/request ID เมื่อมี พร้อม retry หรือ controls สำหรับแก้ invalid query เมื่อโหลดสำเร็จหลัง interaction โฟกัสหัวข้อผลการค้นหา; error โฟกัส summary

คำค้นอยู่ใน URL/history ตาม FT-12B ไม่บันทึก raw query ใน application logs และ [next.config.ts](next.config.ts) ปิด incoming request logs ของ `/transactions` และ `/api/transactions` ใน Dev ตาม Next.js logging API ไม่รวม Edit/Delete/Undo หรือ Transfer/Adjustment create Browser checks ใช้ [transaction-list-fixture.ts](test/e2e/transaction-list-fixture.ts) พร้อม session เดิมจาก Auth suite ผล TDG/checks และสิ่งที่ยังไม่ได้ตรวจอยู่ใน [FT-12B validation](../../docs/product/ft-12b-validation.md) การตรวจรับรวมและเจ้าของยืนยันอยู่ [FT-12C validation](../../docs/product/ft-12-validation.md)

## Edit Income/Expense และ conflict recovery (FT-13B)

PAR-211 ใช้ recovery reducer แยก phase และข้อมูลที่จำเป็นใน `edit/edit-recovery.ts` โดย RHF, API orchestration, synchronous locks และ session/route lifetime ยังอยู่ใน Container เดิม ดู [REF-02 validation](../../docs/product/ref-02-validation.md) สำหรับผล checks และเกณฑ์ตรวจรับที่ยังรอเจ้าของ

หน้า `/transactions/[id]/edit` ใช้ [Server Page](app/(app)/transactions/[id]/edit/page.tsx) อ่านรายละเอียด/version และ references ผ่าน transactions feature แล้วส่งให้ [Client Container](features/transactions/edit/transaction-edit-content.tsx) ซึ่งดูแลฟอร์ม/schema, submit, conflict และ read/retry ส่วน [View](features/transactions/edit/transaction-edit-view.tsx) รับ fields/status/callbacks ผ่าน props ใช้ controls และ exact money/Bangkok date adapters เดิม Transaction list มีลิงก์แก้ Income/Expense/Transfer พร้อม query เดิม ใช้ generated detail/update/conflict contracts ของ [FT-13A](../backend/README.md#edit-incomeexpense-backendapi-ft-13a)

Validation และ 409 ไม่ล้าง draft; conflict แสดงข้อมูลล่าสุดทุก field และการแทนค่าฟอร์มต้องยืนยัน Network/protocol/5xx บล็อกการส่งใหม่จนอ่านสถานะล่าสุดได้ ถ้า version ยังเดิม retry ได้โดยผู้ใช้ ถ้า latest ตรงกับ command และ draft ผู้ใช้กลับรายการได้โดยไม่ PATCH ซ้ำ หาก mutation สำเร็จแล้วแต่ invalidation ล้มเหลว retry เฉพาะการโหลด/กลับรายการ Session reset ล้างข้อมูลและ ignore late responses

หลัง success ใช้ [Server Function](features/transactions/api/revalidate.ts) invalidate list, create/recent, accounts และ Dashboard ที่มี implementation แล้ว จากนั้น client navigation กลับ query เดิมและ refresh เพื่อรักษา Income/Expense/Transfer intent providers ไม่เปลี่ยน lifetime หรือใช้ full-document navigation FT-16 ขยาย editor ให้รองรับ Transfer แล้ว ส่วน Adjustment edit, Budget และ Reports ยังไม่มี ผล tests/browser, TDG และข้อจำกัดอยู่ใน [FT-13B validation](../../docs/product/ft-13b-validation.md) ส่วนการตรวจรับรวมอยู่ FT-13C

[FT-13 validation](../../docs/product/ft-13-validation.md) รวมผลตรวจ A/B/C และ checklist เจ้าของ Browser suite เพิ่ม two-context conflict, two-owner isolation, archived references, manual balance matrix และ real committed response-loss/recovery ใช้ `FT13_E2E_DATABASE_FIXTURES=1` กับ `FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend` เฉพาะ local HTTPS Preview; SQL helper ตรวจ identity และคืน ledger snapshot ใน `finally` ไม่เปิด fixture flag กับ service ที่ไม่ใช่ test Preview

หน้า Edit แสดง warning ใต้ช่องบัญชีเมื่อยอดปัจจุบันของบัญชีที่เลือกจาก API ติดลบ พร้อมชื่อบัญชีและยอดที่ format แบบ exact minor units ยังบันทึกได้ตาม ACC-17/VAL-08 และ warning เปลี่ยนตามการเลือกบัญชี/ข้อมูลที่ reload ไม่คำนวณยอดคาดการณ์หลังแก้หรือสมมติยอดของ archived reference ที่ไม่มีใน snapshot

## Auth และ Onboarding (UI-07)

Login/Sign Up ใช้ Auth Shell, Small controls และ Light/Dark tokens เดิม เพิ่ม [public route tests](app/auth-routes.test.tsx) สำหรับ session/account gate, safe read failure และ explicit retry รวม regression ของ duplicate email, password confirmation, Sign Up ที่ปิดระหว่างกรอก, rate limit และ Onboarding prepare/status-read retry โดยรักษา form draft และ API contracts

[auth-presentation-fixture.ts](test/e2e/auth-presentation-fixture.ts) ตรวจ Login/Sign Up ทั้งสองธีมที่320×568,390×844,768×1024,1024×768,1440×900 รวม keyboard/focus, password fields, touch targets และ overflow โดยใช้ client validation เป็น readiness signalและไม่ส่ง Auth POST แต่ละ viewportเป็นtestแยกเพื่อคงtimeoutเดิม ส่วน disabled fixture ตรวจหน้า/API403และเส้นทางกลับLoginด้วยconfigurationจริง

[onboarding-recovery-fixture.ts](test/e2e/onboarding-recovery-fixture.ts) ใช้ผู้ใช้ใหม่ใน Auth scenario เดิม: ส่งคำขอสร้างบัญชีไปAPIจริงแล้วตัดเฉพาะresponse ตรวจว่าdraftยังอยู่และปุ่มretryอ่านบัญชีที่สร้างสำเร็จแล้วก่อนเปิดDashboard มีบัญชีเพียงหนึ่งและmutationเพียงครั้งเดียว ไม่เพิ่มSign Upเพื่อทดสอบกรณีนี้ ผลFull/scoped browserและข้อจำกัด429อยู่ใน [UI Foundation validation](../../docs/product/ui-foundation-validation.md)

## การตรวจรวม UI (UI-09)

[ui-presentation-fixture.ts](test/e2e/ui-presentation-fixture.ts) ตรวจหน้าที่โหลดแล้วโดยไม่ submit: Light/Dark, heading/labels, keyboard/focus, touch targets, navigation/dock clearance และ overflow พร้อมปิดบังข้อมูลโปรไฟล์ในภาพ สำหรับ System Status ที่ไม่มี theme control ใช้ theme cookie และ reload ผ่าน SSR จริง; ข้าม native inputs ที่ Base UI ซ่อนจาก accessibility tree

System Status มี browser regression ถาวรห้า viewport และ contrast ของ15คู่ semantic tokens ต่อธีม ส่วน [dashboard-presentation-fixture.ts](test/e2e/dashboard-presentation-fixture.ts) render Dashboard จริงกับ CSS/fonts จาก Preview และข้อมูลสมมติ12บัญชี เพื่อทดสอบชื่อยาว/ยอด exact/ยอดติดลบโดยไม่แก้ข้อมูล Preview วันที่ “ตรวจล่าสุด” ของ System Status ใช้ภาษาไทย ปี ค.ศ. และ Asia/Bangkok ตาม PRD พร้อม regression ที่ข้ามวัน/ปี

ผล Full/scoped E2E และ matrixทุกหน้าอยู่ใน [UI Foundation validation](../../docs/product/ui-foundation-validation.md) การตรวจ tokens/Chromium emulation ไม่แทน WCAG certification, native assistive technology, browser zoomจริงหรือเจ้าของตรวจรับ รายงานยังเก็บ Full Auth timeoutตามจริง

## Select และวันที่ผ่านปฏิทิน

Input ข้อความ/จำนวนเงิน/รหัสผ่านและ Textarea ยังคงใช้ shadcn primitives เดิม บัญชีและหมวด Income/Expense ใช้ [OptionSelect](components/ui/option-select.tsx) ที่ประกอบจาก Select ของ registry `@shadcn` (Base UI); placeholder เลือกเพื่อล้างค่าได้ Popup ใช้รายการที่เลื่อนภายในและรักษาลำดับบัญชีล่าสุด/หมวดใช้บ่อย รวมตัวเลือกที่ตรึงไว้ใน pending intent

[DatePicker](components/ui/date-picker.tsx) ประกอบจาก Button + Base UI Popover + [Calendar](components/ui/calendar.tsx) ของ registry `@shadcn` เลือกวันที่ผ่านปฏิทินเท่านั้น ไม่มีช่องพิมพ์วันที่ มีเดือน/วันภาษาไทย ปี ค.ศ. ปุ่มเดือนก่อน/ถัดไปและปุ่มล้าง ใช้ใน Onboarding/บัญชี และรักษาการล็อกวันที่ของบัญชีที่เคยมีธุรกรรม [DateTimePicker](components/ui/date-time-picker.tsx) แยกวันที่จาก shadcn Input `type="time" step="1"` ตาม [ตัวอย่าง Time Picker](https://ui.shadcn.com/docs/components/base/date-picker#time-picker) รองรับวินาที ส่วนการเลือกเวลาใช้ UI ของ browser/อุปกรณ์ การเลือก/ล้างแต่ละส่วนรักษาอีกส่วนไว้ ค่า partial ยังคงให้ schema เดิมตรวจ ไม่เติมเวลาหรือวันที่อัตโนมัติ

DatePicker รองรับ viewport 320px แล้ว: เมื่อแคบกว่า 360px Popup เว้นขอบจอ 4px และ Calendar padding 2px ต่อด้าน โดยคงปุ่มวันที่ 44px ครบเจ็ดคอลัมน์และ focus outline อยู่ด้านใน; ขนาดอื่นและ Popover ของส่วนอื่นใช้ defaults เดิม ดู [ผลแก้ review finding](../../docs/product/ui-foundation-validation.md#แก้-calendar-overflow-ที่-320px--2-ตุลาคม-2026-working-tree)

Containers เชื่อม React Hook Form ผ่าน Controller/useController แล้วส่ง controlled bindings ให้ส่วนแสดงผล DatePicker เก็บ `YYYY-MM-DD`; DateTimePicker เก็บ wall-time string เดิม และไม่ normalize draft เมื่อ mount การแปลง Asia/Bangkok → UTC รวม historical offsets ยังคงเป็นหน้าที่ schema ของ feature Calendar ตั้ง `timeZone="UTC"` ภายในเพื่อแทน civil date โดยไม่เลื่อนวันตาม timezone ของอุปกรณ์; ไม่ได้ใช้ UTC แปลความหมายเวลาธุรกรรม Popover ปิดเมื่อ controls ล็อกและรองรับ keyboard/Escape/focus return

ติดตั้ง Calendar ผ่าน `corepack pnpm dlx shadcn@latest add @shadcn/calendar -y` โดยคง Button เดิมไว้; Calendar ใช้ `react-day-picker` และ `date-fns` ตาม registry ถอด source/CSS/registry ของ UIArc และ dependency `motion` แล้ว ขนาด Small, มุม fields 10px, semantic Light/Dark tokens, outline focus เดิม และปุ่มไม่มี hover animation ยังใช้ร่วมกัน

ฟอร์มรายรับ/รายจ่ายใหม่เริ่มด้วยวันและเวลาปัจจุบันตาม Asia/Bangkok จาก server (รวมวินาที) และ reset หลังบันทึกสำเร็จด้วย clock ปัจจุบัน ส่วนบัญชี/Onboarding เริ่มด้วยวันที่วันนี้จาก server; การเปิด picker/กลับมามี intent draft ไม่ทับค่าเดิม ดูผลตรวจชุดปัจจุบันใน [validation](../../docs/product/ui-foundation-validation.md#shadcn-datetime-picker--2-ตุลาคม-2026-working-tree)

## Accounts Page Container/View

[AccountsPageContent](features/accounts/accounts-page-content.tsx) ถือ reads/selection/RHF/mutation/conflict/dirty-draft recovery และสร้าง AccountFormDialog/AccountDraftConfirmation พร้อม bindings/refs/callbacks; [AccountsPageView](features/accounts/accounts-page-view.tsx) แสดงรายการจาก props และวาง dialog slots ในตำแหน่งเดิม การปิด/เปิด draft, status read ก่อน mutation ใหม่, pending locks และ used-account guards คงเดิม

## Auth Containers/Views

LoginForm/SignUpForm ถือ RHF, validation, mutation/errors/retry และ session reset/full-document navigation แล้วส่ง bindings ไป LoginFormView/SignUpFormView; LogoutButton ถือ in-flight guard และ mutation แล้วใช้ LogoutView แสดงสถานะ SettingsPageContent อ่าน current user และประกอบ ChangePasswordForm ให้ SettingsView ผ่าน slot ส่วน ChangePasswordView แสดง trigger/failure และประกอบ ChangePasswordDialog เดิม โดย refs, password binding, close/reopen/reset และ unknown-outcome state ยังอยู่ใน ChangePasswordForm

## Onboarding Container/View

[OnboardingPageContent](features/onboarding/onboarding-page-content.tsx) ถือ preparation promise, RHF/schema, error mapping/focus และ unknown-outcome recovery; [OnboardingFormView](features/onboarding/onboarding-form-view.tsx) รับ bindings/errors/status/callbacks และคง markup เดิม Preparation สำเร็จจึงแสดงฟอร์ม และการ retry ที่ผล mutation ยังไม่แน่ชัดยังอ่านสถานะบัญชีก่อนส่งอีกครั้งตาม workflow เดิม

## Accounts public API และ Dashboard

Accounts browser/server adapters อยู่ใน `features/accounts/api/` โดย Onboarding ใช้ `readBrowserAccounts` และ account form schema/types ผ่าน [Accounts client entrypoint](features/accounts/client.ts) ส่วน routes/layouts ใช้ `readAccounts` ผ่าน [Accounts server entrypoint](features/accounts/server.ts) โดยตรง Dashboard ที่รับ accounts/month ผ่าน props อยู่ใน `features/reporting/dashboard/` และเปิดผ่าน [Reporting server entrypoint](features/reporting/server.ts) Onboarding ถือ account gate และ first-account workflow ต่อไป

## โครงสร้าง Transactions

Transactions แยก `income/`, `expense/` และ `transfer/` สำหรับ Container/View/schema/provider พร้อม tests ข้างโค้ด, `recent/` สำหรับรายการและ formatting, `api/` สำหรับ browser/server adapters และ contract guards, `model/` สำหรับ intent protocol, preferences, failure classification และ amount/date helpers ที่ใช้ร่วมกัน, `components/` สำหรับ navigation ใช้ [server entrypoint](features/transactions/server.ts) ใน routes/layouts และคง providers ใต้ authenticated layout ผล baseline และ checks ของการย้ายอยู่ใน [Frontend Refactor validation](../../docs/product/frontend-refactor-validation.md)

## Income form และ network retry (FT-10D)

REF-01 ใช้ discriminated union ใน [transaction-intent.tsx](features/transactions/model/transaction-intent.tsx) สี่ phase คือ `idle`, `pending`, `unresolved` และ `settled` พร้อม pure transition functions ภายใน factory เดิม มี intent เฉพาะ pending/unresolved และมี outcome เฉพาะ settled; validation/rejected failure อยู่ใน rejected outcome ส่วน unknown/conflict อยู่ใน unresolved เท่านั้น Income/Expense ยังคงแยก contexts, synchronous ref lock, generation cancellation และ provider lifetime เดิม ผลตรวจรายข้อและสถานะ owner review อยู่ใน [REF-01 validation](../../docs/product/ref-01-validation.md)

[หน้าเพิ่มรายรับ](app/(app)/transactions/new/page.tsx) อ่านบัญชี active, หมวดรายรับและรายการล่าสุดฝั่ง server แล้วส่งให้ [IncomePageContent](features/transactions/income/income-page-content.tsx) Container ดูแล React Hook Form/Zod, validation/error mapping และ derived reads แล้วส่ง field bindings, สถานะและ callbacks ให้ [IncomeFormView](features/transactions/income/income-form-view.tsx) แสดงผลจาก props ฟอร์มใช้จำนวนเงินบาทแบบ string → exact minor units, เวลาเริ่มต้น Asia/Bangkok และ optional Unicode NFC note การแปลง wall time ใช้ IANA zone ก่อนส่ง UTC instant; tracking boundary เปรียบเทียบ local date ส่วน API เป็น source of truth ของ validation และเวลา server

- Browser mutation ใช้ transport เดิม พร้อม CSRF/session และ `Idempotency-Key` ที่สร้างด้วย `crypto.randomUUID()` ต่อ intent ไม่มี automatic mutation retry
- ระหว่าง pending หรือผล network/protocol/`5xx` ยังไม่แน่ชัด ล็อกทั้งห้าช่องและเก็บ payload/key/raw draft/ตัวเลือกเดิมใน [IncomeIntentProvider](features/transactions/income/income-intent-provider.tsx) ใต้ authenticated layout ปุ่ม “ตรวจผล / ลองอีกครั้ง” ส่งชุดเดิมโดยไม่ผ่านการสร้าง key ใหม่หรือ validate references ซ้ำ จึง replay ได้แม้บัญชี/หมวดถูก archive ระหว่างรอผล
- “ตรวจรายการล่าสุด” อ่านข้อมูลเพื่อประกอบการตรวจเท่านั้น ไม่ใช้การจับคู่รายการเพื่อสรุปว่า intent สำเร็จ และไม่ปลดล็อก intent ที่ยังไม่ยืนยัน `409 IDEMPOTENCY_CONFLICT` คง key/draft และแสดง safe request ID; `422` map fieldErrors/focus และเปิดให้แก้ข้อมูลเป็น intent ใหม่
- Success/replay ล้างฟอร์ม โหลดบัญชี/รายการ/ตัวเลือกจาก API และเรียก `router.refresh()`; ไม่บวก balance ฝั่ง client ยอดติดลบแสดงคำเตือน หากโหลด views ล้มเหลวหลังยืนยัน success แสดงสถานะแยกและปุ่ม retry เฉพาะ reads
- [หน้ารายการ](app/(app)/transactions/page.tsx) ใช้ list/query/page/filter-options API ของ FT-12A พร้อม UI/URL state ของ FT-12B ส่วน recent ไม่เกิน 20 รายการยังอยู่ในฟอร์ม Income/Expense และ FT-11B selection hints คงเดิม

Intent อยู่เฉพาะ memory ของ authenticated layout จึงอยู่ต่อเมื่อเปลี่ยนหน้าภายในแอปและกลับมา ฟอร์มคืน raw draft เดิม และ request ที่จบขณะอยู่หน้าอื่นยังส่งผลกลับมาแสดงได้ครั้งเดียว การ reload/ปิดหน้า/เปลี่ยน session ทิ้ง memory ไม่มี browser storage หรือ offline queue ผลตรวจจริงและข้อจำกัดของ FT-10D อยู่ใน [Local Development](../../infra/README.md#ผลตรวจ-ft-10d--29-กันยายน-2026); หลักฐาน HTTPS Preview/full-stack และ checklist สำหรับเจ้าของตรวจรับ parent FT-10 อยู่ใน [FT-10E validation](../../docs/product/ft-10-validation.md)

เมื่อมี submitted intent ที่ยังไม่ยืนยันผล ติด `beforeunload` เพื่อให้ Browser เตือนก่อน refresh/ปิดแท็บ รวมถึงเมื่ออยู่หน้าอื่นในแอป ยกเลิกการออกแล้ว retry ต่อได้ ส่วนยืนยันการออกจะทิ้ง memory คำเตือนใช้ข้อความมาตรฐานของ Browser และอาจไม่แสดงในบางสถานการณ์บนมือถือ ดูข้อจำกัดใน [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event)

Logout/Password Change สำเร็จและ required-session `401` แจ้ง reset ผ่าน browser transport ก่อนเปลี่ยน document Provider ล้าง intent/outcome และยกเลิกคำเตือนทันที พร้อมไม่รับ late response ของ generation เดิม `CSRF_INVALID` ล้างเฉพาะ CSRF cache จึงยัง retry intent เดิมได้

## ฟอร์มบัญชีและรหัสผ่านใน Dialog

[Accounts Container](features/accounts/accounts-page-content.tsx) เป็นเจ้าของ RHF, draft, version/conflict และ API; [Account Form Dialog](features/accounts/account-form-dialog.tsx) รับ bindings/status/callbacks เป็น Presentational ฟอร์มเดิมทั้งสี่ field อยู่ใน Dialog ที่เปิดจากปุ่มเพิ่ม/แก้ ปิดแล้วเก็บ draft/errors/conflict ใน memory จนออกจากหน้าหรือ reload เปิดงานเดิมต่อได้; เปลี่ยนงานที่มี dirty draft ใช้ Alert Dialog ยืนยันทิ้งข้อมูล เริ่ม focus ที่ “กรอกต่อ” Unknown save outcome คงคำเตือนและบังคับ status read ก่อนเริ่ม mutation ใหม่ สำเร็จใช้ API response อัปเดตรายการแล้วปิดฟอร์ม

[Change Password Container](features/auth/settings/change-password-form.tsx) ยัง mounted บน Settings; [Password Dialog](features/auth/settings/change-password-dialog.tsx) แสดงผลจาก props ปิดแล้วล้าง password เปิดใหม่ว่าง field errors ล้างเมื่อเริ่มพิมพ์ ส่วน unknown-outcome warning คงอยู่บน Settings/เมื่อเปิดใหม่ สำเร็จ reset session ก่อนกลับ Login ตาม [workflow](../../docs/product/workflows/03-password-change/README.md)

Shared [Dialog](components/ui/dialog.tsx) และ [Alert Dialog](components/ui/alert-dialog.tsx) จาก registry `@shadcn` ใช้ Base UI เดิม โดยไม่ overwrite Button `DialogContent variant="form"` เต็มจอเมื่อ <768px และ centered บนจอกว้าง (บัญชีสูงสุด512px/รหัสผ่าน448px) Header/footer คงที่ body เลื่อน จำกัดความสูงด้วย `dvh`/safe areas Backdrop ไม่ปิดฟอร์ม และ pending ล็อก fields/close/submit Calendar ใช้ Popover ซ้อน Dialog เดิม Escape ปิดทีละชั้นและคืน focus; ไม่เปลี่ยน API/DTO/database/routes หรือ intent providers ผลตรวจจริงและข้อจำกัดอยู่ใน [UI validation](../../docs/product/ui-foundation-validation.md)

## เริ่ม Full Stack

เปิด Git Bash ที่ repository root แล้วใช้ entrypoint กลาง:

```bash
bash infra/app.sh dev
```

เปิด [http://127.0.0.1:3000/system-status](http://127.0.0.1:3000/system-status) สำหรับ Dev คำสั่งนี้ติดตั้ง dependencies จาก lockfile เมื่อจำเป็น แล้วเริ่ม PostgreSQL, Caddy, Air และ Next.js ดู Preview, HTTPS, certificate และ lifecycle ทั้งหมดใน [Local Development](../../infra/README.md)

หากต้องการรันเฉพาะ Next.js ให้เริ่ม Go API ที่ `127.0.0.1:8080` ก่อน แล้วเรียกจากโฟลเดอร์นี้:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

เฉพาะ `NODE_ENV=development` เท่านั้นที่ [next.config.ts](next.config.ts) rewrite `/api/:path*` ไปยัง Go API เพื่อให้ browser เรียก relative URL และไม่ต้องเปิด CORS

## System Status และ API transport

[หน้า System Status](app/system-status/page.tsx) เป็น dynamic Server Component ซึ่งอ่านสถานะครั้งแรกผ่าน server transport แล้วส่งค่าเริ่มต้นให้ [Client Component](components/system-status/system-status-panel.tsx) สำหรับปุ่ม “ตรวจอีกครั้ง”

| ส่วน | พฤติกรรม |
|---|---|
| Server transport | อ่าน `API_INTERNAL_URL`, ใช้ `cache: "no-store"` และ forward เฉพาะ secure session cookie หรือ development fallback; health probe มี timeout 2 วินาที |
| Browser transport | รับเฉพาะ `/api/*`, bootstrap/cache CSRF ก่อน mutation, แยก public/required session และไม่ retry unsafe request |
| Error handling | แปลง HTTP/network/protocol failure เป็น typed error และ presenter ภาษาไทยโดยไม่เก็บ raw backend message หรือ response body |

[health.ts](lib/api/health.ts) import `HealthResponse` และ `ErrorResponse` จาก [generated/platform.ts](lib/api/generated/platform.ts) พร้อมตรวจ shape ของ payload ตอน runtime ส่วน [Auth server API](features/auth/api/server.ts), [Sign Up browser API](features/auth/signup/api.ts), [Login browser API](features/auth/login/api.ts), [Logout browser API](features/auth/logout/api.ts) และ [Change Password browser API](features/auth/settings/api.ts) ใช้ DTO/transport contract จาก [generated/auth.ts](lib/api/generated/auth.ts) และตรวจ response ตามชนิดของ endpoint Generated files เป็นผลลัพธ์จาก Go DTO ใน Backend และห้ามแก้ด้วยมือ ใช้คำสั่งนี้เมื่อ contract เปลี่ยน:

```bash
bash infra/app.sh generate-contracts
```

คำสั่ง `check` install จาก frozen lockfile แล้ว generate ลง temporary tree ตรวจ inventory/manifest/bytes ของ Platform/Auth/Ledger contracts, JSON Schema และ standalone validators โดยไม่แก้ tracked outputs ก่อนรัน Frontend test/lint/typecheck/build

PAR-222 ให้ [TransactionDetail production predicate](lib/api/transaction.ts) import standalone Ajv output โดยไม่ compile schema ใน browser/server แล้ว ลบ pilot wrapper และ handwritten Detail field guard โดยคง requested ID/version checks และ safe snapshot projection ดู [inventory และ validation](../../docs/architecture/transaction-detail-validation.md) Dependencies ของ build tool pin Ajv 8.20.0 และ `schema-ajv-formats` alias ของ ajv-formats 3.0.1 โดยคง optional formats 2.1.1 ของ form resolver เดิม ดู [compatibility matrix/validation](../../docs/architecture/schema-generation-pilot.md) และ [DEC-0010 accepted](../../docs/decisions/0010-generated-schema-compatibility-pilot.md)

PAR-224 ให้ [Account boundary](lib/api/account.ts) export `isAccountSummary` จาก [generated AccountSummary validator](lib/api/generated/validators/account-summary.mjs) โดยตรง Accounts, Onboarding, Transaction account reads และ conflict parser จึงใช้ schema เดียวกันผ่าน entrypoints เดิม `isAccountList` คง native `Array.every`; safe snapshot projection, version equality, Container state และ mutation/retry lifetime คงเดิม ไม่มี runtime compiler หรือ handwritten Account shape guard สำรอง ดู [inventory, compatibility และผลตรวจ](../../docs/product/account-schema-validation.md)

Ledger runtime guards ตรวจ `type` จากค่าต้นฉบับว่าเป็น primitive string ก่อนตรวจ enum ใน [Account summary](lib/api/account.ts), [Transaction detail](lib/api/transaction.ts) และ [Transaction summary/filter options](features/transactions/api/contract.ts) ไม่แปลง array หรือ object เป็น string เพื่อยอมรับ DTO ข้อมูล success ที่ไม่ผ่าน guard เป็น protocol error ทั้ง server/browser transports ส่วน conflict ที่มี envelope ถูกต้องยังเป็น safe HTTP error โดยตัด snapshot ที่ไม่ผ่าน guard ออก และคง field allowlist ของ snapshot ที่ถูกต้องตามเดิม

Transaction list guards แยกการตรวจ summary แต่ละรายการออกจาก list wrapper แล้วตรวจ page และ filter groups เป็นลำดับขั้น คง signed decimal amount, timestamp, nullable references, BigInt pagination และ uniqueness ของ IDs ตาม contract เดิม

`API_INTERNAL_URL` เป็น server-only environment และห้ามใช้ prefix `NEXT_PUBLIC_` ค่า Dev เริ่มต้นคือ `http://127.0.0.1:8080` ส่วน Preview กำหนด `http://api-preview:8080` ใน Compose `APP_ACCESS_MODE=maintenance` ทำให้ document routes ยกเว้น `/system-status` ตอบหน้า Maintenance ภาษาไทยด้วย `503`, `Retry-After` และ `no-store`; ค่าที่ไม่กำหนดใช้ `live` และค่าอื่นถูกปฏิเสธ

## Theme, shells และ route boundary

Root layout อ่าน cookie `finance_theme` ก่อน render โดยยอมรับ `light`, `dark` และ `system` ค่าอื่นใช้ `system` Theme control เขียน cookie อายุ 1 ปีแบบ `SameSite=Strict`, `Path=/`, ไม่มี `Domain` และเพิ่ม `Secure` เมื่อหน้าใช้ HTTPS ระบบใช้ `prefers-color-scheme` กับค่า `system` จึงส่ง theme ที่ถูกต้องตั้งแต่ HTML แรกโดยไม่ใช้ inline bootstrap script

[AuthShell](components/shells/auth-shell.tsx) และ [AppShell](components/shells/app-shell.tsx) เป็น presentation-only composition ที่รับ feature actions ผ่าน props โดย `/sign-up`, `/login` และ route group ของ `/onboarding` ใช้ AuthShell ส่วน protected business layout เตรียม AppShell ซึ่งใช้ navigation model และ semantic links ชุดเดียว โดย CSS แสดง bottom navigation ต่ำกว่า `768px` และ sidebar ตั้งแต่ `768px` ขึ้นไป

หน้า `/sign-up` และ `/login` ตรวจ current session ฝั่ง server ก่อน render ผู้มี valid session ถูก redirect ไป `/onboarding` หากยังไม่มีบัญชีการเงิน หรือ `/` หากมีบัญชีแล้ว; Sign Up ยังคงเคารพ availability toggle ส่วน Login แสดง generic credential/rate-limit state เก็บ identifier แต่ล้าง password หลัง failure ทั้งสองฟอร์มใช้ shared browser transport และ `location.replace` ไปตาม account gate หลัง authenticated identity เปลี่ยน Logout action ที่ protected layouts ส่งให้ shell ใช้ shared `204 No Content` transport, ล้าง browser session state และ `location.replace("/login")`; เมื่อ Backend ตอบ `5xx` จะคงหน้าเดิมพร้อม safe retryable error

หน้า `/settings` อยู่ใต้ protected App layout และใช้ identity จาก `GET /api/auth/session` ที่ layout อ่านอยู่แล้วผ่าน authenticated-user context เพื่อแสดง username/email แบบ read-only ฟอร์มเปลี่ยนรหัสผ่านมีเฉพาะรหัสผ่านใหม่ นับ Unicode code points 12–128 โดยไม่ trim ส่งผ่าน required-session transport และหลัง `204` จะล้าง browser session state พร้อม `location.replace("/login")`; network/unknown outcome แสดงข้อความที่ไม่กล่าวอ้างว่า rollback แล้ว

Protected App layout และ Onboarding layout อ่าน session กับ active accounts จาก API ฝั่ง server ทุก request เพื่อบังคับ account gate: ผู้ใช้ที่ไม่มีบัญชีไป `/onboarding` และผู้ใช้ที่มีบัญชีแล้วไป `/` หน้า Onboarding เรียก prepare แบบ idempotent ผ่าน required-session browser transport ก่อนแสดงฟอร์มบัญชีแรก ฟอร์มตรวจชื่อ ประเภท ยอดตั้งต้นแบบ signed minor units โดยไม่ใช้ floating point และ ISO date ก่อนส่ง `POST /api/onboarding/complete` เมื่อสำเร็จใช้ `location.replace("/")`; เมื่อผลลัพธ์ไม่แน่ชัด การลองใหม่ตรวจบัญชีที่มีอยู่ก่อนส่ง mutation ซ้ำ หน้า `/` แสดง Dashboard เดือนปัจจุบัน ยอดรวมและ active accounts จาก `GET /api/accounts` โดยยอดตั้งต้นเป็น balance และไม่แสดงเป็น Income

หน้า protected `/settings/accounts` โหลด active accounts ฝั่ง server และใช้ required-session browser transport สำหรับ `POST /api/accounts`, `PATCH /api/accounts/:id` และการตรวจรายการล่าสุด ฟอร์มใช้ validation เดียวกับ Onboarding โดยไม่เปลี่ยนพฤติกรรมบัญชีแรก; แปลงเงินด้วย `BigInt` และแสดง Local Date จากส่วนประกอบวันที่โดยตรง ระหว่างรอบันทึกจะปิดช่องชื่อ ประเภท ยอดตั้งต้น และวันที่เพื่อป้องกันการแก้ข้อมูลที่ไม่ได้ส่งไป server; เมื่อ validation ผิดพลาดจะรักษา draft และคืนโฟกัสหลังช่องกรอกเปิดใช้งานอีกครั้ง เมื่อแก้บัญชีจะส่ง version ล่าสุดที่อ่านไว้; `409 RESOURCE_CONFLICT` เก็บ draft และแสดง `currentAccount` ที่ตรวจรูปทรงแล้วให้ผู้ใช้เลือกโหลดใหม่ หากผล mutation ไม่แน่ชัดจะต้องตรวจรายการก่อนส่งซ้ำ API ยังเป็นผู้บังคับกฎว่าหลังบัญชีมีธุรกรรมแล้วห้ามแก้ยอดตั้งต้นและวันที่เริ่มติดตาม หน้า archive/unarchive/delete, Transaction, Budget และ Dashboard เต็มยังไม่มี implementation

## CSP และ response headers

[proxy.ts](proxy.ts) สร้าง nonce ใหม่ต่อ document/prefetch request และส่ง Content Security Policy แบบ enforce ให้ Next.js ใส่ nonce กับ framework scripts/styles Proxy นี้ไม่ตรวจ session และไม่เรียก Go API โดย matcher ตัด `/api/*`, static assets, image optimization และ favicon ออก พร้อมทำหน้าที่เป็น Web maintenance gate จาก runtime configuration

[Root Layout](app/layout.tsx) อ่าน `x-nonce` ที่ proxy เขียนทับแล้วส่งเป็น `initialNonce` ให้ [DocumentCSPProvider](providers/document-csp-provider.tsx). Client Provider เก็บค่าเริ่มต้นใน React state แล้วส่งให้ public `CSPProvider` ของ Base UI เพื่ออนุญาต inline styles ของ shared components เช่น Select โดยใช้ policy เดิม. Nonce คงเดิมทั้ง client navigation และ `router.refresh()` ซึ่งอาจส่ง props ใหม่จาก Server Layout; document ใหม่ mount Provider ด้วย nonce ใหม่. ไม่มีการสร้าง nonce ฝั่ง client หรือคัดลอก stylesheet ภายใน library

[Document refresh HTTPS spec](test/e2e/csp-document-refresh.spec.ts) ใช้ `CSP_DOCUMENT_REFRESH_E2E=1` และ `FT16_OWNER_IDENTIFIER`/`FT16_OWNER_PASSWORD` ของ dedicated owner ที่มีบัญชีอยู่แล้วบน official Preview. Spec หยุดเฉพาะ Preview database ผ่าน lifecycle เดิมเพื่อเข้า RouteUnavailable และเริ่มฐานข้อมูลคืนใน `finally` ก่อนกด Retry จริง. ตรวจว่าไม่มี Base UI stylesheet ก่อน refresh, stylesheet แรกใช้ nonce ของ document เดิมและ browser ยอมรับ, ไม่มี `style-src` violation หรือ CSP console error และ hard reload รับ nonce ใหม่. บันทึก total CSP events พร้อม phase/directive/disposition/resource category แยกจาก style violations; Zod v4 มี caught eval-capability probe ที่สร้าง `script-src/eval` event ได้แม้ใช้งาน runtime parser ต่อได้. ไม่แก้ CSP policy หรือ Zod configuration ในงานนี้. ปิด automatic screenshots/video/trace ก่อน login และไม่สมัครผู้ใช้หรือ seed ข้อมูล. การรันนี้ทำให้ Preview database ไม่พร้อมใช้งานชั่วคราว จึงต้องรันโดยไม่มี checks/browser/lifecycle อื่นพร้อมกัน

Next.js เป็นเจ้าของ CSP, `Referrer-Policy` และ `private, no-store` ของ HTML; Caddy เป็นเจ้าของ TLS/HSTS; Go API เป็นเจ้าของ API `no-store`, `nosniff`, JSON content type และ request ID การทดสอบ Preview ตรวจ final response ผ่าน Caddy เพื่อป้องกัน header ซ้ำหรือถูก overwrite

## ตรวจโค้ด

ESLint บังคับ public feature entrypoints, shared-layer boundaries และ aliases เมื่อข้าม directory รวม literal dynamic imports [local graph rule](eslint-boundaries.mjs) ใช้ TypeScript resolver ตรวจ normalized module identities และ runtime imports ผ่าน helpers/barrels/re-exports ของ Client กับ Views Production computed imports/CommonJS และ unresolved local runtime imports ทำให้ check ไม่ผ่าน โดยอนุญาตไฟล์ asset ของ Next ที่มีอยู่จริง ราย scope, Server Function boundary และข้อจำกัดอยู่ใน [Frontend Architecture](../../docs/architecture/frontend-architecture.md#static-analysis-ที่มี-implementation)

`lint` รับ warnings ได้ศูนย์และปิด inline ESLint configuration เพื่อไม่ให้ source suppression ข้ามกฎ `typecheck` ใช้ `next typegen && tsc --noEmit` ตรวจ route types และ source แยกก่อน tests/build ทั้งสองคำสั่งเป็นส่วนของ `bash infra/app.sh check` และ CI เดิม [ownership tests](test/feature-boundaries.test.ts) กับ [runtime graph tests](test/runtime-boundaries.test.ts) รัน ESLint config จริง

ESLint บังคับ named object types ใน handwritten TS/TSX/MTS/CTS รวม props, signatures, generics และ nested shapes ใช้ direct object/mapped `type` aliases หรือ interfaces และแยก nested shapes เป็น named aliases อนุญาต inferred runtime objects ยกเว้น generated contracts เฉพาะกฎนี้โดยยังตรวจ ownership เดิม ราย scope, declarations, parentheses และ `.cts` typecheck limitation อยู่ใน [Frontend Architecture](../../docs/architecture/frontend-architecture.md#static-analysis-ที่มี-implementation) [Named type tests](test/named-object-types.test.ts) ตรวจ config และ actual CLI โดยไม่รับ parser/ignored-file false passes

`lint:deprecated` ใช้ [typed ESLint config](eslint.deprecated.config.mjs) กับ [lint TS project](tsconfig.eslint.json) และ upstream `@typescript-eslint/no-deprecated` จาก `typescript-eslint` ที่ pin `8.69.0` ตรวจ TS/TSX/MTS/CTS และ JS/JSX/MJS/CJS รวม tests/tooling ยกเว้น dependencies และ output ปิด inline suppressions และรับ warnings ได้ศูนย์ แยก config จาก architecture เพื่อให้ fake-file probes เดิมยังทำงาน ส่วน `lint:packages` parse `pnpm-lock.yaml` ด้วย pinned `js-yaml` และปฏิเสธ package ที่มี `deprecated` metadata ทั้งสอง stages อยู่ใน `lint`

มีข้อยกเว้น package เฉพาะ `eslint@9.39.5` พร้อม reason ปัจจุบันและพิมพ์ `[known exception]` ทุกครั้ง เพราะ `eslint-plugin-react@7.37.5` ยังไม่รองรับ ESLint 10 เวอร์ชันหรือ reason ที่เปลี่ยนไม่ผ่าน Metadata เป็น snapshot ใน lockfile ไม่ใช่การตรวจ registry ล่าสุด รายละเอียดอยู่ใน [Frontend Architecture](../../docs/architecture/frontend-architecture.md#static-analysis-ที่มี-implementation)

`test` รัน `test:static` ทั้งสี่ checker suites ก่อน แล้วรัน tests ที่เหลือ โดย exclude เฉพาะสี่ไฟล์ที่รันไปแล้ว เพื่อให้การโหลด ESLint/TypeScript ไม่แย่ง CPU กับ UI/HTTP tests ทุก assertions และ business-test timeouts คงเดิม ESLint config initialization มี setup budget 30 วินาทีแยกจากแต่ละ test case [Deprecation probes](test/deprecated-gates.test.ts) ใช้ไฟล์ใน TS project จริงและตรวจ CLI exit ส่วน Vitest ใช้ Vite `resolve.tsconfigPaths` แทน deprecated `tsconfck` ผ่าน `vite-tsconfig-paths`

[Full-stack CI](../../.github/workflows/ci.yml) พัก runtime/component tests และ Integration/Playwright ชั่วคราวด้วย `FINANCE_CI_PAUSE_RUNTIME_TESTS: "true"` เมื่อ `CI=true` และ flag เป็น `true` เท่านั้น `app.sh check` เรียก `pnpm test:static` พร้อมข้อความ `PAUSED / NOT RUN` โดยยังตรวจ contracts/lint/typecheck, 175 static checker tests ในสี่ suites และ build Flag เดียวกันพัก Backend unit tests, tools-module unit tests, production shell behavior tests และ Windows behavior tests ด้วย ค่า local ปกติและคำสั่ง `pnpm test` โดยตรงยังรันครบทั้ง static และ runtime เปลี่ยน flag ใน workflow เป็น `"false"` เพื่อคืนการตรวจ แล้วดูผล workflow จริงก่อนอ้าง coverage ครบ สถานะเขียวระหว่างพักไม่ยืนยัน full-stack หรือ production readiness รวม reusable gate ของ Production Delivery ดู [ขอบเขต CI ที่พัก](../../infra/self-hosted/README.md#พัก-runtime-tests-ใน-ci-ชั่วคราว)

[Vitest configuration](vitest.config.mts) จำกัด CI ที่มี environment variable `CI` ให้ใช้ 1 worker; local ที่ไม่มี `CI` ใช้ 2 workers โดยคง assertions, real controls และ timeout เดิม เมื่อ runtime tests ไม่ได้พักและ Full-stack CI กำหนด `FINANCE_CI_RESOURCE_MODE=desktop` คำสั่ง `test` ใช้ [runtime configuration](vitest.runtime.config.mts) เพิ่ม runtime tests เป็น 2 workers ส่วน `test:static` ใน CI ยังคง 1 worker และรันจบก่อน runtime tests เช่นเดิม Playwright ยังคง 1 worker และลำดับ scenarios เดิม

โหมด `desktop` กำหนด `experimental.cpus=2` ใน [Next configuration](next.config.ts) เฉพาะเมื่อ opt-in เพื่อจำกัด build worker pool ที่ Next.js รองรับ ค่านี้ไม่ใช่ hard limit ของ native compiler threads Workflow จำกัด V8 old-space heap ด้วย `NODE_OPTIONS=--max-old-space-size=1536` ต่อ process ซึ่งไม่ใช่เพดาน RAM รวมของ Node หรือ CI ทั้งหมด [Dockerfile](Dockerfile) รับโหมดนี้ผ่าน build argument เฉพาะ build stage โดยไม่เพิ่ม heap setting ให้ runtime image ค่า Dev/Preview/production ที่ไม่ได้ opt-in คงเดิม ดู [ขอบเขต resource budget](../../infra/self-hosted/README.md#resource-budget-ของ-full-stack-ci)

ตรวจ type-only migration ซ้ำจาก `apps/frontend` ด้วย `node tools/verify-type-migration.mjs --base <commit>` [Verifier](tools/verify-type-migration.mjs) เปรียบเทียบ emitted JavaScript, generated/compiler inputs และ runtime inventory กับ base ที่ระบุ พร้อม self-check และ explicit governance/probe exceptions ใช้ร่วมกับ lint/typecheck/tests/build ตามขอบเขตหลักฐานใน Frontend Architecture

ก่อนออกจากหน้าที่มี unresolved Income/Expense intent ใช้ `beforeunload.preventDefault()` ตามขอบเขต modern browsers ใน [PRD](../../docs/product/prd-thai.md#14-non-functional-requirements) ถอด deprecated `returnValue` fallback สำหรับ browser เก่าออก State owner, listener lifetime และเงื่อนไข intent เดิมยังคงอยู่ การผ่าน unit tests ไม่ยืนยันว่า browser แสดง prompt จริง

เรียก checks ทั้งโปรเจกต์จาก repository root:

```bash
bash infra/app.sh check
```

หรือเรียกเฉพาะ Frontend จากโฟลเดอร์นี้:

```bash
pnpm test
pnpm lint
pnpm typecheck
pnpm build
pnpm exec playwright test --list
```

Vitest ใช้ jsdom, React Testing Library, `user-event`, `jest-dom` และ MSW โดยทดสอบผ่าน HTTP boundary จริงของ test; route layout tests จำลองผลอ่าน session/accounts เพื่อยืนยัน redirect และ safe error state ส่วนการทำงานจริงข้าม Server Components และ Backend ตรวจด้วย E2E

`build` ต้องสร้าง `.next/standalone/server.js` สำหรับ production image ส่วน E2E จริงต้องมี Preview ทำงานและ Chromium ที่ติดตั้งด้วย `pnpm exec playwright install chromium` ก่อน:

```bash
pnpm test:e2e
```

Playwright ใช้ browser context ที่ยอมรับ local CA เฉพาะ test นี้และตรวจ System Status, initial theme, CSP nonce, final response headers รวมถึง Sign Up → category preparation → Onboarding → Dashboard → reload, prepare พร้อมกัน, invalid account payload ที่ไม่สร้างบัญชี, Login ของผู้ใช้ที่ยังไม่มีบัญชี, route guard, keyboard และ viewport ขั้นพื้นฐาน ตลอดจน session rotation → Logout → Login ด้วย email/username บน HTTPS Preview Auth scenario เดียวกันสร้างสอง active sessions แล้วทำ Login → Settings → Change Password → บังคับกลับ Login พร้อมยืนยันว่า session เดิมทั้งสองใช้ต่อไม่ได้ รหัสผ่านเดิม Login ไม่ได้ และรหัสผ่านใหม่ Login ได้ ส่วน Go smoke client ยังคงตรวจ certificate chain และ hostname จริง Auth E2E ใช้ `SIGNUP_E2E_MODE=enabled|disabled|skip` โดยค่าเริ่มต้นคือ `enabled`; mode `disabled` ต้องเริ่ม Preview ด้วย `AUTH_SIGNUP_ENABLED=false` และ `skip` ใช้กับ fixture ที่ฐานข้อมูลไม่พร้อมหรือรอบ recovery ที่ต้องรักษา rate-limit state เดิม

การตรวจหน้าจัดการบัญชีอยู่ใน [account-management-fixture.ts](test/e2e/account-management-fixture.ts) ซึ่งใช้ session จาก Auth scenario เดิมเพื่อคงจำนวน Sign Up สำหรับ rate-limit tests ตรวจ Settings → เพิ่มบัญชีธนาคาร/กระเป๋าเงินผ่าน API จริง → reload พร้อม fields ทั้งหมด รวม keyboard activation, labels และ validation/reset focus ตรวจ viewport `390×844`, `768×1024`, `1024×768`, `1440×900` และ horizontal overflow โดยเก็บ screenshots ใน `test-results/` สำหรับดู layout; iPad ในชุดนี้หมายถึง viewport Chromium ทั้งแนวตั้งและแนวนอน ผลรันแต่ละรอบอยู่ใน [Local Development](../../infra/README.md)

[account-validation-fixture.ts](test/e2e/account-validation-fixture.ts) เพิ่มการตรวจ FT-09D ต่อจาก fixture เดิม: แก้ชื่อ/ประเภท/ยอดตั้งต้น/วันที่ผ่าน API จริง, version และ reload, Dashboard balance, สอง browser contexts ที่ถือ version เดียวกันและได้ `409 RESOURCE_CONFLICT`, โหลดข้อมูลล่าสุดก่อนบันทึกใหม่, duplicate/invalid mutations ที่ไม่เปลี่ยน stored state และ ownership ระหว่างผู้ใช้สองคนโดยใช้ผู้ใช้จาก Auth rate-limit fixture เดิม กรณี response สูญหายส่ง request ไป API ให้ commit จริงแล้วตัดเฉพาะ response; กรณี request ยังไม่ถึง API และ status check ล้มเหลวจำลองเฉพาะ network boundary ก่อนตรวจ read/retry กับ API จริง ไม่มีการเพิ่มจำนวน Sign Up หลักฐานและ manual acceptance ที่ยังรออยู่ใน [FT-09 validation](../../docs/product/ft-09-validation.md)

UI-04 เพิ่ม `verifyEstablishedAccountOwnership(firstPage, secondPage)` สำหรับผู้ใช้ที่มีบัญชีแล้วใน browser contexts แยกกัน ตรวจ Dashboard/รายการบัญชีกับ API รวม reload แบบ multiset ของชื่อและยอดเพื่อรองรับชื่อซ้ำข้ามผู้ใช้ ส่ง PATCH ข้ามผู้ใช้ทั้งสองทิศทางต้องได้ safe `404 NOT_FOUND` และ snapshot ของทั้งสองคนต้องไม่เปลี่ยน Helper ถูกเรียกท้าย Auth scenario เดิม และตรวจแยกด้วย session ทดสอบเดิมบน HTTPS Preview ได้โดยไม่ผ่าน Sign Up; scoped checks ไม่แทนผล Full Auth suite ดู [UI Foundation validation](../../docs/product/ui-foundation-validation.md)

Calendar helpers ของ component tests และ E2E ใช้ [calendar-navigation.ts](test/calendar-navigation.ts) ร่วมกัน: หา civil date ที่ตรงกับเดือนของ grid caption แล้วเทียบปี/เดือนแบบ UTC ไม่ใช้ outside day ในช่องแรก ค้นปุ่มภายใน popup/grid ที่เปิดอยู่ และ E2E รอ caption เปลี่ยนก่อนเลื่อนต่อ มี regression ข้ามเดือนทั้งสองทิศทาง ข้ามปี วันอธิกสุรทิน และปุ่มวันที่นอก Calendar โดยไม่เพิ่ม timeout หรือเปลี่ยน DatePicker/API ดูผล focused tests และ scoped Preview ใน validation เดิม

[income-fixture.ts](test/e2e/income-fixture.ts) ใช้ session เดิมท้าย Auth scenario ตรวจ lost response หลัง real commit → client-side navigation ไปหน้ารายการ → กลับมาได้ draft/key เดิม → dismiss คำเตือน refresh → replay transaction ID เดิมโดยมี mutation เดียว พร้อม balance/usage flag/reload ดูผลรันจริงและข้อจำกัดใน [Local Development](../../infra/README.md#ผลตรวจการแก้-income-navigation-retry--29-กันยายน-2026)

## shadcn/ui และโครงสร้าง

โปรเจกต์ใช้ preset `base-nova`, Base UI, Neutral theme และ Lucide icons ไม่ต้องรัน `init` ซ้ำเมื่อ checkout

| ตำแหน่ง | หน้าที่ |
|---|---|
| [components.json](components.json) | Configuration ของ shadcn CLI และ import aliases |
| [components/ui/](components/ui/) | UI primitives จาก official shadcn registry รวม Button, Card, Field, Input, Alert, Spinner, Toggle Group, Avatar และ Skeleton |
| [components/shells/](components/shells/) | Auth/App shells และ responsive navigation model เดียว |
| [components/theme/](components/theme/) และ [providers/](providers/) | Theme control/context, authenticated identity context และ browser-cookie persistence |
| [components/errors/](components/errors/) | Safe recoverable error UI ที่ไม่แสดง raw error |
| [components/system-status/](components/system-status/) | UI interaction ของ vertical slice แรก |
| [features/auth/](features/auth/) | Public server/client entrypoints, current-session/availability readers, Sign Up/Login/Change Password schema/API/Containers/Views, Logout action และ route-state classification |
| [features/onboarding/](features/onboarding/) | Account gate, preparation/API, Onboarding Container/Form View และ money/date validation |
| [features/accounts/](features/accounts/) | หน้าดู/เพิ่ม/แก้บัญชีการเงิน Container/View, browser/server API, money/Local Date/Instant adapters และ version conflict |
| [features/reporting/](features/reporting/) | Dashboard เริ่มต้นและ public server entrypoint โดยอ่าน Accounts ใน route; ไม่มี Reports เต็ม |
| [features/transactions/](features/transactions/) | Income/Expense Containers/Views, API/model/helpers, intent/retry state, navigation และ recent list ขั้นต่ำ |
| [lib/api/](lib/api/) | Health/shared transports, typed errors, safe presenter และ generated Go contracts |
| [lib/theme.ts](lib/theme.ts) | Theme type, cookie parsing และ serialization policy |
| [test/](test/) | Shared Vitest setup และ MSW server |
| [app/globals.css](app/globals.css) | Semantic theme tokens และ animations |
| [eslint.config.mjs](eslint.config.mjs) | ESLint defaults และ dependency-boundary rules สำหรับ app, features, shared layers กับ generated contracts |
| [Dockerfile](Dockerfile) | Multi-stage standalone build และ runtime แบบ non-root |

เมื่อต้องการเพิ่ม component ให้ใช้ registry ทางการจากโฟลเดอร์ Frontend เช่น:

```bash
pnpm dlx shadcn@latest add @shadcn/card
```

ใช้ [AGENTS.md ที่ root](../../AGENTS.md) กับทั้ง repository และรักษา `agentRules: false` ใน [next.config.ts](next.config.ts) เพื่อไม่ให้ Next.js สร้างไฟล์คำแนะนำซ้ำในโฟลเดอร์นี้

## Expense form และ selection hints (FT-11B)

[หน้าเพิ่มรายการ](app/(app)/transactions/new/page.tsx) อ่าน `type=expense` จาก asynchronous searchParams แล้วเลือก [ExpensePageContent](features/transactions/expense/expense-page-content.tsx) Container หรือ Income เดิม; [ExpenseFormView](features/transactions/expense/expense-form-view.tsx) รับ field bindings/errors/status/callbacks ผ่าน props และไม่เรียก API มี links สลับประเภทบน dedicated route, โฟกัสจำนวนเงินเมื่อเข้า form, แป้น decimal และข้อความภาษาไทย

- Expense ใช้บัญชีต้นทางกับหมวดรายจ่าย; exact-money, Bangkok time และ note validation ใช้ adapters เดิม ผลสำเร็จอ่าน balance จาก server และ Warning ไม่บล็อกยอดติดลบ
- [ExpenseIntentProvider](features/transactions/expense/expense-intent-provider.tsx) อยู่คู่กับ IncomeIntentProvider ใต้ authenticated layout แต่แยก contexts; [shared protocol](features/transactions/model/transaction-intent.tsx) เก็บ key/payload/raw draft/reference labels สำหรับ pending/unknown outcome และ replay ชุดเดิมข้าม navigation ทั้งสองเคารพ session reset และ beforeunload policy เดิม ไม่มี automatic mutation retry
- ทั้งสองประเภทอ่าน [form preferences API](../backend/README.md#form-preferences-สำหรับ-incomeexpense-ft-11b) พร้อม views แล้ว [prepareFormOptions](features/transactions/model/form-preferences.ts) ตรวจว่าบัญชีที่จำไว้ยัง active และเรียงเฉพาะหมวดใน active options ไม่เลือกหมวดให้เอง ไม่มีประวัติที่ใช้ได้แสดง placeholder การอ่าน preferences ไม่เขียน browser storage
- หลัง success reset fields โดยคงบัญชีที่เพิ่งใช้แล้วโหลด options ใหม่ การ reload อ่าน hints จากประวัติในฐานข้อมูลอีกครั้ง; intent ที่ยังไม่ยืนยันใช้ frozen references/draft และไม่ถูก defaults ใหม่เขียนทับ

[Expense browser fixture](test/e2e/expense-fixture.ts) เรียกท้าย Auth/Income scenario ด้วย session เดิม เพื่อรักษา rate-limit test attempts ผลจริงและสิ่งที่ยังไม่ได้ตรวจอยู่ใน [FT-11B validation](../../docs/product/ft-11b-validation.md); การตรวจรับ parent อยู่ FT-11C

## Delete/Undo — FT-14

[REF-03 lifecycle model](features/transactions/lifecycle/lifecycle-state.ts) ใช้ phase สำหรับ Delete dialog และ Undo operation แยก live/expired capability ที่เก็บ token เฉพาะ memory Provider ใช้ current entry ใน functional settlement เพื่อไม่คืน token หลัง expiry Views รับ phase ผ่าน props และ derive disabled/labels ผล characterization, checks และ Browser/API evidence อยู่ใน [REF-03 validation](../../docs/product/ref-03-validation.md)

List และหน้าแก้ Income/Expense ส่ง saved representation ไปยัง `TransactionLifecycleProvider` ใต้ authenticated layout เพื่อยืนยันลบ ไม่ใช้ค่าฟอร์มที่ยังไม่บันทึก Dialog และ Undo notification เป็น Presentational Components รับ props ส่วน Provider เรียก feature API และเป็นเจ้าของ mutation/recovery/refresh

[shadcn Base UI Toast](components/ui/toast.tsx) แสดง Undo แยกต่อรายการและคงอยู่ระหว่าง client navigation ใช้ CSS ที่ build กับแอปภายใต้ CSP เดิม Undo ไม่มีปุ่มปิด/swipe dismissal และ Escape ไม่ปิด notification; Provider เดิมเป็นเจ้าของเวลาและ recovery เก็บ raw token เฉพาะ memory ไม่ persist และล้างเมื่อสำเร็จ/หมดเวลา/session reset/unmount ดังนั้น refresh จะทำให้ Undo หาย คำนวณเวลาคงเหลือจาก `undoExpiresAt - serverTime` จำกัดช่วง 0–10,000 ms แล้วใช้ deadline บน `performance.now()` ร่วมกันทั้ง notification, timer, Undo handler และ recovery จึงไม่ขึ้นกับนาฬิกาเครื่องผู้ใช้และไม่ยืดเมื่อ hover/focus ไม่มี fallback ไป `Date.now()`; API ยังตัดสิน expiry จริง รวมกรณี response เดินทางมาช้า ปุ่มมีขนาดอย่างน้อย 44px และ mobile notification อยู่เหนือ Bottom Dock

เมื่อ response หาย ให้ผู้ใช้สั่งอ่านล่าสุดก่อนส่ง mutation ใหม่ หาก Delete commit แล้วแต่ raw token ไม่ถึง browser จะกู้ token จาก read ไม่ได้; UI แจ้งข้อจำกัดนี้ ส่วน Undo response หายใช้ detail/version ตรวจว่ารายการกลับมาแล้วหรือยัง การโหลด view ล้มเหลวหลัง mutation สำเร็จ retry เฉพาะ reads/invalidation ไม่ส่ง mutation ซ้ำ

Undo และ recovery ทุกรายการที่ยังอยู่ใน Provider แสดงในพื้นที่เลื่อนแยกจาก generic notifications จึงยังเข้าถึงได้เมื่อมีมากกว่า 5 รายการ โดย generic notifications คง native limit 5 และ close/timeout เดิม ทั้งสองพื้นที่จำกัดความสูงตาม viewport และอยู่เหนือ Bottom Dock บนมือถือ F6 เข้าพื้นที่ generic เมื่อมีรายการ และเข้าพื้นที่ Undo เมื่อ generic store ว่าง; Shift+Tab จากพื้นที่นั้นกลับ control เดิม การเพิ่ม notification ไม่ดึง focus จากหน้า

Success invalidate list/new/accounts/Dashboard และ dynamic edit pages ส่วนจำนวนเงิน/balance มาจาก server reads; ล้าง session จะ abort และไม่รับ late response จาก session เดิม ผล browser matrix และ manual owner acceptance อยู่ใน [FT-14 validation](../../docs/product/ft-14-validation.md)

FT-12 full-stack fixtures อ่าน PostgreSQL time พร้อม ledger snapshot ใน query เดียว และอนุญาตเฉพาะ Transaction ที่เดิม soft-delete/หมดอายุแล้วหายจาก physical cleanup ทุก row ที่ยังอยู่, accounts, categories และ idempotency records ต้องตรงเดิม การคืนข้อมูลหลัง fixtures ใช้ comparison เดียวกัน โดย cleanup รวม ID จาก manifest ที่ตรวจ owner/account/note marker แล้วกับ rows ที่ยังค้นพบ เพื่อเก็บกวาด idempotency records แม้ worker purge Transaction ไปแล้ว Snapshot interface เดิมของ tests อื่นยังคงอยู่ และไม่หยุด worker ระหว่างตรวจ

## Transfer และการเปลี่ยนประเภท (FT-16)

[TransferPageContent](features/transactions/transfer/transfer-page-content.tsx) เป็น Container ของฟอร์มโอนเงิน โดยใช้ RHF/[schema](features/transactions/transfer/transfer-schema.ts), browser API, [useTransactionViews](features/transactions/model/use-transaction-views.ts) และ form orchestration เดิม ส่วน [TransferFormView](features/transactions/transfer/transfer-form-view.tsx) รับ bindings/errors/status/callbacks ผ่าน props. Server Page อ่าน active accounts, recent และ preferences แบบขนานโดยไม่อ่านหมวด. บัญชีล่าสุดเป็น hint ของต้นทางเท่านั้น ต้องเลือกปลายทางเอง บัญชีต้องต่างกันและมีวันเริ่มติดตามที่รองรับเวลาที่กรอกทั้งสองฝั่ง. บัญชี active น้อยกว่าสองบัญชีมีทางไป `/settings/accounts`; ยอดติดลบแสดงคำเตือนและยังบันทึกได้.

[TransferIntentProvider](features/transactions/transfer/transfer-intent-provider.tsx) เป็น instance แยกของ intent protocol อยู่ใต้ authenticated layout ร่วมกับ Income/Expense และรักษา synchronous submit guard, payload/key/raw draft/options ข้าม route, explicit retry และ session generation เดิม. Generated `TransferResponse` validator อยู่ที่ [public response boundary](features/transactions/api/contract.ts). [Detail boundary](lib/api/transaction.ts) ตรวจเพิ่มว่าบัญชี Transfer สองฝั่งต่างกัน โดยไม่เปลี่ยนนโยบาย timestamp หรือ Summary compatibility.

[Edit schema](features/transactions/edit/edit-schema.ts) derive input/output เป็น discriminated union ของ Income `{ destinationAccountId, categoryId }`, Expense `{ sourceAccountId, categoryId }` และ Transfer `{ sourceAccountId, destinationAccountId }`. การสลับประเภทเปลี่ยนฟอร์มโดยไม่ส่ง mutation; PATCH ละ fields ที่ไม่ใช้. Editor คง archived original ทั้งสองบัญชีไว้ได้รวมถึงสลับบทบาท แต่ไม่เพิ่ม archived account ใหม่. เมื่อ wall-clock field ไม่เปลี่ยน จะส่ง original instant ที่มี subsecond precision เดิม. Latest conflict แสดงทั้งสองบัญชีและอาจเปลี่ยนประเภทได้; unknown committed PATCH ต้องอ่าน latest และเทียบทั้งสอง roles/category ก่อนยอมรับผล โดยไม่ replay PATCH อัตโนมัติ.

[Transfer HTTPS spec](test/e2e/transfer.spec.ts) เป็น opt-in ด้วย `FT16_E2E=1` บน official Preview เท่านั้น. ใช้ `FT16_OWNER_IDENTIFIER`/`FT16_OWNER_PASSWORD` กับ `FT16_FOREIGN_IDENTIFIER`/`FT16_FOREIGN_PASSWORD` เป็น dedicated fixtures ได้ โดยค่าเริ่มต้นเป็น login; ใช้ `FT16_OWNER_REGISTER=1`/`FT16_FOREIGN_REGISTER=1` เพื่อสมัคร supplied identities ใน run แรกแล้วใช้ login-only ใน run ถัดไป หรือสมัครสูงสุดสองผู้ใช้ด้วยข้อมูลสุ่มต่อ run. ไม่ตั้ง credential ใน source, ไม่เปลี่ยน quota และ seed บัญชีผ่าน public API/Onboarding. Spec ปิด automatic screenshots/video/trace ก่อนกรอก credentials และเก็บเฉพาะ explicit safe screenshots กับ structured receipts. หลักฐานรันอยู่ ignored output directory; ผลที่ยังไม่ได้รันและ owner acceptance อยู่ใน [FT-16 validation](../../docs/product/ft-16-validation.md).

## FT-17B shared read admission

Accounts, Dashboard เริ่มต้น และฟอร์ม Income/Expense/Transfer ใช้ admitted browser snapshot ร่วมกับ Transaction lifecycle revision ยอดปัจจุบันไม่แสดงระหว่าง loading/read failure หลัง confirmed mutation ข้อมูล RSC เดิมและ late reads ใช้คืนยอดไม่ได้ Dialog บัญชียังคงถือ draft/conflict เดิม และผล Account mutation แสดงได้เฉพาะ revision ที่เริ่มคำขอและก่อน read ใหม่

## Reconciliation และเหตุผล Adjustment (FT-17B)

เข้า `/reconciliation?accountId=<active-owner-account-id>` จากการ์ดบัญชีหรือข้อความช่วยเหลือของบัญชีที่เคยใช้แล้ว Server Page อ่านบัญชีและเวลา ส่วน Container ถือ RHF/schema และ View รับ props ลิงก์ที่ไม่มีบัญชีหรือมีค่าซ้ำ/ผิด/ไม่ใช่บัญชีที่ใช้งานให้เลือกบัญชีเอง ไม่เลือกอีกบัญชีโดยเงียบ

หน้าฟอร์มและลิงก์จากบัญชีใช้ข้อความ “ปรับยอดบัญชีให้ตรงกับเงินจริง” ให้กรอกยอดที่มีอยู่จริง ณ วันและเวลาที่เลือก ระบบเพิ่มหรือลดส่วนต่างให้ยอดตรงกัน ถ้ายอดตรงกันอยู่แล้วจะไม่สร้างรายการใหม่ ฟอร์มมีตัวอย่างยอดในระบบ 1,000 บาท เทียบกับเงินจริง 950 บาท จึงสร้างรายการปรับยอด −50 บาท ชื่อ Reconciliation/Adjustment ใน API และ domain คงเดิม

`ReconciliationProvider` อยู่ใต้ `TransactionLifecycleProvider` ใน authenticated layout เก็บ normalized command, raw draft, option labels, key และ created/no-op receipt ข้าม client navigation จนเริ่มรายการใหม่อย่างชัดเจน Pending/unknown ใช้ explicit retry ด้วย key/body เดิม และเตือนก่อนออกจาก document ไม่มี persistent financial browser storage เมื่อ reset session หรือ document สิ้นสุดจะล้าง state และไม่รับ late completion

ผลแสดงยอด ณ T จาก immutable receipt แยกยอดปัจจุบันที่ผ่าน shared read admission No-op ไม่มี transaction ID และการเปลี่ยน Ledger ภายหลังไม่เปลี่ยน receipt ยอดติดลบแสดงคำเตือนแต่ไม่บล็อก ข้อความอธิบายการไม่ตรึงยอดและ Undo อยู่บนฟอร์ม บันทึกสำเร็จแต่ refresh ล้มเหลว retry เฉพาะ invalidation/reads

ฟอร์มใหม่ทั้งสองใช้ controlled RHF bindings และ shared hydration readiness แสดง “กำลังเตรียมฟอร์ม…” พร้อม disabled controls ใน SSR จน Client Container พร้อม จึงไม่เปิดให้กรอกแล้วถูกค่าเริ่มต้นเขียนทับหลังโหลด JavaScript ช้า

Client detail dispatcher ใน `/transactions/[id]/edit` เลือก reason-only Adjustment editor ทั้ง initial success และ recovery จาก initial failure Editor ส่ง `{reason, version}` เท่านั้น Unknown PATCH ต้องอ่าน latest ก่อน retry เมื่อ version เปลี่ยนเก็บ draft/candidate/latest แยกกันและให้เลือก version ใหม่อย่างชัดเจน เหตุผลล่าสุดที่ตรงกับ candidate และ draft รับรองได้เพียงข้อความ “ข้อมูลล่าสุดมีเหตุผลนี้แล้ว” ผู้ใช้ต้องยืนยันเอง ไม่ยืนยันว่าคำขอเดิมเป็นผู้เขียน Delete ใช้ representation ที่บันทึกไว้

ดู [Frontend Architecture](../../docs/architecture/frontend-architecture.md) และ [Reconciliation workflow](../../docs/product/workflows/11-reconciliation/README.md) สำหรับขอบเขตและ semantics ผล component tests ไม่แทน actual HTTPS/browser proof หรือ owner acceptance

FT-17C เพิ่ม [C-only browser spec](test/e2e/reconciliation-full-stack.spec.ts), [owned fixture](test/e2e/reconciliation-full-stack-fixture.ts) และ [independent exact oracle](test/e2e/reconciliation-full-stack-oracle.ts). เปิดด้วย `FT17C_E2E=1` และ `FT17C_TARGET_FILE` ที่ bind clean runtime root/revision/config/images/database แล้ว โดยปิด automatic captures ก่อน auth. Fixture มี private journal ก่อน writes, exact owner/resource/claim guards, uncertain-write recovery และ cleanup สองรอบ. ผล 54-case compiler, คำสั่ง และข้อจำกัด Chromium viewport/owner acceptance อยู่ใน [FT-17 Full-stack validation](../../docs/product/ft-17-validation.md)
