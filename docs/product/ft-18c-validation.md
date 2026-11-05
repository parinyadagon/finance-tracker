# ผลตรวจรับทางเทคนิค FT-18C

วันที่สรุป 5 พฤศจิกายน 2026 สำหรับ [FT-18C / PAR-238](https://linear.app/parinyadagon/issue/PAR-238) และ parent [FT-18 / PAR-133](https://linear.app/parinyadagon/issue/PAR-133) บน branch `codex/ft18c-fresh-validation` ฐาน main `7a478bb7b363107ee67533664657548a075b71cb`

Technical validation ของ 14 Test cases และ AC-01 ถึง AC-04 ผ่านตามขอบเขตที่รันจริงแล้ว ส่งตรวจเป็น In Review พร้อม [PR #66](https://github.com/parinyadagon/finance-tracker/pull/66) เข้า main รายละเอียด delivery commit, CI ล่าสุด และสถานะ AC-05 ติดตามใน PAR-238 ส่วน AC-06 owner acceptance ของผลรวมยังรอเจ้าของ การสั่งเริ่มช่วงงานและผล agent หรือ CI ไม่แทนคำยืนยันนั้น ไม่มี merge หรือปิด C กับ parent ในรอบส่งตรวจนี้

## ขอบเขตที่ส่งมอบ

งานนี้เพิ่ม PostgreSQL tests หกไฟล์และปรับ browser tests เจ็ดไฟล์ เพื่อเติมช่องว่างจาก implementation A/B ที่อยู่ใน main แล้ว ใช้ fixture, lock barriers, runtime binder และ literal money oracle เดิม ไม่เปลี่ยน production source, API contract, migrations, Signup policy หรือ Undo 10 วินาที Contracts 86 artifacts ผ่านการตรวจ drift และไม่มี generated output ที่ต้องเปลี่ยน

เอกสารนี้เป็นสรุปผลส่งตรวจ ส่วน expected results, requirement IDs และ assertions รายข้ออยู่ใน [coverage matrix](ft-18c-coverage-matrix.md) โดยยึด [PRD](prd-thai.md) เป็น source of truth รายละเอียดการรันและ source provenance แยกไว้ดังนี้

- [แผนหกช่วง](ft-18c-validation-plan.md) ระบุขอบเขตและเงื่อนไขจบแต่ละช่วง
- [Runtime baseline และ recovery](ft-18c-runtime-baseline.md) ระบุการจัดการ fixture เดิมและข้อมูลที่ต้องรักษา
- [PostgreSQL validation](ft-18c-postgres-validation.md) ระบุ schedules, faults, literals และผลช่วง 3
- [Browser proof และผลตรวจรวม](ft-18c-browser-proof-source.md) ระบุ source readiness ช่วง 4 กับ full checks, actual groups, recovery และหลักฐานช่วง 5

## ผล checks และ source ที่รองรับ

| การตรวจ | ผลและข้อจำกัด |
|---|---|
| Focused PostgreSQL ช่วง 3 | PASS 126 test/subtest entries จาก 25 top-level tests, fail 0 และ skip 0 พร้อม observed lock waits, rollback และ isolated schema cleanup |
| Full `bash infra/app.sh check --database` วันที่ 3 พฤศจิกายน | PASS exit 0, Go 22 packages และ 7 packages ไม่มี test files, contracts 86 artifacts, Frontend static 175 และ runtime 3,432 รวม 3,607 tests ใน 119 files พร้อม lint, typecheck และ standalone production build |
| Test changes หลัง full checks | Full checks รันก่อนแก้ test harness ภายหลัง Production input hash คงเดิม ใช้ affected focused 20 tests, lint, typed deprecation lint, typecheck, causal probes และ actual groups ที่ได้รับผลแทน ไม่อ้างว่า full suite รันซ้ำบน final test hashes |
| Preview และ verified HTTPS smoke | PASS source/image binding หลัง API rebuild และ TLS chain/hostname, Web/assets/API/readiness/routing รวม smoke หลัง browser วันที่ 4 พฤศจิกายน |
| Data preservation | PASS Dev 349 และ Preview 2,185 financial rows มี exact hashes ตรง baseline ส่วน Preview expired claims 324 รายการมีจำนวนเท่าเดิม Known fixture owners 13 รายและ resources เจ็ดตารางเป็น 0 ไม่มี isolated schemas หรือ headless processes ค้าง Services สี่ชุดกับ volumes สี่ชุดมี identities เดิม |
| CI | เปิด PR แล้วและ remote CI อยู่ระหว่างรอผล ณ snapshot ส่งตรวจ ผลของ exact head ติดตามใน PR และ PAR-238 แยกจาก local checks Runtime CI เป็น PAUSED ตาม configuration เดิม ไม่มีการเปิด runtime jobs เพื่อแทนผล local |

Production input SHA-256 คือ `8ea5bd133b0b92cfcb21665657d068f0a647ab012d7e714c88d7c4fb45ecc86d` Final fixture hash คือ `364388fffb8ce18d8f0c1c4b08c5dad5cbbfc916af77be290b369a5e41c42c38` และ C journeys hash คือ `5b71557ad888eb9046b39b7b42d73c1300cb59476e7f8caefc58bc9b2a16999b` Manifest ของ source ทั้ง 13 ไฟล์อยู่ในหลักฐานช่วง 5

Hashes ของ Frontend ข้างต้นเป็น captured Windows working-tree bytes ที่ใช้รันจริง Git normalize CRLF เป็น LF เมื่อ stage ทั้งเจ็ดไฟล์ จึงมี blob hashes ต่างออกไป แต่ตรวจ bytes หลังแปลงเฉพาะ line endings แล้วตรงทุกไฟล์ ไม่มี source logic เปลี่ยน Fixture ใน Git มี SHA-256 `739876770d95a72418ee076638da9b8ebf2fe06cc8475d1b7387ca8d3cd026d1` และ C journeys มี `3a2dbe9a3b6060fa3f3da17f9a733ec098e2b34b0e7c12ce9010691ed9c19e26` Mapping ครบ 13 ไฟล์แนบผลส่งตรวจช่วง 6 ใน PAR-238 ส่วน Go หกไฟล์มี bytes ตรง captured hashes เดิม

Actual browser ผ่านสี่ named groups จาก targeted runs แยกกัน ไม่ใช่ผล green ของคำสั่ง full-suite ครั้งเดียว

| กลุ่ม | Run และผลที่ตรวจแล้ว |
|---|---|
| B lifecycle regression | `7cbb88b2-79cb-4d81-b3f5-220bb7d6f146`, targeted exit 0, 45 receipts รวม cleanup ใช้ fixture hash ข้างต้นและ C journeys `6e2d9096…` ซึ่งไม่ได้เรียก C functions |
| C archived history | `2476b809-d2cc-4e2f-b28f-c04e6bb21b6d`, 12 receipts รวม cleanup ผ่านบน C journeys `1be151e2…` Wrapper ที่รัน history ร่วม recovery เป็น exit 1 เพราะ recovery ถัดไปล้ม ผล history เองผ่านและ paths ไม่เปลี่ยนภายหลังตาม scoped review |
| C recovery | `2fde289d-e32a-4e22-b1a0-f0ec3c8febe5`, targeted exit 0, 13 receipts รวม cleanup ผ่านบน C journeys `6e2d9096…` |
| C genuine ownership | `00ad0ddc-f9d8-422e-9645-978fda6cb990` และ `27ab7e76-b1dd-44a8-a46d-5525fde17f64`, targeted exit 0, สอง receipts ต่อ owner รวม cleanup ผ่านบน final source ตรวจทั้งสอง directions |

Hash เต็มและ exact-diff scoped reuse อยู่ในรายงานช่วง 5 การแก้สุดท้ายของ C journeys เปลี่ยน alert locator เฉพาะ ownership ให้ค้นใต้ `main` ไม่เปลี่ยนสาม successful paths อื่น ผลรอบล้มยังเก็บเป็น FAILED ไม่เปลี่ยนผลจากการ retry หรือจาก receipts บางส่วน

## ผลราย Test case

| TC | ผล | หลักฐานและขอบเขต |
|---|---|---|
| TC-01 Lifecycle success | PASS | Native PostgreSQL กับ B actual API/UI ตรวจ state/version และ financial invariance |
| TC-02 Confirmation/fresh balance | PASS | Native fresh snapshot/cutoff กับ B signed warnings และ reconfirm หลัง balance เปลี่ยน |
| TC-03 Last active | PASS | Native observed lock schedules ครบสามคู่ และ C serial two-context guards แยกจาก actual lock overlap |
| TC-04 Permanent usage | PASS | Native Income, Expense, Transfer สอง roles และ Adjustment บวก/ลบ ครบ applicable move/delete/purge กับ opening/date/Delete guards |
| TC-05 Name collision | PASS | Native normalized name races กับ B rename recovery ไม่มีข้ออ้างเพิ่มว่า browser ตรวจ NFC case |
| TC-06 Ownership/conflict | PASS | Native ownership, B draft/latest-state และ C genuine foreign/missing API/UI สอง directions โดย protected state คงเดิม |
| TC-07 Writer/lifecycle races | PASS | Controlled PostgreSQL winner schedules, whole-state และ actual C loss/recovery ตามชั้นที่ matrix ระบุ |
| TC-08 Rollback/replay | PASS | Native write/snapshot/commit faults, B unknown outcome/retained intents และ C original key/body/receipt replay |
| TC-09 Active-only forms | PASS | B stale Income กับ C Expense, Transfer สอง roles, Reconciliation, preference/raw draft/deep links |
| TC-10 Archived history/edit | PASS | C six directed conversions, current original archived sets และ Transfer role changes |
| TC-11 Delete/Undo/Adjustment | PASS | C archived references ทั้งสี่ประเภท กับ reason-only edit และ immutable Adjustment tuple |
| TC-12 Totals/read admission | PASS | Native single-AsOf, B totals/failed Dashboard read และ C mixed-AsOf/Accounts hiding+retry |
| TC-13 Session/presentation | PASS | B session/provider/revision/keyboard/focus กับ 320/390/768/1024/1440 ทั้ง light/dark เปิดตรวจ screenshots 11 ภาพ |
| TC-14 Contracts/regression | PASS | Full check scopes, generated drift, runtime grants/readiness/TLS ตามรายงาน CI runtime ยัง PAUSED |

## เกณฑ์ตรวจรับและสิ่งที่รอ

| AC | สถานะ | หลักฐานหรือเงื่อนไขที่เหลือ |
|---|---|---|
| AC-01 Matrix | PASS | ครบ 14 TC/6 AC พร้อม expected/actual และหลักฐานแยกชั้น |
| AC-02 Full-stack | PASS | A/B Done และผล fresh technical ครบตาม matrix พร้อม final preservation |
| AC-03 Checks/limitations | PASS | แยก source, controlled, actual และ CI ตาม revision กับข้อจำกัดจริง |
| AC-04 Evidence delivery | PASS | Phase 2–5 attachments ดาวน์โหลดกลับตรวจแล้ว รายละเอียด archive ช่วง 5 ด้านล่าง |
| AC-05 PR/docs/parent | ติดตามใน PAR-238 | อัปเดตเมื่อ commit/push/PR และ Linear readback ครบ ไม่ใช้เอกสาร local แทนการส่งตรวจ |
| AC-06 Owner acceptance | PENDING | เจ้าของยืนยันผลรวม FT-18 พร้อม scope/limitations จริง แล้วบันทึก C และ parent การอนุญาต merge เป็นอีกเงื่อนไขหนึ่ง |

Independent reviewers แยกจากผู้เขียนใช้ `gpt-6.1-sol` เหมือนกันตาม AGENTS จึงไม่มี model diversity ผล agent และ CI ไม่ปิด owner gate อัตโนมัติ

## หลักฐานที่แนบและข้อจำกัด

Resources ของ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) มี **FT-18C phase 5 full-stack validation and recovery evidence** ไฟล์ `par-238-phase5-validation-20261104.zip` ขนาด 1,823,448 bytes รวม 200 files/199 manifest entries ดาวน์โหลดกลับ HTTP 200 ตรวจ ZIP CRC, ขนาด และ SHA-256 ทุก entry แล้ว ZIP SHA-256 คือ `004c1cb94c469c63dbc088566793debd0361b163cafd7418c48ed969e458109d` รายชื่อไฟล์สนับสนุนแต่ละผลอยู่ในรายงานช่วง 5 และ manifest ภายใน archive หลักฐานรันอยู่ ignored artifacts และ attachments เท่านั้น ไม่ commit ลง repository

การรัน local ใช้ Windows และ Chromium emulation ไม่แทน Linux runtime behavior, Go race detector, Safari, อุปกรณ์จริง, assistive technology หรือ full WCAG ผล B มี unexpected console/framework errors เป็น 0 และ expected controlled-network messages 18 รายการ ไม่อ้างผล console แบบเดียวกันกับ C ที่ไม่ได้เก็บ metric นั้น

Controlled SQL mixed corpus และการยืด retention เฉพาะ synthetic tombstone ไม่ใช่ public API ยอมรับ invalid dates หรือเปลี่ยน Undo 10 วินาที Source faults/held responses แยกจาก genuine backend commits ผล failed runs กับ recovery ถูกเก็บตามจริง รวม B2 ที่ cleanup ก่อน reviewer GO รอบใหม่และได้รับ post-execution audit ภายหลัง ไม่อ้างว่า B2 ผ่าน prospective review
