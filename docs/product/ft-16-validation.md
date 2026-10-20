# FT-16 Transfer และการเปลี่ยนประเภทธุรกรรม

ผลของ [PAR-131](https://linear.app/parinyadagon/issue/PAR-131) วันที่ 20 ตุลาคม 2026. งานอยู่ขั้นส่งตรวจและหยุดก่อน merge. ผลทางเทคนิคในเอกสารนี้ไม่แทน owner acceptance. ดู [PRD](prd-thai.md), [Transfer workflow](workflows/08-transfer/README.md), [Edit workflow](workflows/09-edit-transaction/README.md), [Backend README](../../apps/backend/README.md), [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md).

## พฤติกรรมที่ส่งมอบ

สร้าง Transfer ผ่าน `POST /api/transactions/transfer` และ UI สองบัญชี ไม่มี category. หนึ่ง Transfer มี ID เดียว ทั้ง account effects, usage markers และ replay metadata อยู่ database transaction เดียว. Edit ย้ายผลเก่าและใหม่ด้วย sorted account union คง ID เพิ่ม version ครั้งละหนึ่ง และรองรับ Income/Expense/Transfer ทั้งหกทิศทาง. Generic Delete/Undo คืนทั้งรายการ.

Frontend ใช้ Container/View และ intent ใต้ authenticated layout ตาม lifetime เดิม. Retry ใช้ key/body/draft/options ที่ freeze ไว้ข้ามหน้า. Session reset ล้าง intent และ generation guard ปฏิเสธผลเก่า. บัญชีล่าสุดเป็น hint เฉพาะต้นทาง ต้องเลือกปลายทางเอง. Editor เก็บสอง roles และ original subsecond instant เมื่อ wall-clock input ไม่เปลี่ยน. Unknown PATCH อ่าน latest ก่อนตัดสินใจโดยไม่ replay mutation อัตโนมัติ.

ใช้ database schema เดิม ไม่เพิ่ม balance state หรือ posting engine. Go DTO/catalog เป็นเจ้าของ generated contracts. Transfer Detail ตรวจสอง UUID ต่างกันและ category null โดยไม่เปลี่ยน nullable Summary หรือนโยบาย timestamp ของ variants เดิม.

## หลักฐานส่งตรวจ

ชุดหลักฐานสำหรับส่งตรวจ [PAR-131](https://linear.app/parinyadagon/issue/PAR-131) ใช้ชื่อ `par-131-validation-20261020.zip`. `manifest.json` ระบุชื่อไฟล์ ขนาดและ SHA-256 ของทุก entry. โฟลเดอร์ `checks/` เก็บ command results, `live/` เก็บ Playwright reports/receipts/ภาพที่เลือก และ `reports/` เก็บ matrix/oracle/reviews. เก็บ first full-check/live failures คู่กับ corrected runs. CSP renderer-config บางรอบไม่มี raw log เหลือจากการเขียนทับระหว่างพัฒนา จึงระบุเป็นรายงานจาก owner เท่านั้น ไม่ใช้แทนผลรันหรือ original bytes; regression red/green รอบที่ถูกต้องและ final proofs มี log แยก. ไม่เก็บ runtime artifacts ใน Git.

ดู comment ส่งตรวจของ issue สำหรับสถานะจัดส่ง ผล upload/download verification และ SHA-256 ของ archive. อ่าน reports/evidence-readme.md เพื่อจับคู่ผลกับไฟล์; reports/live-verification.json เทียบ actual receipts กับ oracle อิสระ.

## เกณฑ์ตรวจรับ

| ข้อ | ผล | หลักฐานและสิ่งที่ตรวจ |
|---|---|---|
| บัญชีต้นทาง/ปลายทางเปลี่ยนพร้อมกันและยอดรวมคงเดิม | PASS | Real PostgreSQL exact-money/fault tests และ `ft16-receipts.json`; T1 A→B100 ได้ A900/B2100 รวม3000, T2สวนทาง40 ได้ A940/B2060 รวม3000 |
| การแปลงชนิดคง transaction ID | PASS | PostgreSQL HTTP และ editor จริงครบหกทิศทาง; ID เดิม, version3–8, role/category และ original instant ถูกต้อง |
| Retry, rollback และโอนสวนทาง | PASS | `postgres-transfer-release.log`, `backend-realpg.log` และ wire receipts; claim/insert/ทั้งสอง markers/finalize/deferred commit faults rollback พร้อม same-key takeover; concurrent ordered locks; UI committed201/abort/remount retry และ committed PATCH/latest read |
| Delete/Undo คืนทั้ง logical transaction | PASS | API-created PostgreSQL lifecycle และ UI Delete/Undo ภายใน10วินาที; คืนสอง balances, ID เดิม/version10, สอง logical rows หลัง reload |

## วิธีส่งมอบ

| ข้อ | ผล | หลักฐานและขอบเขต |
|---|---|---|
| Schema/API/UI และ Go DTO contract | PASS | Backend/domain/application/HTTP/PostgreSQL, Transfer form/editor/provider และ generated drift65 artifacts; full-check-second.log |
| Success/validation/ownership/failure/concurrency | PASS | Focused/aggregate tests และ HTTPS oracle; matrix ด้านล่าง |
| Implementation docs/generated output | PASS | Backend/Frontend READMEs, development plan, docs index, เอกสารนี้และ generated source; ตรวจ links/content/diff |
| บันทึก checks/skips และเจ้าของตรวจรับก่อน Done | รอเจ้าของตรวจรับ | ผลทางเทคนิคและหลักฐานแนบตามตาราง; ไม่ติ๊ก mixed owner-acceptance checkbox และไม่เปลี่ยนเป็น Done ก่อนเจ้าของยืนยัน |

## Test cases และขอบเขตหลักฐาน

| กลุ่ม | ผลทางเทคนิค | หลักฐาน |
|---|---|---|
| Create สองบัญชี ไม่มี category/extra Income/fee | PASS | Real API/UI create, unfiltered baseline count และหนึ่ง logical ID |
| Validation/ownership/archive/tracking/time/amount/note/range | PASS | Domain/application/HTTP/real PostgreSQL tests; both-side range/future guards และ fresh references หลัง lock wait |
| Same-key replay/concurrency/changed body409 หลัง edit/delete | PASS | PostgreSQL replay/races และ create wire equality พร้อม unchanged balances |
| Fault rollback และ retry takeover | PASS | Claim/insert/first marker/second marker/finalize/deferred commit faults; ไม่มี row/claim/markers/metadata ค้าง |
| Opposing/shared-account mutations | PASS | Real PostgreSQL barrier tests กับ Income/Expense create, edit, delete และ Undo; exact independent money, no deadlock |
| หก conversions และ role/category cleanup | PASS | Domain/HTTP/PG และ six UI editor conversions |
| Stale version/reference plan/latest type/draft/unknown PATCH | PASS | Focused recovery tests, real-PG lock-wait conflicts และ actual committed PATCH150/abort/latest read ไม่ส่ง PATCH ซ้ำ |
| Delete/Undo/expiry/ownership/version/read reconciliation | PASS | Generic lifecycle regression, API-created Transfer tests และ UI delete/Undo/reload |
| UI/source hint/validation/negative warning/keyboard/responsive/intent | PASS | Focused schema/provider/view tests และ safe PNGs ที่1440/320/390px; live frozen retry และ logout probe |
| Generated/regression Income/Expense/list/Accounts/Auth | PASS | Final static175/175 และ runtime3329/3329 ใน100files; generated drift65; production build |
| Actual Preview/API/PostgreSQL พร้อมผลจริงและ owner acceptance | รอเจ้าของตรวจรับ | Technical evidence ตามผลที่รันจริง; owner acceptance ยังคง pending |

## คำสั่งและผลตรวจจริง

คำสั่ง infra รันจาก repository root ด้วย Windows Git Bash. Full local aggregate ใช้ `CI=false`, `FINANCE_CI_PAUSE_RUNTIME_TESTS=false`, `FINANCE_CI_RESOURCE_MODE=desktop`, `GOMAXPROCS=2`, `GOFLAGS=-p=2` และ Node heap2048. Frontend commands รันจาก `apps/frontend` ด้วย pinned pnpm10.30.3. Heavy suites/build/Preview รันตามลำดับ.

| การตรวจ | ผล | หลักฐานและข้อจำกัด |
|---|---|---|
| Backend focused real PostgreSQL/HTTP/domain/application/contracts | PASS | Broad sweep8packages/242top-level PASS,0SKIP,0FAIL และ final Transfer matrix; logs แยกใน checks/par131-backend |
| Generated protocol focused | PASS | 1629 assertions ใน4files; drift65 artifacts |
| Frontend focused/static/lint/typecheck | PASS หลังแก้ fixtures | เก็บ missing-module red0tests, CSRF/timeout/old edit-link expectation failures และ corrected focused runs; ไม่อ้าง missing-module red เป็น behavioral test |
| `bash infra/app.sh check --database` รอบแรก | FAIL | runtime3319PASS/2FAIL จาก global enum fixture ที่ให้ Income references แก่ Transfer; build ไม่ได้รันในรอบนี้ |
| Enum fixture reconciliation | PASS | แก้ valid Transfer fixture และเพิ่ม nullable Summary positive cases; focused47/47, adjacent1578/1578; production guard/assertions เดิมคงอยู่ |
| `bash infra/app.sh check --database` รอบใหม่ที่79c5ae5 | PASS exit0 | Go format/architecture/deprecation/vet/unit/realPG/build, drift65, lint/typecheck, static175/175, runtime3321/3321 ใน98files และ Next production build |
| `bash infra/app.sh check --database` final ที่d6d70b1 | PASS exit0 | full-check-release.log; Go และ real PostgreSQL, drift65, lint/typecheck, static175/175, runtime3329/3329 ใน100files และ production build ผ่านครบ |
| `bash infra/app.sh preview` | PASS exit0 | Docker API/Web build, provisioning/migrations และ healthy services โดยเก็บ volumes เดิม |
| `bash infra/app.sh smoke --mode preview` | PASS exit0 | Verified chain/hostname, Web/assets, API liveness/readiness200/routing/error envelope |
| `FT16_E2E=1 corepack pnpm exec playwright test test/e2e/transfer.spec.ts --workers=1 --reporter=list,json` | PASS 1test | live-release, actual receipts/oracle14จุด,6conversions,5CSPmodes,3navigationwidths. Official HTTPS Preview, Chromium, retry0/timezone AsiaBangkok; no automatic screenshots/video/trace while credentials |
| Live รอบแรก | FAIL | Timeout240s; snapshot แสดง editor amount100.00150 validation จึงไม่ส่ง PATCH; เก็บ report/snapshot/PNG. Reproduction จับ DOM ว่างก่อน fill แล้ว RHF register-ref setter ใส่100.00ระหว่าง beforeinput/input ทำให้ต่อท้ายเป็น100.00150. Fixture รอค่า client-initialized เดิมก่อน keyboard replacement และ assert exact value; เพิ่ม bounded commit gates. Login-only helper รอ Dashboard หรือ onboarding form ที่แสดงจริงแทน transient URL. Product code ไม่เปลี่ยน. |
| Aggregate ที่9f8910cก่อนแก้reviewfinding | ABORTED โดยroot | Go/PG/drift65/lint/typecheck/static175ผ่าน; runtimeเริ่มแล้วแต่ยุติเพื่อพิสูจน์P2nonce lifetimeก่อนแก้ ไม่เรียกPASSหรือproducttestFAIL; เก็บabort-noteและexit1 |
| Independent source review | PASS ไม่มี actionable finding | Reviewer แยกจากผู้เขียน ใช้โมเดลเดียวกันgpt-6.1-solตาม owner override; reviewed Backend0edb80a/UIefa4f6d และ complete delta ถึง79c5ae5 |
| Document nonce lifetime regression | PASS | Meaningful unit red และ actual RouteUnavailable Retry RSC red; d6d70b1ตรึงinitialNonceในclientstate. Unit/SSR3, static175, lint/typecheck และ rebuilt Preview/smokeผ่าน. HTTPS green1testตรวจfirststylesheetหลังrefreshและhardreload; style violation0, CSPconsole0, pageErrors0, DBrestored |
| Final fixture/evidence review | PASS สำหรับหลักฐาน local | Reviewerแยกจากผู้ทำงานใช้gpt-6.1-sol highโมเดลเดียวกัน ตรวจactualfullaggregate/combinedFT16/oracle14จุด/CSP/navigationและภาพครบ15uniqueviewsจาก30PNGfiles ไม่พบtechnicalfindingหรือprivacyconcern. Source/runtimeP2ที่d6d70b1ปิดแล้ว; สถานะarchive/upload/downloadดูcommentส่งตรวจในissue |
| Git/Markdown links/content/staged artifact audit | PASS | ตรวจ Markdown, relative-link targets และ diff แล้ว; Source/tests/generated/docs เท่านั้น ไม่มี runtime artifacts staged |
| Remote CI runtime, Linux race/production-shell behavior, real Safari/mobile hardware, production deployment | NOT RUN | Local Windows/Chromium proof ไม่แทนขอบเขตเหล่านี้; CI policy paused runtime เดิมไม่เปลี่ยน |
| Owner acceptance/merge | PENDING / NOT RUN | ส่ง In Review พร้อม PR เข้า main; หยุดก่อน merge |

## Shared CSP correction ที่พบจาก live

[PAR-231](https://linear.app/parinyadagon/issue/PAR-231) บันทึก Base UI scrollbar stylesheet ที่ถูก CSP บล็อก โดย blocked hash ตรง installed source. ส่ง nonce จาก trusted proxy เดิมเป็น initialNonceให้ DocumentCSPProviderซึ่งเก็บค่าแรกตลอดdocumentแล้วส่งให้public Base UI CSPProvider. ไม่คัดลอกCSSภายในหรือผ่อนproductionpolicy. Independent reviewerพบfirstintegrationยังเปลี่ยนnonceเมื่อrouter.refresh. Actual RouteUnavailable Retryก่อนเปิดSelectครั้งแรกพิสูจน์redโดยไม่มีstylesheetเดิมให้dedup; d6d70b1แก้lifetimeและmeaningfulunit/HTTPSgreenผ่าน. Hardreloadใช้nonceใหม่, clientrefreshคงnonceเดิม, style.sheetมีจริงและstyleviolations/CSPconsole/pageErrorsเป็นศูนย์. Final combined proof ตรวจทั้ง5modesและcomputed scrollbar/desktop scroll lock/focus returnผ่านจาก actual receipts.

ไม่อ้างว่า CSP eventsทุกชนิดเป็นศูนย์. Generic-event assertionsสองรอบFAILเพราะ4eventsเป็นscript-src/enforce/eval. Unauthenticated officialLoginพบ1eventก่อนfirstlocator/evaluateและไม่เพิ่มจากdriver; staticnoappcontrol0. Exactservedchunkcolumn67470ตรงcaughtZodcachedFunctioncanary. `login-csp-diagnostic.json` และ `login-csp-source-diagnostic.json` เก็บphase/sourcecontextที่ปลอดภัย. Retainทั้งหมดในreceiptและจำกัดregressionนี้ที่style-srcตามbugจริง, strictconsolegateคงเดิม. ไม่แก้Zodconfigurationทั้งระบบหรือเพิ่มunsafe-eval. CSP renderer-config intermediate logsที่สูญหายเป็นข้อจำกัดตามด้านบน.

## Navigation availability ที่พบจาก network จริง

[PAR-232](https://linear.app/parinyadagon/issue/PAR-232) แก้planned Budget/Reportsที่ยังไม่มีหน้าใน navigation model ให้ไม่มีhrefและแสดงnative disabled controlsภาษาไทย คงหกช่องและสี่semanticLinksที่มีจริง. ไม่สร้างplaceholderpagesหรือกรอง404. Focused12tests/lint/typecheckผ่าน; finalbrowserตรวจpointer/keyboard/disabled/no-prefetch/overflowที่320/390/1440ผ่าน.

## Money oracle ที่ใช้ตรวจอิสระ

ตัวเลขเป็น minor units. A/B เป็นบัญชีใหม่ผ่าน public API ไม่รวมบัญชีอื่น. ตรวจ unfiltered owner count จาก baseline ทุก checkpoint เพื่อจับ opening Income/fee/extra rows. `reports/live-verification.json` เทียบ actual receipts ทั้ง14จุดกับค่าที่กำหนดก่อน implement.

| ขั้น | T1 version | A | B | รวม | logical rows ใหม่ |
|---|---|---|---|---|---|
| เปิดบัญชี | ไม่มี | 100000 | 200000 | 300000 | 0 |
| T1 A→B100 | 1 | 90000 | 210000 | 300000 | 1 |
| changed body/keyเดิม409 | 1 | 90000 | 210000 | 300000 | 1 |
| T2 B→A40 | 1 | 94000 | 206000 | 300000 | 2 |
| T1 amount150 | 2 | 89000 | 211000 | 300000 | 2 |
| Transfer→Income | 3 | 104000 | 211000 | 315000 | 2 |
| Income→Expense | 4 | 89000 | 196000 | 285000 | 2 |
| Expense→Transfer | 5 | 89000 | 211000 | 300000 | 2 |
| Transfer→Expense | 6 | 89000 | 196000 | 285000 | 2 |
| Expense→Income | 7 | 104000 | 211000 | 315000 | 2 |
| Income→Transfer | 8 | 89000 | 211000 | 300000 | 2 |
| Delete T1 | ไม่อ่าน detail ของรายการลบ | 104000 | 196000 | 300000 | 1 |
| Undo T1 | 10 | 89000 | 211000 | 300000 | 2 |
| Reload | 10 | 89000 | 211000 | 300000 | 2 |

สองผู้ใช้ใช้ Auth/Onboarding จริงและ public API ไม่ seed SQL หรือลด/reset auth policies/counters. Ownership ใช้ foreign GET/PATCH/DELETE404 พร้อม valid own references และตรวจ snapshots ของทั้งสองเจ้าของไม่เปลี่ยน. Session probe ใช้ C/D แยก เริ่ม0, commit201จริงแล้ว fulfill หลัง Logout/reset, fresh login ไม่มี stale intent/success และ C−100/D100. Live กรณีนี้ตรวจ normal logout/new document. Unit test แยกตรวจ generation guard ขณะ provider ยัง mounted ไม่อ้างว่า live ส่ง native201กลับเข้า documentเดิมที่ยัง mounted.

อ่าน safe PNGs ทั้ง5viewsแล้ว. รูป Dashboardรวมบัญชี fixtureจากรอบก่อนด้วยจึงแสดง15,000.00; oracle3,000.00หมายถึงเฉพาะA/Bคู่ใหม่. DriverตรวจDashboardกับsumของactive accountsทั้งหมด และตรวจunfiltered row countจากbaselineทุกจุด. Fullpage screenshotจับfixednavigationที่ขอบviewportแรกหนึ่งครั้ง; การตรวจresponsiveยังใช้actual overflow/keyboard/pointerที่320/390/1440.

## วิธีรันซ้ำและ gate ที่เหลือ

[transfer.spec.ts](../../apps/frontend/test/e2e/transfer.spec.ts) และ [transfer-fixture.ts](../../apps/frontend/test/e2e/transfer-fixture.ts) ใช้ `FT16_E2E=1` บน official Preview เท่านั้น. ระบุ `FT16_OWNER_IDENTIFIER`/`FT16_OWNER_PASSWORD` และ `FT16_FOREIGN_IDENTIFIER`/`FT16_FOREIGN_PASSWORD` สำหรับ dedicated identities โดยค่าเริ่มต้นเป็น login. ใช้ `*_REGISTER=1` เฉพาะการสมัครครั้งแรก หรือให้ fixtureสุ่มสมัครสูงสุดสองผู้ใช้ต่อrun. ห้ามใส่ credentials ใน source/attachments. เลือก ignored output directory และตรวจรายงานจริงก่อนตีความผล.

เจ้าของยังต้องทดลองใช้และยืนยันผลรวมของ implementation ใหม่. Checklist ที่รวม owner acceptance สองรายการใน issue จึงยังไม่ติ๊ก. การอนุญาต implement/เปิด PR ไม่ใช่การตรวจรับผลลัพธ์หรืออนุญาต merge.
