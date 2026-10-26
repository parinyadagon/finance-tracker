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

## ผลตรวจของ implementation owner

ผลด้านล่างเป็น local component/transport/static checks ไม่ใช่หลักฐาน HTTPS/Go/PostgreSQL/browser ของ B

| การตรวจ | ผลที่รันแล้ว |
|---|---|
| Baseline ก่อนแก้ | ผ่าน 703 tests ใน 10 files ตาม baseline ของ coordinator |
| `bash infra/app.sh generate-contracts` | ผ่าน สร้างและตรวจ 86 artifacts |
| Flat managed fixture และ TypeScript | ผ่าน fixture เดียวกันใช้ `satisfies` และ generated runtime validator; baseline TS2740 probe ผ่านแล้วหลังแก้ต้นทาง |
| Accounts, management adapters, admission, Dashboard และ routes | ผ่าน 369 tests ใน 11 files รวม collision/parked draft, signed total, success-state/version และ flat contract fixture |
| Retained intents, preferences, read state, historical editor, Adjustment, reconciliation operation และ browser transport | ผ่าน 125 tests ใน 9 files |
| `corepack pnpm test:static` | ผ่าน 175 tests ใน 4 files |
| Scoped ESLint และ TypeScript | ผ่าน scoped ESLint และ `tsc --noEmit`; รอบสุดท้ายและข้อจำกัดอยู่ในรายงานส่งมอบ |
| `playwright test test/e2e/account-lifecycle.spec.ts --list` | ผ่าน พบ B-owned spec หนึ่งรายการ เป็นการตรวจ discovery เท่านั้น |
| Full `check --database`, Preview, smoke และ actual B browser | ยังไม่ได้รันโดย implementation owner รอ coordinator รันหลัง source freeze |
| แนบหลักฐาน/PR และ owner acceptance | ยังรอ ไม่อ้างว่ามี attachment หรือผ่านจาก source fixture |

ความล้มเหลวระหว่างพัฒนาเปิดเผยในรายงานส่งมอบ ได้แก่ RHF focus/dirty subscription, legacy test ที่คาด saved overlay, test fixture CSRF format, named-type/import boundary และ typecheck ของ test API แก้แล้วและต้องอ่านผลรอบสุดท้ายควบคู่กัน

## Test cases ของ PAR-237

ทุกแถวแยก source proof จาก actual-use proof Checklist ของ issue ต้องติ๊กตามผลรันจริงหลัง coordinator ตรวจหลักฐาน

| TC | Source proof | Actual-use proof ที่ driver เตรียม | สถานะ actual |
|---|---|---|---|
| 1 กลุ่ม/status/actions และ lifecycle | Accounts/lifecycle component และ management adapter tests | UI Archive/Unarchive/Delete, flat management และ 204 พร้อม literal account oracle | ยังไม่ได้รัน |
| 2 ศูนย์/บวก/ลบ และ fresh balance | Signed warning และ equal-version recovery tests | ธุรกรรมจริงเปลี่ยนยอดหลังเปิด confirm, 409 balance_changed และ explicit reconfirm | ยังไม่ได้รัน |
| 3 last-active/used/collision | Error mapping และ separate rename draft test | API guards, parked primary draft, archived metadata rename แล้ว explicit Unarchive | ยังไม่ได้รัน |
| 4 pending/cancel/focus/keyboard | Shared synchronous lock และ pending Escape tests | Hold forwarded commit, double native click หนึ่งคำขอ และ focus หลังย้ายกลุ่ม | ยังไม่ได้รัน |
| 5 validation/version/draft | Repeated client/server focus และ draft tests | สอง auth contexts, stale 409, raw draft, explicit load และ invalid-field focus | ยังไม่ได้รัน |
| 6 external Archive/Delete ขณะแก้ | Archived/absent observation tests | อีก context Archive/Delete จริงระหว่าง editor เปิด และเก็บ draft | ยังไม่ได้รัน |
| 7 network/protocol/session | Failed latest, post-fence, late success/catch/finally tests | Commit แล้ว abort delivery, controlled malformed body/read failure, real logout และ held response | ยังไม่ได้รัน |
| 8 generated adapter/safe error | Flat fixture, managed/legacy error, private extras, reason/header/target/version/state tests | Flat management/lifecycle JSON และ Delete 204; malformed cases แยกเป็น controlled | ยังไม่ได้รัน |
| 9 active-only/deep link | Existing preference/schema/admission regressions | Income/Expense/Transfer/Reconciliation options และ stale unsubmitted form ถูก API ปฏิเสธอย่างปลอดภัย | ยังไม่ได้รัน |
| 10 frozen intents/receipt | Existing intent/reconciliation operation regressions | Income และ Reconciliation commit-loss, SPA navigation, Archive แล้ว retry key/body/options เดิม และหนึ่ง ledger row | ยังไม่ได้รัน |
| 11 historical references | Original archived set, Transfer edit, reason และ Delete/Undo regressions | Archived original edit, Transfer role swap, active replacement, other archived absent, reason-only และ Delete/Undo สี่ประเภท | ยังไม่ได้รัน |
| 12 total/read failure | Dashboard signed exact total และ admitted-read tests | Literal total ก่อน/หลัง Archive/Unarchive, failed current read ซ่อนยอด และ explicit retry | ยังไม่ได้รัน |
| 13 revisions/session/gate/preferences | Synchronous admission witness, failed/second-revision and reset tests | Held old management GET แข่งกับ real Undo revision และ post-fence reload; active-only consumers | ยังไม่ได้รัน |
| 14 responsive/a11y | Props-only views และ existing primitives | 320/390/768/1024/1440 สองธีม, long Thai/negative, Enter/Space/Tab/Shift+Tab/Escape, trap/return, Mobile controls 44px, Desktop Small 36px และ overflow | ยังไม่ได้รัน |

## เกณฑ์ตรวจรับ

| AC | หลักฐานที่ต้องครบ | สถานะก่อน actual proof |
|---|---|---|
| 1 Lifecycle UI ครบ guard/draft/recovery | TC1–7 actual UI และ source tests | Source มีแล้ว; actual ยังไม่ได้รัน |
| 2 Container/Presentational | อ่าน dependency และ source พร้อม static checks | ตรวจ source แล้ว; static checks ผ่าน |
| 3 Archived total และ active-only consumers | TC9/12 | Source มีแล้ว; actual ยังไม่ได้รัน |
| 4 ไม่มี regression ใน intents/history/admission | TC10/11/13 และ regression suites | Focused regressions ผ่าน; actual ยังไม่ได้รัน |
| 5 Tests/checks/HTTPS/browser/keyboard | Full checks, runtime binding, smoke และ driver receipts | ยังไม่ครบ |
| 6 PR/branch/commit/evidence/docs/In Review | PR main, accessible attachments, per-item issue readback | ยังรอ coordinator; ไม่รวม owner acceptance ของ C/parent |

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
