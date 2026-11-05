# แผนตรวจรับ FT-18C จาก main

วันที่วางแผน 29 ตุลาคม 2026 สำหรับ [FT-18C / PAR-238](https://linear.app/parinyadagon/issue/PAR-238) และ parent [FT-18 / PAR-133](https://linear.app/parinyadagon/issue/PAR-133)

ช่วง 1 เสร็จตาม [coverage matrix](ft-18c-coverage-matrix.md) ช่วง 2 เสร็จวันที่ 2 พฤศจิกายน 2026 ตาม [runtime baseline และ fixture recovery](ft-18c-runtime-baseline.md) ช่วง 3 เสร็จตาม [ผล focused PostgreSQL](ft-18c-postgres-validation.md) และช่วง 4 เสร็จวันที่ 3 พฤศจิกายน 2026 ตาม [browser proof source และ focused readiness](ft-18c-browser-proof-source.md) ช่วง 5 เสร็จวันที่ 4 พฤศจิกายน 2026 ตามผล actual และหลักฐานที่ดาวน์โหลดกลับตรวจแล้ว ส่วนช่วง 6 ยังไม่เริ่ม ผลที่ผ่านแต่ละชั้นไม่แทน owner acceptance หรือคำอนุญาต merge

## กำหนดฐานและขอบเขต

ใช้ `main` ที่ตรวจไว้ตอนวางแผนเป็นฐาน คือ `7a478bb7b363107ee67533664657548a075b71cb` ซึ่งรวม FT-18A และ FT-18B แล้ว เมื่อเริ่มงานให้อ่านสถานะ repository และ Linear ล่าสุดอีกครั้ง หาก main เปลี่ยนให้ตรวจผลกระทบก่อนเลือกฐาน

ทำงานใน worktree ใหม่ `ft18c-fresh-validation` บน branch `codex/ft18c-fresh-validation` ที่สร้างในช่วง 1 เก็บ branch C เดิม `codex/ft18c-account-lifecycle-validation` ไว้อ้างอิง และเลือกใช้ tests หรือ assertions จากเดิมเฉพาะส่วนที่ปิดช่องว่างได้จริงตามรายการใน matrix

เป้าหมายคือส่งตรวจผลรวม Account lifecycle ให้ครบ 14 Test cases และ 6 acceptance criteria ของ PAR-238 โดยยึด [PRD](prd-thai.md) เป็น source of truth ครอบคลุม ACC-05, ACC-07 ถึง ACC-17 และ CON, VAL, TXN กับ Dashboard ที่เกี่ยวข้อง ใช้ tests ของ A และ B เป็นฐาน แล้วเติมเฉพาะหลักฐานที่ขาด ส่งเป็น PR เดียวพร้อม atomic commits ตาม logical change

Category lifecycle ของ FT-19, monthly Dashboard ของ FT-20, Budget, Reports เต็มรูปแบบ และ production deployment อยู่นอกขอบเขต หากพบ defect ให้บันทึก scenario, severity และผลกระทบก่อนกำหนดงานแก้ ไม่เปลี่ยน business rules เพื่อให้ tests ผ่าน

## ดำเนินการตามช่วงงาน

ช่วง 1 ถึง 5 เสร็จแล้วตามเอกสารที่เชื่อมไว้ ช่วง 6 ส่งตรวจวันที่ 5 พฤศจิกายน 2026 พร้อม [PR #66](https://github.com/parinyadagon/finance-tracker/pull/66) และ C เป็น In Review ผล CI/final delivery ล่าสุดติดตามใน PAR-238 ส่วน owner acceptance และ merge ยังรอ ช่วง 4 เป็น source/focused readiness ส่วน actual browser execution อยู่ช่วง 5 การติ๊กช่วงงานไม่แทนผลผ่านของ Test cases หรือ acceptance criteria รวมใน Linear

| ช่วง | งาน | เงื่อนไขจบช่วง |
|---|---|---|
| 1 | ทำ coverage matrix เทียบ 14 TC และ 6 AC กับ source tests และหลักฐาน A กับ B | ทุกข้อมี requirement, expected result, วิธีตรวจ, หลักฐานเดิม, ข้อจำกัด และช่องว่างที่ต้องเติม |
| 2 | ตรวจ runtime และ fixture ที่ค้างจาก C เดิม กำหนดผู้ควบคุม infrastructure คนเดียว | ทราบ source ของ runtime และมีหลักฐานว่า fixture ที่ค้างถูกจัดการโดยไม่เปลี่ยนข้อมูลอื่น |
| 3 | เติม PostgreSQL tests โดยใช้ fixture และ barrier เดิม | Focused tests ผ่านพร้อมผล state, lock หรือ rollback ตาม scenario |
| 4 | เติม browser proof source เป็น scenario ที่ตรวจและวิเคราะห์แยกได้ | Source มี setup, expected result, assertions, failure/cleanup report และผ่าน focused readiness; actual browser รันช่วง 5 |
| 5 | รัน checks รวมและ actual HTTPS กับ browser บน revision พร้อมส่งตรวจ | ผลครบตาม matrix และแยกผ่าน ไม่ผ่าน ข้าม และยังไม่ได้รันอย่างชัดเจน |
| 6 | ทำ validation document, แนบหลักฐาน, เปิด PR และอัปเดต Linear | งานพร้อมส่ง In Review พร้อม owner acceptance ที่ยังรอ โดยไม่ merge หรือปิดงานเอง |

### ช่วง 1 สรุป coverage ก่อนเพิ่ม tests

- [x] อ่าน description, comments, parent และ dependencies ล่าสุดของ PAR-238 ก่อนเริ่ม implement แล้วบันทึกขอบเขตใน Linear ตาม [AGENTS.md](../../AGENTS.md)
- [x] ทำ matrix รายข้อ โดยแยก source coverage, controlled tests, actual PostgreSQL, actual HTTPS, browser และ owner acceptance
- [x] ตรวจ source และหลักฐานเดิมจาก [FT-18A validation](ft-18a-validation.md) กับ [FT-18B validation](ft-18b-validation.md) ไม่ใช้ชื่อ test หรือ checklist เดิมแทนการตรวจ assertion
- [x] ระบุสิ่งที่ใช้ต่อได้ สิ่งที่ต้องรันใหม่ และช่องว่างที่ต้องเติม โดยไม่อ้างผลของ revision เดิมว่าเป็นผลรันใหม่
- [x] กำหนดรายการ source tests และ assertions ที่จะนำจาก C เดิมมาใช้ก่อนแก้ไฟล์

### ช่วง 2 จัดการ runtime และ fixture เดิม

- [x] อ่านสถานะ campaign เดิมและ journal ล่าสุดก่อนแตะ runtime หรือข้อมูล ไม่ถือว่าบันทึกเก่ายืนยันสภาพ process หรือฐานข้อมูลปัจจุบัน
- [x] ตรวจ browser, process และ pending writes ของรอบที่ค้าง แล้วใช้ guarded recovery เฉพาะ identities และ writes ที่ยืนยันได้
- [x] ยืนยัน cleanup และข้อมูลนอก fixture พร้อมรักษาหลักฐานรอบล้มเหลวเดิม หากยืนยัน ownership หรือ pending writes ไม่ได้ ให้ระงับ cleanup และการรันที่อาจปนข้อมูล
- [x] กำหนดผู้ควบคุม infrastructure คนเดียว ห้ามรัน lifecycle checks ที่เปลี่ยน services พร้อมกับ Preview หรือ browser

ผล ณ จบช่วง 2 คือ fixture owners 3 รายและ financial rows 92 แถวถูก cleanup แล้ว resources นอก fixture สี่ตารางรวม 2,509 แถวกับ original artifacts ไม่เปลี่ยน PostgreSQL Dev/Preview รันอยู่ ส่วน API/Web/Caddy หยุด รายละเอียดและ attachment ที่ตรวจดาวน์โหลดกลับแล้วอยู่ใน runtime baseline สถานะ runtime วันที่ 3 พฤศจิกายนดูรายงานช่วง 3

### ช่วง 3 เติม PostgreSQL tests ตามช่องว่าง

รายการต่อไปนี้เป็นสิ่งที่ต้องเทียบกับ matrix ก่อนเพิ่ม ไม่ใช่ข้ออ้างว่า implementation ผิดหรือ tests ยังไม่มีทั้งหมด

- [x] ตรวจ permanent usage หลัง move, soft-delete และ purge ให้ครบ Expense, Transfer ทั้งสองขา และ Adjustment บวกกับลบ โดยรักษา opening balance และ tracking date guards
- [x] ตรวจ first-transaction races และลำดับผู้ชนะที่ source เดิมยังไม่ครอบคลุม รวม Archive กับ Delete ตาม scope ของ issue
- [x] ตรวจ rollback ของ write, snapshot และ commit สำหรับ lifecycle commands ที่เกี่ยวข้องก่อนเพิ่มกรณีที่ขาด
- [x] ใช้ database barriers และ observed lock waits สำหรับ concurrency ไม่ใช้เพียง sleep หรือการส่งคำสั่งพร้อมกันเป็นหลักฐาน
- [x] ตรวจ expected balances แยกจาก production calculator พร้อม state, version และ rows ที่ต้องไม่เปลี่ยนตาม scenario
- [x] รัน focused tests ของส่วนที่แก้ให้ผ่านก่อนตรวจรวม

ผลรอบสุดท้ายผ่าน 126 test/subtest entries จาก 25 top-level tests ไม่มี fail/skip พร้อม gofmt, go vet, exact public-data preservation และ schema cleanup รายละเอียด tested source กับ attachment ที่ดาวน์โหลดกลับตรวจแล้วอยู่ใน [ผลช่วง 3](ft-18c-postgres-validation.md) ผลนี้ไม่แทน actual HTTPS/browser หรือ full checks ช่วง 4–5

### ช่วง 4 เติม browser proof ที่จำเป็น

- [x] เพิ่ม actual cross-owner API และ browser proof ตามข้อกำหนด โดยตรวจว่าไม่เผย foreign state
- [x] เพิ่ม assertions ของ Accounts read failure ว่ายอดเก่าไม่ค้าง และ retry สำเร็จแล้วกลับพร้อมใช้งาน
- [x] ตรวจ coverage ของ historical conversions และ original archived-reference set ในงานเดิมก่อนเพิ่ม tests
- [x] รักษา regression ของ retained retry intents, history, Delete และ Undo ทั้งสี่ประเภท, Adjustment reason-only, Dashboard totals, session, stale reads, keyboard และ responsive UI ตาม matrix
- [x] ใช้ driver, runtime binder และ literal oracle เดิม แยก scenario ที่เป็นอิสระ แต่รักษา state ต่อเนื่องเมื่อเป็นพฤติกรรมที่ต้องพิสูจน์จริง
- [x] ให้แต่ละ scenario บันทึกขั้นตอนที่ล้ม expected result, actual result และผล cleanup ห้าม auto-retry เพื่อซ่อน failure

Source เจ็ดไฟล์พร้อม B เดิมหนึ่ง test กับ C ใหม่สามกลุ่มผ่าน focused Vitest 26 tests, scoped lint, typed deprecation lint, typecheck และ Playwright discovery รายละเอียด controlled fixtures, signup budget และข้อจำกัดอยู่ใน [รายงานช่วง 4](ft-18c-browser-proof-source.md) ยังไม่อ้างว่า browser scenarios ผ่านหรือ cleanup runtime สำเร็จจนรันจริงในช่วง 5

### ช่วง 5 ตรวจรวมบน source พร้อมส่งตรวจ

- [x] ตรวจ revision และ source ที่ใช้สร้าง runtime ก่อนเริ่มรอบส่งตรวจ
- [x] ตรวจ signup configuration และ remaining quota ให้รองรับห้า identities ของ B+C ครบชุดก่อนเริ่ม ไม่เปลี่ยนหรือ reset product limit และไม่ auto-retry Sign Up
- [x] ส่งมอบ Compose ownership จาก checkout เดิมอย่างชัดเจนก่อนใช้ lifecycle commands ของ fresh checkout รักษา volumes และ configuration เดิม ไม่ข้าม ownership guard
- [x] รัน `bash infra/app.sh check --database` ให้จบก่อน Preview และ browser ตาม [คู่มือ infrastructure](../../infra/README.md)
- [x] Capture source ด้วย runtime binder เดิมก่อน `bash infra/app.sh preview` แล้วตรวจ source และ image binding หลัง build
- [x] รัน `bash infra/app.sh smoke --mode preview` เพื่อยืนยัน HTTPS และ routing แยกจาก browser emulation
- [x] รัน browser scenarios และ regression ที่ matrix กำหนด พร้อมตรวจ cleanup กับข้อมูลนอก fixture
- [x] หาก source เปลี่ยน ให้ประเมินผลกระทบ ตรวจ binding ใหม่ และรัน checks กับ proof ที่ได้รับผลซ้ำ ไม่ใช้หลักฐานเก่าข้าม revision โดยไม่ระบุขอบเขต
- [x] รายงาน CI ที่พัก runtime tests เป็น PAUSED หรือ NOT RUN ตามจริง และแยก Chromium viewport จาก Safari กับอุปกรณ์จริง

สถานะระหว่างทำวันที่ 4 พฤศจิกายน 2026 คือ full checks, bound Preview, verified HTTPS smoke, B regression พร้อม cleanup และ C archived history พร้อม cleanup ผ่านแล้ว C recovery และ genuine cross-owner ผ่านครบโดยใช้ quota เดิม ผลรอบล้มและการแก้ test harness บันทึกใน [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) หลักฐานช่วง 5 แนบและดาวน์โหลดกลับตรวจ 200 files/199 manifest entries ครบแล้ว รายละเอียดและ source provenance อยู่ในรายงานช่วง 5 ส่วน fresh remote CI เป็น NOT RUN และ runtime CI ตาม configuration เป็น PAUSED ไม่ใช้ผล local แทน CI

ใช้ focused commands จาก source tests และ [Frontend README](../../apps/frontend/README.md) ระหว่างแก้ ไม่รัน full checks ซ้ำทุกครั้งที่แก้ assertion โดยไม่มีผลกระทบรองรับ สร้าง contracts ใหม่เฉพาะเมื่อ contract เปลี่ยน และตรวจ drift ตาม check scope จริง

### ช่วง 6 ส่งตรวจและตรวจรับผลรวม

- [x] เพิ่ม [validation document ของ C](ft-18c-validation.md) และอัปเดต [documentation index](../README.md) พร้อมผลราย TC และ AC
- [x] เก็บ logs, reports, screenshots, receipts และ archives ใน `.audit/` หรือ ignored output ตาม AGENTS.md ไม่ commit หลักฐานการรัน
- [x] คัดและ redact หลักฐาน แนบ Linear หรือ PR แล้วเปิดหรือดาวน์โหลดกลับตรวจ ก่อนอ้างว่าส่งหลักฐานครบ
- [x] ตรวจ source diff, relative links และ staged files ให้มีเฉพาะงานนี้ แล้วสร้าง atomic commits และเปิด PR เข้า main
- [x] ให้ reviewer แยกจากผู้แก้ตรวจ coverage และ regression โดยใช้ `gpt-6.1-sol` ตามกติกา repository และรายงานว่าใช้โมเดลเดียวกัน
- [x] อัปเดต PAR-238 เป็น In Review พร้อม PR, branch, commit และผล checks ติ๊กเฉพาะ Test cases และเกณฑ์ที่มีหลักฐานผ่านจริง
- [x] อัปเดตเฉพาะรายการของ C ใน parent โดยยังไม่ติ๊ก owner acceptance หรือปิด parent จากผล agent และ CI
- [ ] รอคำยืนยัน owner acceptance ของผลรวม และคำอนุญาต merge ตามขอบเขตจริงก่อนดำเนินการขั้นนั้น

## จำกัดการขยายเครื่องมือ

- ไม่สร้าง acceptance compiler หรือ catalog 106 slots ชุดใหม่ จำนวน slots ของ C เดิมไม่แทนข้อกำหนด 14 TC และ 6 AC
- ใช้ assertions และ fixtures เฉพาะงาน เพิ่ม helper เมื่อมีการใช้ซ้ำที่จำเป็นจริง
- ไม่เปลี่ยน product Undo 10 วินาที หรือกติกาการรอและ retry ของ product เพื่อให้ tests ผ่าน
- เมื่องานล้ม ให้ระบุ scenario, expected result, actual result และสาเหตุก่อน retry ไม่เริ่ม campaign ทั้งชุดซ้ำโดยไม่มีข้อมูลเพิ่ม
- หาก scope เปลี่ยนหรือพบ blocker ให้บันทึกใน Linear พร้อมสิ่งที่ทำแล้ว สิ่งที่เหลือ และหลักฐาน ไม่อ้างผลสำเร็จจากการสร้าง checklist

## แหล่งอ้างอิง

- [Account lifecycle workflow](workflows/05-account-lifecycle/README.md)
- [Transfer workflow](workflows/08-transfer/README.md)
- [Reconciliation workflow](workflows/11-reconciliation/README.md)
- [Idempotency และ concurrency](../architecture/diagrams/15-idempotency-concurrency/README.md)
- [Backend README](../../apps/backend/README.md)
- [Frontend README](../../apps/frontend/README.md)
- [PostgreSQL lifecycle tests เดิม](../../apps/backend/internal/ledger/adapter/postgres/account_lifecycle_repository_integration_test.go)
- [Browser lifecycle fixture เดิม](../../apps/frontend/test/e2e/account-lifecycle-fixture.ts)
- [Runtime binder เดิม](../../apps/frontend/tools/account-lifecycle-runtime.mjs)
