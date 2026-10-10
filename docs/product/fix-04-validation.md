# FIX-04 แสดงเครื่องหมาย Adjustment ตรงกัน

งาน [FIX-04 / PAR-206](https://linear.app/parinyadagon/issue/PAR-206) แก้การแสดง Adjustment ลดเงินในรายการล่าสุดและใช้ presentation helper ร่วมกับรายการเต็ม ขอบเขตอ้างอิง [PRD](prd-thai.md), [Frontend Architecture](../architecture/frontend-architecture.md), [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md)

ส่งมอบใน [PR #41](https://github.com/parinyadagon/finance-tracker/pull/41) เข้า `main` สถานะ OPEN และไม่เป็น draft; implementation/tests/docs commit `583a69d` หยุดก่อน merge และยังไม่ปิด Task หรือ parent ระหว่างรอ owner acceptance

อ่าน description และ comments ของ PAR-206, parent PAR-201, related PAR-222 และ downstream PAR-130 แล้ว ทั้งสี่ issue ไม่มี comments ในรอบอ่านนี้ PAR-222 แยกงาน schema migration และไม่เพิ่ม dependency ให้ FIX-04

## สาเหตุและ implementation

Backend เก็บ `amount_minor` เป็น magnitude บวกและ Adjustment มีบัญชีด้านเดียวตาม PRD §11.3 ส่วนรายการล่าสุดเดิมใช้ `amountMinor > 0` ตัดสิน `+` จึงแสดงการลดเป็นบวก Test fixture เดิมใช้ `-100` ซึ่ง backend ไม่ส่ง และ browser oracle ทำซ้ำสมมติฐานนี้

เพิ่ม `formatTransactionAmount` ใน [presentation.ts](../../apps/frontend/features/transactions/recent/presentation.ts) ให้ [RecentTransactions](../../apps/frontend/features/transactions/recent/recent-transactions.tsx) และ [TransactionListView](../../apps/frontend/features/transactions/list/transaction-list-view.tsx) แสดงข้อความจาก helper เดียว Input derive จาก Go-generated DTO โดยใช้เฉพาะ type, magnitude และ account IDs ส่วน formatter ของ signed account balance คงพฤติกรรมเดิม

ไม่เปลี่ยน API, generated DTOs, schema, mutation, retry, state owner หรือ Container/Presentational boundaries ไม่เพิ่ม Adjustment/Reconciliation create UI หรือ API การแก้ presentation ให้ตรง PRD ไม่เปลี่ยนขั้นตอนหรือ transaction boundaries ของ [Transaction list workflow](workflows/13-transaction-list/README.md) จึงไม่แก้ Mermaid หรือ styled HTML

## Reproduction และหลักฐานจริง

ใช้ component จริงผ่าน `renderToStaticMarkup` กับ source-only Adjustment ที่มี positive magnitude `1000` ผลก่อนแก้คาด `−฿10.00` แต่ได้รับ `<p class="tabular-nums">+฿10.00</p>` และ focused regression ล้มเหลว 1 test บันทึก failing test เป็น local commit `8d1903e` ก่อน implementation แล้วรวม tests, implementation และ docs ใน atomic delivery commit เดียวตาม AGENTS.md

Browser ใช้ Vite SSR โหลด production components ทั้งสอง แล้วแสดง HTML กับ CSS จาก Next.js ที่ `http://127.0.0.1:3104` ผ่าน Playwright Chromium ก่อนแก้ recent แสดง `["+฿10.00", "+฿10.00", "+฿10.00", "−฿10.00", "฿10.00", "+฿0.01", "+฿999,999,999,999.99"]` โดยรายการแรกและรายการที่หกเป็นการลดที่ผิด

ข้อมูล Browser เป็น controlled positive-magnitude fixtures ตาม backend shape ไม่ใช่หลักฐานการสร้าง Adjustment ผ่าน API หรือ reconcile บน Preview ไม่มี production route เพิ่มและไม่แก้ฐานข้อมูล Browser plugin ไม่พร้อมใน session นี้จึงใช้ Playwright ของ repository

หลังแก้ recent และ full list แสดง `["−฿10.00", "+฿10.00", "+฿10.00", "−฿10.00", "฿10.00", "−฿0.01", "+฿999,999,999,999.99"]` ตรงกัน ผ่าน 8 ชุดของ View × viewport 390px/1440px × light/dark ไม่มี console errors, framework overlay หรือ horizontal overflow ตรวจภาพ screenshot ของทั้ง Desktop/Mobile ด้วย รอบสุดท้ายใช้ CSS จาก production standalone build และเรียก `expectRecentHistory` ที่แก้แล้วกับ Browser จริงด้วย

ผลรอบนี้อยู่ใน `.audit/fix-04-ssr-before.log`, `.audit/fix-04-browser-before.log`, `.audit/fix-04-browser-after.log` และ screenshots `.audit/fix-04-{light,dark}-{390,1440}.png` ใน worktree ที่ส่งมอบ ไฟล์ evidence ชั่วคราวไม่รวมใน commit ส่วน regression ที่รันซ้ำได้อยู่ใน [adjustment-repro.test.tsx](../../apps/frontend/features/transactions/recent/adjustment-repro.test.tsx) และ [Recent browser fixture](../../apps/frontend/test/e2e/recent-transactions-presentation-fixture.ts)

## Test cases ของ Linear

| ข้อ | ผลรอบนี้ | หลักฐาน |
|---|---|---|
| Adjustment ลดมี source และ positive amount แสดงลบทั้งสองรายการ | ผ่าน | real SSR/component matrix และ Browser ได้ `−฿10.00` |
| Adjustment เพิ่มมี destination แสดงบวกทั้งสองรายการ | ผ่าน | real SSR/component matrix และ Browser ได้ `+฿10.00` |
| Income/Expense/Transfer รักษารูปแบบ ไม่มี sign ซ้ำ | ผ่าน | literal exact expectations ในสอง View และ Browser ได้ `+฿10.00`, `−฿10.00`, `฿10.00` |
| archived labels และ nullable references คงถูกต้อง | ผ่าน | focused component tests ตรวจ labels/category null/reasons และไม่แสดง null/undefined; Browser แสดง archived labels |
| backend-compatible fixture จับ signed amount assumption | ผ่าน | SSR และ Browser ล้มเหลวตรงเครื่องหมายก่อนแก้ แล้วผ่านด้วย positive magnitude เดิมหลังแก้ |
| จำนวนเงินขอบเขตและ THB เดิม | ผ่าน | matrix ทั้ง 5 shapes × `1`, `1000`, `99999999999999` ในสอง View และ signed balance `−฿0.01` คงเดิม |

## เกณฑ์ตรวจรับของ Linear

| ข้อ | ผลรอบนี้ | หลักฐานหรือข้อจำกัด |
|---|---|---|
| ส่งผลใน scope พร้อม behavior/regression tests | ผ่าน | focused 4 files / 61 tests; Browser 8 ชุดและ independent SSR/presentation 44 tests |
| PR มี implementation/tests/generated output ที่ได้รับผล/docs ใน logical change เดียว | ผ่าน | PR #41 มีครบใน commit `583a69d`; ไม่มี contract change หรือ generated output ที่ได้รับผล |
| checks ตาม README พร้อมผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รันและหลักฐาน | ผ่าน | `bash infra/app.sh check` exit 0; รายละเอียดสิ่งที่ข้าม/ยังไม่ได้รันอยู่ด้านล่าง |
| owner review ยืนยันผลและ limitations ก่อนปิด Task; parent รอ acceptance ผลรวม | ยังไม่ได้ตรวจรับ | Agent review และ tests ไม่แทนเจ้าของ; ไม่ปิด Task หรือ parent |

## วิธีส่งมอบและขอบเขตของ Linear

| ข้อ | ผลรอบนี้ | หลักฐานหรือข้อจำกัด |
|---|---|---|
| หนึ่ง PR สำหรับ Task นี้ เข้า main และอ้าง FIX-04 | ผ่าน | PR #41 OPEN, draft false, base main, head codex/par-206-adjustment-sign; ไม่ merge |
| อ่าน source/README และใช้ checks ที่ repository รองรับ | ผ่าน | อ่าน Frontend/Backend/infra README และ installed Next.js docs ก่อนแก้; `bash infra/app.sh check` exit 0 |
| รักษา Container/Presentational, feature API boundaries, user-scoped lifetime | ผ่าน | เปลี่ยน pure presentation และ View callers เท่านั้น; independent diff review ยืนยันไม่มี state/transport changes |
| ปรับ workflow README/Mermaid/styled HTML เมื่อเปลี่ยน workflow | ไม่ได้รับผล | คง flow เดิมและแก้การแสดงผลให้ตรง PRD |
| generated contracts แก้ผ่าน source/generator เมื่อได้รับผล | ไม่ได้รับผล; drift check ผ่าน | ไม่มี DTO/schema/API changes; generator รันใน full check และ generated files ไม่มี diff |
| ไม่เพิ่ม Adjustment/Reconciliation create UI หรือ API | ผ่าน | diff มีเฉพาะ presentation, tests, fixtures และ docs |

## Checks และข้อจำกัด

| การตรวจ | ผลรอบนี้ |
|---|---|
| Focused component/SSR/presentation tests | ผ่าน 4 files / 61 tests; `.audit/fix-04-focused.log` |
| `bash infra/app.sh check` | ผ่าน exit 0 บน baseline `7775d7f` พร้อม FIX-04 ก่อน rebase; Go formatting/architecture/deprecation/vet/tests/builds, tygo contract drift, Frontend zero-warning lint/typecheck, 175 static + 546 UI/API = 721 tests, Next.js production/standalone build; `.audit/fix-04-check.log` |
| หลัง rebase บน main `417a687` ที่รับ FIX-05 | focused 4 files / 61 tests และ `go test ./...` ผ่าน exit 0; `.audit/fix-04-post-rebase-focused.log`, `.audit/fix-04-post-rebase-go.log` ตรวจ conflict สารบัญและเก็บลิงก์ FIX-04/FIX-05 ทั้งคู่; task code ไม่เปลี่ยนและไม่ได้รัน full check ซ้ำ |
| Browser ทั้งสอง View, 390px/1440px, light/dark | ผ่าน 8 ชุด; `.audit/fix-04-browser-after.log` และ screenshots |
| PostgreSQL integration | ข้ามตาม fixture เพราะไม่ได้กำหนด test database environment; scoped `TestAccountBalancesUseAllLedgerSignsAndBangkokTrackingBoundary` ยืนยัน SKIP; `.audit/fix-04-postgres-skip.log` |
| HTTPS Preview/full Auth journey/Adjustment API mutation | ยังไม่ได้รันในงานนี้; Browser evidence ใช้ controlled props ของ production components และไม่แก้ backend หรือ mutation |
| Independent review | code review ผ่าน และ reviewer รัน SSR/presentation ผ่าน 2 files / 44 tests; reviewer แยกจากผู้ทำงานใช้ `gpt-6.1-sol high` โมเดลเดียวกันตาม AGENTS.md |
| Comment review และ diff/link checks | ผ่าน; ไม่มี comment หรือ suppression ใหม่, `git diff --check` และ relative Markdown targets ผ่าน |
| Owner review และ parent acceptance | ยังไม่ได้ตรวจรับ |
| GitHub Actions ของ PR นี้ | เริ่มรันแล้ว ณ snapshot หลังเปิด PR; Go/Frontend Ubuntu และ Windows IN_PROGRESS, PostgreSQL/Playwright/Docker HTTPS QUEUED ยังไม่มีผลสำเร็จ; ดูผลล่าสุดใน PR #41 |

GitHub connector สร้าง PR คืน `404 Not Found` จึงตรวจว่าไม่มี PR ซ้ำและใช้ `gh` ที่ยืนยันสิทธิ์ ADMIN ของ repository นี้สร้างแทน จากนั้นอ่านสถานะและ diff กลับและแนบ PR ในแชตแล้ว
