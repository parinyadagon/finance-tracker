# Coverage matrix สำหรับ FT-18C fresh validation

วันที่ตรวจ 29 ตุลาคม 2026 สำหรับ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) และ parent [PAR-133](https://linear.app/parinyadagon/issue/PAR-133) ตาม [แผนตรวจรับ](ft-18c-validation-plan.md) ช่วง 1 บน branch `codex/ft18c-fresh-validation` ฐาน `main` ที่ `7a478bb7b363107ee67533664657548a075b71cb`

งานช่วง 1 เสร็จในขอบเขตการเทียบ requirements, source assertions และหลักฐานเดิมเท่านั้น **ณ จบช่วง 1 Actual result ของ TC-01 ถึง TC-14 ในรอบ fresh เป็น NOT RUN ทั้งหมด** ไม่มีการรัน tests, PostgreSQL, HTTPS, browser หรือ cleanup ในช่วงนั้น และยังไม่ผ่าน acceptance criteria ของ FT-18C ทั้งชุด

เลข TC และ AC ในเอกสารนี้เรียงตาม description ของ C ที่อ่านจาก Linear ไม่ใช่เลข TC ของ A หรือ B ตัวอย่าง B `TC10.retained-income` เป็นหลักฐานประกอบ C TC-08

อัปเดตสถานะ 2 พฤศจิกายน 2026 ช่วง 2 เสร็จตาม [runtime baseline และ fixture recovery](ft-18c-runtime-baseline.md) โดยเป็นผล operational recovery แยกจากการตรวจ source ในช่วง 1 และไม่เปลี่ยน fresh actual ของ Test cases ใน matrix นี้

อัปเดต 3 พฤศจิกายน 2026 ช่วง 3 R1–R4 เสร็จตาม [ผล focused PostgreSQL](ft-18c-postgres-validation.md): รอบสุดท้ายผ่าน 126 test/subtest entries จาก 25 top-level tests ไม่มี fail/skip ตารางผลจริงด้านล่างระบุเฉพาะชั้นที่รัน ข้อความ Source/Reuse ราย TC และตารางเลือกจาก C เดิมเป็น baseline analysis ของช่วง 1 ให้อ่านร่วมกับผลล่าสุด ไม่ถือว่าช่องว่างที่เติม source แล้ว ยังไม่ได้ทำ

อัปเดตช่วง 4 R5–R8 มี [browser proof source และ focused readiness](ft-18c-browser-proof-source.md) ครบสาม C groups พร้อม B regression เดิม Focused Vitest 26 tests, scoped lint, typed deprecation lint, typecheck และ discovery ผ่าน ณ จบช่วงนั้น actual HTTPS/browser/full checks/CI ยังไม่ได้รัน

อัปเดตช่วง 5 วันที่ 4 พฤศจิกายน 2026 Full checks, bound Preview, verified HTTPS smoke และ B/C ทั้งสี่กลุ่มผ่านพร้อม cleanup แล้ว final readback ผ่านและแนบหลักฐานที่ดาวน์โหลดกลับตรวจครบแล้ว อ่านผลและข้อจำกัดใน [รายงานช่วง 5](ft-18c-browser-proof-source.md#ผลช่วง-5) ใช้ผลราย TC อัปเดต checklist ได้ ส่วน PR และ owner acceptance ยังรอ

## อ่านสถานะของหลักฐาน

สถานะส่งตรวจช่วง 6 วันที่ 5 พฤศจิกายน 2026: C เป็น In Review พร้อม [PR #66](https://github.com/parinyadagon/finance-tracker/pull/66) สรุปผลใน [C validation](ft-18c-validation.md) ส่วน CI และ delivery checklist ล่าสุดติดตามใน PAR-238 ตารางผลช่วงก่อนหน้าเป็นผล ณ เวลาที่ระบุ

| ประเภท | ความหมายและวิธีใช้ |
|---|---|
| Source coverage | อ่าน assertions และ flow ใน source ที่ฐานข้างต้นแล้ว ใช้เลือก tests ที่ต้องรัน ไม่ใช่ผลผ่านใหม่ |
| Historical proof | อ่าน artifact เดิมที่แนบ A หรือ B แล้ว ผลใช้ได้ตาม revision และข้อจำกัดของรอบนั้น |
| Controlled proof | Fault, held response, controlled clock หรือ seed ที่ตั้งใจสร้าง ต้องระบุวิธีควบคุมและแยกจาก actual response loss หรือ database commit failure |
| Fresh actual | แยกผลช่วง 3 และช่วง 5 ตามตารางด้านล่าง Full checks/HTTPS/B/C history ผ่านแล้ว ทั้งสี่ browser groups ผ่านแล้ว โดยเปิดเผย source provenance และFinal evidence/readback ผ่านแล้ว ไม่ใช้ partial receipts แทนผลครบชุด |
| Owner acceptance | คำยืนยันของเจ้าของสำหรับผลรวม ยังรอ ไม่ใช้ agent review, CI หรือการอนุญาต merge ของ A และ B แทน |

### หลักฐานเดิมที่เปิดอ่านในช่วง 1

| แหล่ง | สิ่งที่อ่านและตรวจได้ | ข้อจำกัด |
|---|---|---|
| Resources ของ [A / PAR-236](https://linear.app/parinyadagon/issue/PAR-236), `par-236-validation-20261025.zip` | ดาวน์โหลดได้และตรวจ hash กับขนาดครบ 62 manifest entries; `runs/ft18a-https.json` มี status passed, 19 checks, 78 receipts และ syntheticUsersRemoved=true มี literal balances และ archived flags ตาม asOf ของแต่ละ snapshot | Report ระบุ source `9325890d` และ sourceTreeClean=false จึงต้องพิจารณา captured inputs ของรอบเดิม ไม่อ้างว่า commit ชื่อนี้เพียงอย่างเดียวแทน source A หรือ fresh main ได้ Scope และ shipping status ดู [A validation](ft-18a-validation.md) และ issue |
| Resources ของ [B / PAR-237](https://linear.app/parinyadagon/issue/PAR-237), `par-237-validation-20261026-v2.zip` | ZIP SHA-256 ตรงกับที่ [B validation](ft-18b-validation.md) ระบุ ตรวจครบ 176 manifest entries รวม manifest เป็น 177 files; `browser/f540f500-1e75-42b9-b3fa-720addee94d7/report.json` มี 46 receipts, primary=null และ cleanup=passed บน source `f0c74bca` | เป็นผลของ source เดิม ไม่ใช่ fresh run บน branch นี้ ไม่เปิด screenshots ทุกภาพซ้ำในช่วง 1 และไม่ใช้ receipt fact ที่ไม่มี assertion รองรับเป็นผลผ่าน |

กรณีที่ต้องระวังคือ B receipt `TC12.read-failure-retry` เดิมมี facts `oldCurrentBalancesHidden:true` และ `explicitReadRetry:true` แต่ source ปัจจุบันตรวจเพียง error กับการกด retry และ [B validation](ft-18b-validation.md) ระบุข้อจำกัดไว้แล้ว ข้อนี้จึงยังขาด browser assertions ว่ายอดเก่าหายและ retry แล้วกลับ ready แม้ค่าของ fact เดิมจะเป็น true

หลักฐานข้างต้นมี attachment อยู่ใน issue เดิมแล้ว สำเนาที่ใช้ตรวจในช่วง 1 เก็บเป็น ignored local artifacts ไม่เพิ่มลง Git ไม่มี runtime evidence ใหม่หรือ attachment ใหม่จากช่วงนี้

## จับคู่ requirements กับ Test cases

ใช้ [PRD](prd-thai.md) และ [Account lifecycle workflow](workflows/05-account-lifecycle/README.md) เป็นข้อกำหนด รายการต่อไปนี้จับคู่เฉพาะผลกระทบของ Account lifecycle ไม่ขยายไป monthly Dashboard หรือ Reports เต็มรูปแบบ

| Requirements | Test cases ของ C |
|---|---|
| ACC-05 และ ACC-06 เฉพาะ balance กับ cutoff ที่เกี่ยวข้อง | TC-01, TC-02, TC-08, TC-11, TC-12 |
| ACC-07, ACC-09, ACC-10, ACC-11 | TC-01, TC-03, TC-04, TC-07 |
| ACC-08, ACC-16 | TC-06, TC-09, TC-10, TC-11 |
| ACC-12 | TC-04, TC-07, TC-08, TC-11 |
| ACC-13 | TC-01, TC-05 |
| ACC-14, ACC-17 และ VAL-08 | TC-01, TC-02, TC-12 |
| ACC-15 | TC-03, TC-07 |
| CON-01 ถึง CON-05 | TC-01, TC-02, TC-05, TC-06, TC-08, TC-10, TC-11, TC-13, TC-14 |
| CON-06 ถึง CON-08 | TC-03, TC-05, TC-07, TC-08, TC-10, TC-11, TC-12 |
| VAL-01, VAL-03, VAL-10, VAL-11 | TC-02, TC-05, TC-06, TC-09, TC-14 |
| TXN-04, TXN-05, TXN-08, TXN-12, TXN-15, TXN-17 ถึง TXN-28 ตามพฤติกรรมที่ได้รับผล | TC-07, TC-08, TC-09, TC-10, TC-11, TC-12, TC-13 |
| AUTH-01, AUTH-08, ONB-02, ONB-05 และ DASH-04 | TC-06, TC-09, TC-12, TC-13 |

## ผลจริงช่วง 5 ที่ส่งมอบ

ผล technical validation ครบ ณ วันที่ 4 พฤศจิกายน 2026 แต่ยังไม่ใช่ owner acceptance หลักฐานแนบและดาวน์โหลดกลับตรวจแล้วใน [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) รายละเอียด source hash, run IDs, failed runs ที่เก็บไว้ และ scope ของ history ที่ใช้ต่อได้อยู่ในรายงานช่วง 5

| TC | ผลที่มีจริงในช่วง 3 และ 5 | ขอบเขตที่ยังแยกไว้ |
|---|---|---|
| TC-01 | PASS Native PG และ B lifecycle API/UI ผ่าน พร้อม financial invariance | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-02 | PASS Native fresh balance/cutoff และ B signed warnings/confirmation/reconfirm ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-03 | PASS Native observed lock schedules และ C serial two-context last-active สามคู่ผ่าน แยกชั้น concurrency ชัดเจน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-04 | PASS Native permanent usage หก roles กับ move/delete/purge และ immutable guards ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-05 | PASS Native case/trim collision/name races และ B rename recovery ผ่าน ไม่เพิ่มข้ออ้าง NFC browser case | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-06 | PASS Native ownership, B conflict/draft และ C genuine cross-owner/missing API/UI ทั้งสอง directions ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-07 | PASS Native writer/lifecycle/first-use controlled schedules และ actual C loss/recovery steps ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-08 | PASS Native rollback กับ B retained intents/unknown outcome และ C immutable no-op replay ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-09 | PASS B stale Income และ C stale Expense/Transfer สอง roles/Reconciliation/raw draft/preference/deep-link ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-10 | PASS C archived six conversions/current original sets/Transfer roles ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-11 | PASS C archived Delete/Undo สี่ประเภทและ Adjustment reason/immutable tuple ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-12 | PASS Native single-AsOf, B totals/Dashboard failed-read และ C admitted mixed-AsOf/Accounts hiding+retry ผ่าน | Technical evidence ผ่าน; owner acceptance แยกต่างหาก |
| TC-13 | PASS B session/provider/revision/keyboard/focus และห้า widths สอง themes ผ่าน เปิดตรวจ 11 screenshots แล้ว | Chromium emulation ไม่แทน Safari/physical devices/full WCAG |
| TC-14 | PASS Go 22 packages/contracts 86/Frontend 3,607 tests ใน 119 files/lint/typecheck/build/readiness/TLS ผ่านตามขอบเขต | Fresh remote CI NOT RUN; configured runtime CI PAUSED; Linux behavior/race detector ไม่ได้รันใหม่ |

## ผลจริงช่วง 3 แยกตามชั้น

หลักฐาน source/commands/ผลรวม/ข้อจำกัดและ archive ที่ดาวน์โหลดกลับตรวจแล้วอยู่ใน [รายงานช่วง 3](ft-18c-postgres-validation.md) PASS ในตารางนี้ไม่ใช่การผ่าน TC รวมทุกชั้น จึงยังไม่ติ๊ก 14 TC และ 6 AC ของ C

| TC | ผลช่วง 3 ที่รันจริง | สิ่งที่ยังค้าง |
|---|---|---|
| TC-01 | PASS PG lifecycle/virgin/no-op และ exact financial invariance | Actual API/UI |
| TC-02 | PASS PG fresh balance, signed literals และ cutoff หลัง wait | UI confirmation/warning |
| TC-03 | PASS PG last-active สามคู่, reverse Archive/Delete และ whole-state | Browser สอง contexts |
| TC-04 | PASS PG permanent usage หก roles และ applicable move/delete/purge stages | Full-stack final audit |
| TC-05 | PASS PG case/trim collision, name races และ reverse winner | UI recovery และ NFC assertion ที่เฉพาะเจาะจงหากจะอ้าง |
| TC-06 | PASS in-process HTTP/PG ownership/stale/CSRF/origin | Genuine-session HTTPS และ cross-owner browser |
| TC-07 | PASS PG writer/lifecycle schedules กับ first-use/Delete เพิ่มเติมทั้งสองลำดับ | Integrated evidence รอบส่งตรวจ |
| TC-08 | PASS PG fault cases ที่ใช้ได้ 11 กรณีรวม Archive เดิม และ read-before-retry | Original replay ต่างไฟล์และ actual response-loss |
| TC-09 | PASS PG active preference/history assertions ในชุด lifecycle | Selectors, open forms และ deep-link browser |
| TC-10 | PASS PG archived-history/original-reference assertions ที่อยู่ในชุด lifecycle | Archived type-conversion journeys |
| TC-11 | PASS PG Delete/Undo assertions สี่ประเภทที่อยู่ในชุด lifecycle | Archived full tuples/Adjustment browser |
| TC-12 | PASS PG controlled mixed single-AsOf และ finite cutoff | Dashboard/Accounts read-failure/retry browser |
| TC-13 | NOT RUN browser/provider/session/presentation ในช่วงนี้ | Focused Frontend กับ actual browser |
| TC-14 | ใช้ migrations/runtime roles ของ isolated fixtures จริงและ lifecycle HTTP contracts บางส่วนผ่าน | Full contracts/drift/grants/readiness/regression และ CI |

## Matrix ราย Test case

ทุกข้อด้านล่างแยก expected result, assertions ที่มีจริง และงานเพิ่มหรือรันใหม่ ไม่ติ๊ก checklist ของ Linear จาก source coverage นี้

### TC-01 Lifecycle success และ financial invariance

- **Expected:** สร้างบัญชีสำรองแล้ว Archive, Unarchive และ Delete eligible account ผ่าน UI กับ API ได้ State, version และรายการตรงฐานข้อมูล การเปลี่ยน archived state ไม่แก้ opening balance, tracking date หรือ financial rows
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `TestAccountLifecycleRoundTripConflictRenameAndPermanentUsage` เทียบ transaction `row_to_json` ก่อนกับหลัง Archive และ Unarchive ตรวจ balance, opening, version และ no-op ที่ไม่เปลี่ยน updated_at; `DeleteOwnershipReferencesOverflow` กับ `ReadSnapshotAndArchivedVirginDelete` ตรวจ eligible Delete และ absent ซ้ำ [HTTPS driver][https] เทียบ details ทั้งสี่ประเภทโดยยอมให้ archived markers เปลี่ยน B `LifecycleFixture.uiAction` และ `assertMoney` ใน [browser fixture][browser] ตรวจ status, version, group, account assignment และ literal money; receipt `TC1.groups-lifecycle`
- **Reuse / add / rerun:** ใช้ source และ literal oracle เดิม รันใหม่ทั้ง PG กับ actual UI/API เพิ่ม exact before/after assertions ของ owned rows ที่จำเป็นต่อคำสั่ง eligible/no-op โดยไม่สร้าง ledger model ใหม่ ดู R1 และ R2

### TC-02 Confirmation และ fresh balance

- **Expected:** ยอดศูนย์ บวก ลบแสดง confirmation หรือ warning ถูกต้อง ยอดไม่ศูนย์ยืนยันได้ หากธุรกรรมเปลี่ยน balance ขณะ Account.version เดิม ต้องรับ fresh state และให้ตัดสินใจใหม่
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `LedgerWriterFirstFreshBalance` ตรวจแปด writer kinds, old acknowledgment ได้ balance_changed โดย version ยัง 1 และ reconfirm เพิ่มเป็น 2; `FiniteCutoffAfterWaitAndResponseReuse` ตรวจ cutoff หลังรอ lock และ cutoff ของ response ที่คงเดิม [HTTP/PG][http-pg] ตรวจ currentVersion, reason, asOf และ requestId B flow สร้าง Income ให้ยอด 1000 เป็น 1500 แล้วตรวจ 409 กับ explicit reconfirm และ warning ตาม signed balance; receipt `TC2.fresh-balance`
- **Reuse / add / rerun:** ใช้ assertions เดิมและรันใหม่ ไม่สร้าง writer matrix ซ้ำ ตรวจ actual confirmation ครบศูนย์ บวก ลบ และไม่เปลี่ยน warning เป็น validation error

### TC-03 Last-active ทั้ง browser และ PostgreSQL

- **Expected:** Archive หรือ Delete active account สุดท้ายไม่ได้ คู่ Archive/Archive, Archive/Delete และ Delete/Delete ต้องเหลือ active อย่างน้อยหนึ่งบัญชี ไม่มี partial write หรือ deadlock
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `LastActiveConcurrent` มีสามคู่ ใช้ distinct connections และ `awaitLifecycleBlock` ที่ตรวจ pg_blocking_pids กับ pg_locks ก่อนปล่อย holder แล้ว assert loser=last_active และ active count=1 B `TC3.last-active` ตรวจ guard ใน context เดียว
- **Reuse / add / rerun:** รันสามคู่ PG เดิม เพิ่ม whole-state preservation กับ reverse winner ที่ยังไม่มีตาม R3 และเพิ่ม browser สอง contexts ให้ครบคู่ตาม R7 การส่งคำสั่งผ่านสอง contexts แบบ serial พิสูจน์ cross-context guard เท่านั้น ไม่ใช่ actual lock overlap

### TC-04 Permanent usage หลัง move, soft-delete และ purge

- **Expected:** บัญชีที่เคยมี Income, Expense, Transfer หรือ Adjustment ลบถาวรไม่ได้และยังล็อก opening/date แม้ reference ย้ายออกหรือธุรกรรมถูกลบจนหมด Archive และ Unarchive ไม่ล้าง first_used_at
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `RoundTripConflictRenameAndPermanentUsage` ตรวจ Income ที่ move กับ purge แล้วยัง used และ opening/date ถูกล็อก แต่ metadata ยังแก้ได้ `DeleteOwnershipReferencesOverflow` ตรวจ retained future/soft-deleted Income ส่วน `ArchivedHistoryAllTypesAndOriginalReferenceSet` มีสี่ประเภทแต่ไม่แยก first-use provenance ทีละประเภท
- **Reuse / add / rerun:** คง Income coverage เดิม เพิ่ม Expense, Transfer source กับ destination และ Adjustment บวกกับลบเป็น focused table ตรวจ applicable stages และ first_used_at เดิมตาม R1 ห้ามสร้าง Adjustment move เพราะกฎอนุญาตแก้เฉพาะเหตุผล เพิ่ม virgin/no-op positive control เพื่อยืนยันว่า guard ไม่บล็อกทุกบัญชี

### TC-05 Name collision และ recovery

- **Expected:** Unarchive ชื่อที่ชน active แบบ normalized case-insensitive ถูกปฏิเสธโดยไม่มี partial write เปลี่ยน archived metadata แล้ว explicit Unarchive ใหม่ได้ และ concurrent name operations รักษา uniqueness
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] ตรวจ `Cash` กับ ` CASH `, losing version ไม่เปลี่ยน, metadata trim และ opening/date/usage คงเดิม `ConcurrentNameRecovery` ตรวจ Unarchive/Unarchive และ Unarchive/Create พร้อม observed lock wait B collision flow คง primary draft และให้ Unarchive ใหม่หลัง rename; [component tests][lifecycle-ui] ตรวจ exact metadata-only fields
- **Reuse / add / rerun:** ใช้ main flow เดิม รันใหม่และเพิ่ม reverse winner ตาม R3 ถ้าจะอ้าง NFC collision ต้องเชื่อม assertion composed/decomposed ที่ตรวจจริงหรือเพิ่ม focused case ไม่อ้าง NFC จาก case/trim fixture เพียงอย่างเดียว

### TC-06 Ownership, version และ retained draft

- **Expected:** Foreign หรือ missing resources ไม่เผย state; stale version ส่ง latest ที่อ่านได้โดยไม่เขียนทับ ฟอร์มเก็บ raw draft และแยก external Archive ออกจาก Delete ก่อนให้ตัดสินใจใหม่
- **Source และหลักฐานเดิม:** [HTTP/PG][http-pg] `HTTPStrictContractsOwnershipAndRecovery` ตรวจ foreign Archive, Unarchive, metadata และ Delete เป็น 404, management foreign empty, anonymous 401, stale precedence และ safe latest state; [HTTPS driver][https] ใช้ genuine foreign session ตรวจ Archive/Delete B second-context edit ได้ 409 และเก็บ raw draft; external Archive/Delete flow แยก archived/absent; [management adapter tests][management-tests] ตัด private extras และไม่ downgrade malformed conflict
- **Reuse / add / rerun:** รัน existing HTTP/PG กับ UI recovery ใหม่ เติม genuine-session foreign Unarchive/metadata และ actual cross-owner browser ตาม R6 โดย assert status, privacy กับ before/after state ไม่ใช้เพียง foreign element ที่มองไม่เห็น

### TC-07 Lifecycle แข่งกับ first transaction และ ledger writers

- **Expected:** ลำดับที่ lock กำหนดต้องได้ state ที่ถูกต้อง ไม่เกิด orphan reference, partial write หรือยอดผิด ตรวจผู้ชนะทั้งสองด้านตามคำสั่งที่ได้รับผล
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `LedgerWriterFirstFreshBalance` กับ `WinsAgainstLedgerWriters` มี writer-first และ Archive-first สำหรับ Income, Expense, Transfer, Reconcile, edit, Delete และ Undo พร้อม literals; `FirstUseDeleteBothOrders` มี Income ทั้งสองลำดับ; `FreshMembershipAfterOwnerFence` ตรวจ membership ที่เปลี่ยนระหว่างรอและ ordered-lock chain
- **Reuse / add / rerun:** ไม่เพิ่มทั้ง matrix ซ้ำ เพิ่ม transfer-destination, Archive-first move และ no-op Reconcile ตามช่องว่างของ shared-lock paths ที่ R4 ระบุ แยก Delete-vs-first-use ของ Expense, Transfer ทั้งสอง roles และ Reconcile ออกจาก Income เดิม และใช้ observed wait เดิมทั้งสองลำดับ C เดิมก็ไม่ได้ปิด first-use Delete ทุกประเภท จึงไม่ถือว่า copy tests แล้วครบ

### TC-08 Rollback, unknown outcome และ immutable replay

- **Expected:** Write, snapshot หรือ commit failure ย้อน state ครบ Unknown outcome ต้องอ่านล่าสุดก่อนคำสั่งใหม่ ส่วน idempotent create/reconcile ที่ commit ก่อน Archive ต้อง replay key/body/receipt เดิมโดยไม่สร้างซ้ำ
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `RollbackAndReadBeforeRetry` ตรวจ Archive หลัง SQL write, postwrite snapshot และ actual deferred constraint-trigger failure ที่ COMMIT; state กลับ version 1 แล้ว retry สำเร็จเพียงครั้งเดียว [Income replay][income-pg], [Expense replay][expense-pg], [Transfer tests][transfer-pg] และ [Reconciliation HTTP/PG][http-pg] มี original replay หลัง archived/locked, reason edit, Delete/Undo หรือ purge ตาม scope ของแต่ละ test อยู่แล้ว B `verifyRetainedIntents` ตรวจ actual Income/Reconcile, SPA lifetime, key/body/receipt เท่าเดิม และ SQL row เดียว; frozen option set ทั้งชุดอยู่ใน [provider tests][options-tests] B unknown flow มี real Archive commit แล้ว abort delivery กับ read-before-decision
- **Reuse / add / rerun:** เพิ่ม rollback เฉพาะ Unarchive/metadata/Delete ที่ขาดตาม R2; Delete ไม่มี postwrite response snapshot จึงไม่สร้าง fault case ปลอม เพิ่ม actual Delete response-loss และ Reconcile no-op archived replay ตาม R7 ไม่สร้าง backend replay suite ใหม่เพียงเพราะ tests เดิมอยู่คนละไฟล์

### TC-09 Active-only selectors และ historical references

- **Expected:** รายการใหม่กับ remembered preferences ไม่เลือก archived รวมฟอร์มเปิดค้างและ deep-link ขณะที่ history, filter, detail และ recent ยังแสดงชื่อกับสถานะตาม contract
- **Source และหลักฐานเดิม:** [browser fixture][browser] `verifyActiveOptions` ตรวจ Income, Expense, Transfer ทั้งสอง roles และ Reconcile ว่าไม่มี archived IDs พร้อม hints active-or-null และ Onboarding redirect; stale Income submit ตรวจ 422, raw note คงเดิม และ rows=0 `verifyHistory` ตรวจ archived name/marker/filter option/recent และ Income detail; [PG lifecycle][pg-life] ตรวจ Income/Expense archived preferences เป็น null
- **Reuse / add / rerun:** ใช้ layered source เดิมโดยระบุ presentation/type ที่ตรวจจริง เติม stale Expense, Transfer ทั้งสอง roles, Reconcile และ explicit deep-link selected value กับ exact fallback preference ตาม R8 ไม่ขยายเป็นทุกประเภทคูณทุก presentation โดยไม่มี requirement รองรับ

### TC-10 Archived original set, role changes และ type conversion

- **Expected:** Historical edit คง original archived set ได้แม้เปลี่ยน role หรือ type ที่อนุญาต เปลี่ยนไป active ได้ แต่เลือก unrelated archived หรือกลับไปหา archived ที่ออกจาก original set ปัจจุบันแล้วไม่ได้
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] ตรวจ Income/Expense retain, Transfer role swap, active replacement และ former archived reintroduction rejection; [Transfer tests][transfer-pg] มีทั้ง archived role swap กับ unrelated archived rejection และอีก test ครบหก directed conversions บน active accounts [Transfer edit component tests][transfer-ui] ตรวจ role/category cleanup และ original archived options B browser มี same-type archived edits กับ actual active conversions ใน driver FT-16
- **Reuse / add / rerun:** ช่องว่างคือ compose type conversion กับ archived original set ใน scenario เดียวตาม R6 ไม่ใช่ขาด conversion ทั้งหมด ตรวจ same ID/version, roles, category, literal effects และ unchanged state เมื่อถูกปฏิเสธ ใช้ browser เดิมยืนยันการเลือก references ประกอบ PG/API

### TC-11 Archived Delete/Undo และ Adjustment immutability

- **Expected:** Delete/Undo ของ Income, Expense, Transfer และ Adjustment คืน financial tuple ครบ รวม Transfer สอง legs ส่วน reason edit เปลี่ยนเฉพาะเหตุผลกับ version
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `ArchivedHistoryAllTypesAndOriginalReferenceSet` ตรวจ Delete/Undo ทั้งสี่ประเภทกับ literal balances; [HTTP/PG][http-pg] เทียบ Adjustment ก่อนกับหลังเมื่อหัก Note/version ออก ตรวจ forbidden fields กับ conversion และ Undo expiry; [HTTPS driver][https] มี four-type ID/version/balance restoration B browser มี four IDs และ version+2 แต่ Income ถูกย้ายไป active ก่อน Delete และ Transfer มี archived เพียงหนึ่ง leg ใน flow นั้น
- **Reuse / add / rerun:** Native assertions เดิมใช้ต่อได้ เพิ่ม actual scenario ที่ references ยัง archived ครบและ Transfer สอง legs พร้อม exact tuple ก่อน/หลัง reason และ Delete/Undo ตาม R6 ไม่อ้างว่า B loop เดิมพิสูจน์ทุก leg แล้ว

### TC-12 Single-asOf totals และ read admission

- **Expected:** Active กับ archived รวมยอดจาก timestamp เดียว ยอดไม่เปลี่ยนเพราะ Archive/Unarchive และคำนวณ negative, soft-deleted กับ future rows ถูกต้อง Current read ที่ล้มเหลวไม่แสดงยอดเก่าเป็น ready
- **Source และหลักฐานเดิม:** [PG lifecycle][pg-life] `ReadSnapshotAndArchivedVirginDelete` ตรวจ asOf, active/archived literals และ future/deleted/pretracking exclusion; `FiniteCutoffAfterWaitAndResponseReuse` ตรวจ cutoff หลัง wait กับ response [browser fixture][browser] `assertMoney` ใช้ literal total และ groups; Dashboard failed-read flow assert total หายและ retry แล้วเห็นใหม่ [account read admission tests][admission-tests] ตรวจ stale/superseded/reset และ failed-read hiding ฝั่ง component
- **Reuse / add / rerun:** เพิ่ม mixed corpus และ actual Dashboard management response/asOf ตาม R1 กับ R8 แล้วเติม Accounts browser assertions ตามข้อจำกัดของ receipt เก่าข้างต้น แยก pretracking seed เป็น controlled fixture ของ owner ที่ระบุได้ ไม่อ้างว่า public create ยอมรับวันที่ผิดกฎ

### TC-13 Session, provider lifetime, revisions และ presentation

- **Expected:** Session reset หรือ late response ไม่คืน stale state, retained intents ไม่เสีย lifetime, transaction revision กับ Onboarding gate ถูกต้อง และ keyboard/focus/responsive ใช้งานได้บน viewports ที่รายงาน
- **Source และหลักฐานเดิม:** [browser fixture][browser] `verifySharedRevisionFence` hold old GET แข่งกับ real Undo แล้วตรวจ admitted read; `verifyLateSession` real Logout 204/session 401 กับ held late response; `verifyPresentation` ตรวจ 320/390/768/1024/1440 ทั้ง light/dark, Tab trap, Escape, Enter/Space, focus return และ overflow [lifecycle components][lifecycle-ui], [admission tests][admission-tests] กับ retained providers ครอบคลุม reset/reject/unmount และ generation fences
- **Reuse / add / rerun:** ใช้ tests เดิม รันสดและตรวจภาพตาม actual scenarios ระบุว่า Logout ระหว่าง inert modal ใช้ native DOM trigger ไม่ใช่ pointer proof; actual retained-intent browser ของ B เป็น Income/Reconcile ส่วน types อื่นใช้ source coverage ตามที่ตรวจจริง Chromium emulation ไม่แทน Safari, physical devices, assistive technology หรือ full WCAG

### TC-14 Contracts, privileges, readiness และ regression

- **Expected:** Generated Go DTO/schema/validators/drift, runtime DELETE grants, readiness และ regression ของ Auth/Accounts/Income/Expense/Transfer/Reconcile/list ผ่านตาม check scope ที่รันจริง
- **Source และหลักฐานเดิม:** [Lifecycle schema test][schema-tests] ตรวจ managed flat wire/schema 9 fields และ legacy summary 8 fields; [standalone validator check][validator-check] มี scalar/shape assertions; [management adapters][management-tests] ตรวจ payload, 204, returned ID/state, safe conflict และ malformed representations [migrations tests][migration-tests] ตรวจ repeated/concurrent Up, account CRUD รวม DELETE, ไม่ให้ DDL/TRUNCATE และ readiness ก่อน/หลัง migrate หรือ schema เสีย
- **Reuse / add / rerun:** ใช้ checks เดิมตาม [infra](../../infra/README.md) กับ [Frontend README](../../apps/frontend/README.md) ไม่เพิ่ม migration หรือ generate ใหม่ในช่วง 1 รัน full database check ก่อน Preview/TLS/browser เมื่อถึงช่วงที่ได้รับอนุญาต แยก CI runtime ที่พักเป็น PAUSED/NOT RUN

## Matrix เกณฑ์ตรวจรับ

Source assertions อยู่ใน [C journeys](../../apps/frontend/test/e2e/account-lifecycle-c-journeys.ts) กับ [fixture](../../apps/frontend/test/e2e/account-lifecycle-fixture.ts) ผลจริงล่าสุดแยกไว้ในตารางช่วง 5 ด้านบน ไม่ใช้ source coverage หรือ partial receipts แทนผลที่ยังไม่ได้รัน

| AC ของ C | เงื่อนไขส่งมอบ | สถานะหลังช่วง 5 |
|---|---|---|
| AC-01 | Matrix ครบ requirements/Test cases มี expected/actual/evidence | Mapping ครบ 14 TC/6 AC และมีผลแยกชั้นแล้ว ผล actual ครบพร้อมหลักฐานที่ดาวน์โหลดกลับตรวจแล้ว |
| AC-02 | A/B ส่งมอบครบ และ full-stack success/validation/ownership/failure/retry/concurrency/regression มีผลจริง | A/B เป็น Done; fresh B และ C ทั้งสามกลุ่มผ่านครบ พร้อม final preservation |
| AC-03 | ผล focused/full/PostgreSQL/HTTPS/browser พร้อม limitations ตามจริง | Focused/full/PG/HTTPS และ browser ครบสี่กลุ่มผ่านตามขอบเขต มี source provenance หลังแก้ test harness; fresh remote CI NOT RUN และ configured runtime CI PAUSED |
| AC-04 | หลักฐานที่ redact แนบและเปิดหรือ download กลับได้ | Phase 2–5 แนบและตรวจดาวน์โหลดกลับแล้ว ช่วง 5 ครบ 200 files/199 manifest entries |
| AC-05 | PR/branch/commit/docs/index/generated output ที่จำเป็นครบ และ parent update ถูกขอบเขต | Source และเอกสารถูก commit/push ส่ง PR #66 เข้า main แล้ว C เป็น In Review และ parent C row อัปเดตโดยยังไม่ติ๊กผลรวม ไม่มี contract change ที่ต้อง generate ผล CI และ final checklist readback อยู่ใน PAR-238 |
| AC-06 | เจ้าของยืนยัน owner acceptance ผลรวมและบันทึก C/parent ก่อน Done | ยังรอคำยืนยันจริงของเจ้าของ แยกจากคำสั่งเริ่มช่วงงานและคำอนุญาต merge A/B |

## เลือกใช้จาก C เดิมโดยไม่ยก framework

อ่านรายการต่อไปนี้จาก commit `9d03f80bc6975756a2727caadeb21c1ecb636e2f` ของ C เดิมแล้ว เป็นตัวเลือกของ assertions ไม่ใช่ผลรันผ่านบน fresh branch ชื่อไฟล์ในตารางเป็น repository-relative paths ของ commit เดิม ไม่ใช่ไฟล์ที่สร้างแล้วใน branch นี้

| รายการ | Source เดิมและสาระที่เลือกใช้ | ขอบเขตงานถัดไป |
|---|---|---|
| R1 | `apps/backend/internal/ledger/adapter/postgres/account_lifecycle_c_state_test.go`, permanent usage 6 roles, virgin/no-op positive control และ mixed single-asOf corpus ที่ได้ literals -1002/98 | ใช้ fixture A กับ SQL snapshots และ literals เฉพาะที่จำเป็น ครอบคลุม TC-01/04/12 |
| R2 | `account_lifecycle_c_fault_test.go`, 11 valid fault cases และ actual deferred trigger | Main มี Archive 3 cases แล้ว เพิ่มเฉพาะ 8 cases ของ Unarchive/metadata/Delete ตรวจ unchanged rows, PgError และ retry; ไม่เพิ่ม Delete snapshot case ครอบคลุม TC-01/08 |
| R3 | `account_lifecycle_c_membership_test.go`, reverse winners ของ membership/name pairs | Main มีสาม last-active กับสอง name pairs พร้อม observed waits แล้ว เลือกเพิ่มลำดับที่ขาดและ loser state assertions ครอบคลุม TC-03/05 |
| R4 | `account_lifecycle_c_ledger_test.go`, transfer-destination, Archive-first move และ no-op Reconcile schedules | ใช้ barrier เดิมและ literals ตรวจ TC-07 ส่วน Delete-vs-first-use ของ writer types ที่ขาดต้องเพิ่มต่างหาก |
| R5 | `50530d79` specific mutation receipt waits และ `8f50ae95` settled browser-close barrier | นำสาระการรอ receipt/status ก่อนอ่าน UI และการรอปิด browser จริงก่อน cleanup มาใช้เฉพาะจุดที่เกี่ยวข้อง ไม่ยก campaign/adapter/ledger/compiler มาด้วย |
| R6 | `apps/frontend/test/e2e/account-lifecycle-c-journeys.ts`, `ownershipJourneys`, `historicalConversionJourneys`, `archivedDeleteUndoJourneys` | ปรับ assertions เข้า fixture เดิมสำหรับ TC-06/10/11 รวม safe foreign responses, archived conversion ทั้งหกทิศ, two-leg Transfer และ immutable tuples |
| R7 | `account-lifecycle-c-browser-journeys.ts` lost-lifecycle และ `account-lifecycle-c-service-journeys.ts` last-active/immutable replay | ตรวจ actual Archive/Delete response loss, created/no-op Reconcile original replay และ browser สอง contexts สำหรับ TC-03/08 ระบุ serial requests แยกจาก PG race |
| R8 | `account-lifecycle-c-browser-journeys.ts`, `staleSelectorJourneys` กับ `singleAsOfJourney` | เติม stale selector ทุก role, exact fallback/deep-link และ mixed corpus/admitted Dashboard asOf สำหรับ TC-09/12 |

ไม่ย้าย `ft18c_acceptance_catalog.json`, compiler, materializers, campaign runner, recipe/fact protocol หรือ generic proof-ledger model มาใน fresh branch การแก้ onboarding prepare body ใน `9d03f80b` จำเป็นเฉพาะหากนำ flow ที่เรียก endpoint นั้นมาใช้ B driver ปัจจุบัน register ผ่าน UI จึงไม่ต้องนำ patch นี้มาโดยอัตโนมัติ

## สิ่งที่ใช้ต่อและสิ่งที่ต้องรันใหม่

ใช้ API/UI implementation, A fixture/lock helper, B runtime binder, literal money oracle, provider admission และ existing source tests ต่อได้ รวม existing six active conversions และ original idempotent replay ที่อยู่คนละไฟล์ ผลรันเก่าใช้ประกอบ coverage และ limitations เท่านั้น

จัดการ runtime ช่วง 2, focused PG deltas ช่วง 3 และ browser source/focused readiness ช่วง 4 แล้ว ช่วง 5 ตรวจ fresh full/HTTPS/browser ครบแล้วตาม matrix งานถัดไปคือช่วง 6 ส่งตรวจด้วย commits/PR และ owner acceptance ไม่ใช้ focused checks เพียงอย่างเดียวรับรองผลทั้งระบบ

ช่วง 1 ไม่มี product decision ใหม่หรือ defect ของ production ที่พิสูจน์ด้วยการรัน และช่วง 3–5 ไม่ได้เปลี่ยน production source การขาดหลักฐานหมายถึงงานตรวจที่ยังไม่ครบ ไม่ได้แปลว่าพฤติกรรม production ผิด ช่วง 5 เสร็จแล้วตามตารางล่าสุด ไม่ใช้ผล source readiness ของช่วง 4 แทนผล actual browser

[pg-life]: ../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_repository_integration_test.go
[http-pg]: ../../apps/backend/internal/ledger/adapter/postgres/reconciliation_http_integration_test.go
[income-pg]: ../../apps/backend/internal/ledger/adapter/postgres/income_create_repository_integration_test.go
[expense-pg]: ../../apps/backend/internal/ledger/adapter/postgres/expense_create_repository_integration_test.go
[transfer-pg]: ../../apps/backend/internal/ledger/adapter/postgres/transfer_repository_integration_test.go
[https]: ../../apps/backend/test/account_lifecycle_https_check.py
[browser]: ../../apps/frontend/test/e2e/account-lifecycle-fixture.ts
[lifecycle-ui]: ../../apps/frontend/test/account-lifecycle.test.tsx
[management-tests]: ../../apps/frontend/features/accounts/api/management.test.ts
[options-tests]: ../../apps/frontend/test/retained-option-snapshots.test.tsx
[transfer-ui]: ../../apps/frontend/features/transactions/edit/transfer-edit.test.tsx
[admission-tests]: ../../apps/frontend/test/account-balance-admission.test.tsx
[schema-tests]: ../../apps/backend/internal/ledger/adapter/http/contracts/account_lifecycle_schema_test.go
[validator-check]: ../../apps/backend/test/account_lifecycle_contract_check.mjs
[migration-tests]: ../../apps/backend/internal/platform/migrations/runner_integration_test.go
