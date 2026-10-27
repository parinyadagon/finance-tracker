# FT-18B Account lifecycle UI validation

[PAR-237](https://linear.app/parinyadagon/issue/PAR-237) ใช้ Backend contracts ของ [FT-18A](ft-18a-validation.md) สำหรับหน้า Accounts และ Dashboard ปัจจุบัน ส่วน owner acceptance ผลรวมยังอยู่ FT-18C และ parent PAR-133 งานนี้หยุดก่อน merge

## Implementation และขอบเขต

- Accounts ใช้ management snapshot เดียว `{asOf,accounts}` แยกบัญชีที่ใช้งานและบัญชีที่เก็บไว้ พร้อม Archive, Unarchive, Delete และ archived metadata editor
- `useAccountsWorkspace` ถือ RHF, draft หลัก, draft เปลี่ยนชื่อสำหรับ collision, displayed dialog, synchronous command lock, error mapping, recovery และ focus ส่วน Views รับ props
- Archive แสดงยอดที่ยืนยันรวมยอดติดลบ เมื่อยอดหรือ version เปลี่ยนต้องอ่านและตัดสินใจใหม่ Delete ไม่เปลี่ยนเป็น Archive อัตโนมัติ
- Unknown outcome และ editor 404 เก็บ draft การอ่านครั้งแรกที่ตรวจพบ external change จะ invalidate shared revision หนึ่งครั้ง แล้วรอ admitted read หลัง fence ก่อนใช้ข้อมูลล่าสุด การอ่านล้มเหลวหรือถูก supersede ยังไม่อนุญาต mutation ใหม่
- Single-account success เป็น acknowledgment การแสดงกลุ่มและยอดรอ complete management read จึงไม่มี saved-account overlay ที่รวมยอดต่างเวลา
- Dashboard รวม archived ด้วย `BigInt` จาก snapshot เดียว Loading/failed ไม่แสดงยอดเก่าเป็นข้อมูลพร้อมใช้ Active-only reads ของ Onboarding, preferences, ฟอร์มใหม่และ Reconciliation คงเดิม
- Generated managed account เป็น flat TypeScript interface ที่สอดคล้องกับ JSON และ validator ส่วน safe conflict projection คง archived, asOf, reason และ currentVersion โดยตัด extras

ไม่มี dependency, API endpoint, migration, monthly Dashboard, Budget, Reports หรือ Category lifecycle เพิ่มในงานนี้ Retained transaction providers และ lifetime ใต้ authenticated layout คงเดิม

## ผลตรวจรอบส่งตรวจ

หลักฐานอยู่ใน Resources ของ [PAR-237](https://linear.app/parinyadagon/issue/PAR-237) ชื่อ **FT-18B validation v2 (paths redacted)** (`par-237-validation-20261026-v2.zip`, 177 files) ดาวน์โหลดกลับตรวจ SHA-256 `35c054f4be3f19715dc4fae0e595592ef21b1124975c5021227a9019e237d31e` และทุก entry ใน manifest ตรงกันแล้ว ไม่ commit หลักฐานการรัน

Actual run `f540f500-1e75-42b9-b3fa-720addee94d7` ผ่าน 1 spec, 46 receipts, 10 viewport/theme combinations และ cleanup หลังปิด page บน source commit `f0c74bca06bd4e995e22dcfad7cf736ab2cc754f` Production-input hash `8ea5bd133b0b92cfcb21665657d068f0a647ab012d7e714c88d7c4fb45ecc86d` ตรงกับก่อน build และ container/image IDs ตรงก่อน/หลังรัน

| การตรวจ | ผลและขอบเขต |
|---|---|
| Full `bash infra/app.sh check --database` | ผ่าน exit 0 บน `08edcbb91`; Go/PostgreSQL, contracts 86 artifacts, lint/typecheck, static 175 tests/4 files, runtime 3,424 tests/114 files และ Next.js production/standalone build |
| Test-only changes หลัง full check | Production-input hash ไม่เปลี่ยน ทุก driver delta ผ่าน scoped ESLint/typecheck และรอบ actual ล่าสุดข้างต้น ไม่อ้างว่าได้รัน full suite บนทุก test-only commit |
| Bounded-await regression | ก่อนแก้ cleanup เป็น false เมื่อควร true; หลังแก้ผ่าน 2 tests อีก 1 file แยกจาก full runtime count มี deadline/reject paths ก่อน suite timeout |
| Official Preview และ smoke | ผ่าน API/Web build, Compose worktree/config/database binding และ TLS chain/hostname, Web/assets/API/routing; browser ใช้ ignoreHTTPSErrors จึงอ้าง TLS verification จาก smoke แยกต่างหาก |
| Browser/keyboard/visual | Chromium, worker 1, retries 0; widths 320/390/768/1024/1440, light/dark; coordinator เปิดดู PNG ทั้ง 11 ภาพของรอบที่ผ่าน ไม่มี blank/framework overlay หรือ critical clipping |
| Browser health | pageerror 0, console errors นอก allowlist 0; มี expected network-resource messages 18 ไม่อ้างว่า console errors ทั้งหมดเป็นศูนย์ |
| Isolation/cleanup | ปิด page ก่อน cleanup จริง แล้วลบเฉพาะ synthetic owner ตาม namespace/planned writes/snapshot guard; whole-run nonfixture financial fingerprint เท่ากัน |
| Independent review | Correctness, no-comments, repair และ bounded-wait safety reviews โดย reviewer แยก ใช้ gpt-6.1-sol เหมือนกันตาม AGENTS จึงไม่มี model diversity |

Local Preview ใช้ Sign Up attempt budget 100 ชั่วคราวเพื่อรัน unique fixtures ซ้ำ ไม่เปลี่ยน repository/production configuration และไม่ได้ตรวจ Auth rate-limit behavior ใน B Trace/video/automatic screenshots ปิดก่อน auth; ไม่แนบ private journals, env, raw Linear snapshots หรือ signed URLs

## Test cases ของ PAR-237

หลักฐานชื่อไฟล์ด้านล่างอยู่ภายใน archive ใน Resources ไม่ใช่ local links `browser/f540f500-1e75-42b9-b3fa-720addee94d7/report.json` มี scenario/proofKind/facts รายข้อ ส่วน source checks อยู่ `checks/` และ review อยู่ `coordination/`

| TC | ผล | หลักฐานที่ตรวจจริง |
|---|---|---|
| 1 กลุ่ม/status/actions | ผ่าน | `TC1.groups-lifecycle` UI Archive/Unarchive 200, Delete 204 และ complete management snapshot/literal oracle |
| 2 ศูนย์/บวก/ลบ/fresh balance | ผ่าน | `TC2.fresh-balance` ธุรกรรมจริงเพิ่ม 1000 เป็น 1500 ที่ version 1, Archive 409 balance_changed แล้ว explicit reconfirm; zero/negative warnings และ TC14 images |
| 3 last-active/used/collision | ผ่าน | `TC3.last-active`, `TC3.collision-rename-parked-draft` guards 422, metadata-only rename, primary draft เดิมและ explicit Unarchive |
| 4 pending/cancel/focus | ผ่าน | `TC4.pending-focus` forwarded commit 200, native double event ส่งหนึ่ง request, Escape/cancel blocked; focus กลับ heading เมื่อ card ย้ายกลุ่ม |
| 5 validation/version/draft | ผ่าน | `TC5.version-validation-draft` สอง contexts, stale 409, raw draft ไม่หาย, explicit load และ invalid-field focus |
| 6 external Archive/Delete | ผ่าน | `TC6.external-lifecycle` อีก context ส่ง Archive 200/Delete 204 จริง; archived/absent ต่างกันและ draft คงอยู่ |
| 7 unknown/protocol/session | ผ่าน | `TC7.committed-response-loss` actual commit แล้ว abort delivery; malformed/read-failure เป็น controlled-network; `TC7.late-session` real Logout 204/GET session 401 และ held late response โดย controlled native browser trigger ขณะ modal inert ไม่อ้าง pointer bypass |
| 8 generated adapters/privacy | ผ่าน | Flat fixture/generated runtime validators, transport/error projection tests และ full Go ownership tests; `TC8.actual-generated-contracts` actual flat management/lifecycle/204 ไม่อ้าง browser cross-owner probe ใหม่ |
| 9 active-only/new/deep link | ผ่าน | `TC9.options.*` ตรวจ Income/Expense/Transfer ทั้งสองบัญชี/Reconciliation; `TC9.stale-unsubmitted` API 422 และ draft/SQL zero-row |
| 10 retained intents | ผ่าน | `TC10.retained-income/reconciliation` explicit SPA Links, timeOrigin เดิม, locked original label, key/body/receipt เดิมและ SQL หนึ่ง row; option IDs/labels ทั้งชุดพิสูจน์เพิ่มด้วย provider tests เป็น layered proof ไม่ใช่ browser enumeration ทั้งชุด |
| 11 history/references | ผ่าน | `TC11.historical-references` Income/Expense archived edit, Transfer role swap/active replacement/other archived absent, history filter/recent name, Adjustment reason และ Delete/Undo 4 types |
| 12 total/failure/retry | ผ่าน | `TC12.literal-total` exact totals 5.00/10.00/13.25/12.75 ตาม literal ledger; Dashboard failed current read ซ่อน total และ explicit retry |
| 13 revision/session/gate/hints | ผ่าน | `TC13.shared-revision-pre-fence-read` held old GET แข่ง real Undo 200; component tests ครอบคลุม synchronous/failed/superseded/session gates; `TC13.archived-preference/active-gate-preferences` hints active/null และ completed Onboarding redirect |
| 14 responsive/keyboard | ผ่าน | `TC14.*` 10 receipts พร้อม PNG, ชื่อไทยยาว 70 ตัวอักษร/ยอดติดลบ, Enter/Space/Tab/Shift+Tab/Escape, focus return/trap, minimum control heights และ no horizontal overflow |

## เกณฑ์ตรวจรับ

| AC | ผล | หลักฐาน |
|---|---|---|
| 1 Lifecycle UI/guards/draft/recovery | ผ่าน | TC1–7 และ source/component/HTTP checks |
| 2 Container/Presentational | ผ่าน | `useAccountsWorkspace` ถือ RHF/API/state/submit/retry/error mapping; Views รับ props; source/static/independent review |
| 3 Archived total/active-only | ผ่าน | TC9/12/13 โดยไม่เพิ่ม monthly Dashboard/Budget/Reports |
| 4 Existing behavior ไม่ regression | ผ่าน | Full runtime 3,424 tests และ TC10/11/13 actual/layered proof |
| 5 Tests/checks/HTTPS/browser | ผ่าน | Full checks, bounded-await regression, official build/smoke, 46 receipts และ visual inspection |
| 6 PR/evidence/docs/In Review | ผ่าน | [PR #65](https://github.com/parinyadagon/finance-tracker/pull/65) ready เข้า main, หลักฐานหลักดาวน์โหลดกลับตรวจแล้ว และเอกสารผลรายข้อครบ; สถานะส่งตรวจล่าสุดอยู่ PAR-237 ส่วน owner acceptance ผลรวมยังเป็น FT-18C/parent |

## ประวัติความล้มเหลวและข้อจำกัด

ฉบับ v2 แทน absolute local roots ด้วย logical aliases ตลอด text และรักษา source hash/runtime IDs/ผลจริงไว้ ฉบับแรกถูกถอด Resource link แล้ว เครื่องมือไม่รองรับ permanent purge ของ stored asset จึงไม่อ้างว่าลบไฟล์เดิมถาวร ส่วน Accounts receipt TC12.read-failure-retry ของรอบที่ผ่านแสดง error และกด retry แต่ไม่ได้ assert การหายของยอดเดิมหรือรอ ready โดยตรง ข้ออ้างส่วนนั้นเป็น source/layered proof; Dashboard มี actual absence/ready assertions ครบ Producer รอบถัดไปปรับชื่อ facts ให้ตรงสิ่งที่วัด ไม่มีการอ้าง actual run ใหม่จากการแก้ metadata นี้

เก็บรอบล้มเหลวไว้แยกจากรอบที่ผ่าน รวม initial validator ownership gate, wrong create-receipt guard, transient Base UI focus handoff, browser Back/route readiness และ Auth test sequencing ผิด contract แก้ driver ไม่เปลี่ยน product rules Logout เป็น idempotent 204; session 401 expire CSRF cookies จึงตรวจหลัง Logout เสร็จ ไม่สมมติว่า Logout ต้องคืน 401

รอบที่ timeout (`095dcac2...`) เคยข้าม cleanup เพราะ unroute หลัง browser ปิด Coordinator กู้เฉพาะ 9 accounts/7 transactions ด้วย locked identity/snapshot guard และเปรียบเทียบข้อมูลนอก fixture ก่อน/หลัง cleanup เท่ากัน แต่ baseline ก่อนเริ่มรอบนั้นไม่ได้ persist จึงไม่อ้าง whole-run comparison และไม่สร้าง scenario receipts จากความจำ Report ระบุ reconstructed ชัดเจน แก้ด้วย bounded waits/rejection paths, persisted baseline/progress และ browser-independent cleanup; รอบส่งตรวจล่าสุดพิสูจน์ closed-page cleanup และ whole-run comparison ผ่านใหม่

ขอบเขตที่ไม่ได้ตรวจคือ physical devices, Safari, assistive technology/full WCAG, remote GitHub CI และ owner acceptance ผลรวม การผ่าน local checks/agent review ไม่แทน owner acceptance ของ C/parent งานนี้หยุดก่อน merge

## รัน actual proof ซ้ำ


ทำ full checks ให้เสร็จก่อน Preview ตาม [Infrastructure](../../infra/README.md) จาก repository root ให้ capture production inputs **ก่อน** rebuild:

```sh
node apps/frontend/tools/account-lifecycle-runtime.mjs --capture --output .audit/ft18b/preview-before.json
bash infra/app.sh preview
node apps/frontend/tools/account-lifecycle-runtime.mjs --before .audit/ft18b/preview-before.json --output .audit/ft18b/preview-target.json
bash infra/app.sh smoke --mode preview
```

จาก `apps/frontend` ใช้ `FT18B_E2E=1` และ `FT18B_TARGET_FILE` ที่ชี้ target file แล้วรัน:

```sh
corepack pnpm exec playwright test test/e2e/account-lifecycle.spec.ts --workers=1
```

Runtime binder ปฏิเสธ source ที่เปลี่ยนระหว่าง capture/build และ API/Web image ที่เก่ากว่า capture ตรวจ service/container/image, Compose owner, database และ source hash Driver มี known-bad controls สำหรับ source/commit/config/image และ financial comparator ที่ตรวจยอดผิดกับการสลับบัญชีแม้ total เท่ากัน

Driver seed ผ่าน public APIs ใช้ synthetic owner เฉพาะ run, private write journal, independent literal money/version/account assignment และ PostgreSQL row-count oracle Lifecycle ผ่าน UI/public API เท่านั้น SQL ใช้ตรวจ oracle และ guarded cleanup ไม่ใช้ toggle archived state หลักฐานทั้งหมดอยู่ใน ignored output และต้อง redact/แนบ/ดาวน์โหลดกลับก่อนอ้างว่าเปิดตรวจได้ เก็บ permanent link ที่ [PAR-237](https://linear.app/parinyadagon/issue/PAR-237) หรือ PR ของงานนี้ ไม่ใช้ local/signed URLs ในเอกสารส่งตรวจ

Trace/video/automatic screenshot ปิดก่อน auth Screenshots ที่ driver บันทึกมีเฉพาะ authenticated Accounts/confirmation/recovery ขอบเขต browser เป็น Chromium emulation ไม่แทน Safari, iPad/อุปกรณ์จริง, assistive technology, full WCAG audit, GitHub CI หรือ owner acceptance
