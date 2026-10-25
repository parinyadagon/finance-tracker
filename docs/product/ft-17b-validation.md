# FT-17B — Reconciliation UI และเหตุผล Adjustment

งาน [PAR-234](https://linear.app/parinyadagon/issue/PAR-234) บน branch `codex/par-234-reconciliation-ui` ใช้ Backend/Go-generated contracts ของ [FT-17A](ft-17a-validation.md) ที่ merge แล้ว ผลด้านล่างเป็นการตรวจอัตโนมัติและการตรวจภาพของ agent ไม่แทน owner acceptance ของ FT-17 รวม และยังไม่ปิด parent หรืออนุญาต merge

## ขอบเขตที่มี implementation

- `/reconciliation?accountId=<id>` เข้าจากบัญชีและข้อความช่วยเหลือของบัญชีที่เคยใช้ เลือกเฉพาะ active owner account ค่าที่หาย ซ้ำ ผิด หรือไม่อยู่ในรายการไม่เลือกบัญชีอื่นแทนโดยเงียบ
- Provider เฉพาะ reconciliation เก็บ key, normalized command, raw draft, labels และ immutable created/no-op receipt ข้าม client navigation จนผู้ใช้เริ่มใหม่ Pending/unknown ใช้ explicit retry ด้วยคำขอเดิม Document/session reset ล้าง memory และปฏิเสธ late completion ไม่มี financial persistent cache
- ยอด ณ T ใน receipt แยกจากยอดปัจจุบันที่ผ่าน read admission No-op ไม่มี transaction ID บันทึกสำเร็จแล้ว retry หลัง read/invalidation failure ไม่ส่ง POST/PATCH ซ้ำ
- Reason-only editor ใช้ saved version ส่งเฉพาะ reason/version แสดง account/amount/time แบบอ่านอย่างเดียว Unknown ต้อง latest GET ก่อน mutation ใหม่ Conflict เก็บ draft/candidate/latest แยกกัน และ matching reason รับรองเพียง desired observed state ตามข้อความ “ข้อมูลล่าสุดมีเหตุผลนี้แล้ว”
- Accounts, Dashboard เริ่มต้น และสาม create forms ใช้ shared read admission Current financial value ไม่มีใน loading/failed state Existing Account dialog draft owner และสาม create intent lifetimes คงเดิม
- ฟอร์มใหม่ทั้งสองแสดง controlled RHF values ใน SSR และ disabled controls พร้อม “กำลังเตรียมฟอร์ม…” จน hydration พร้อม เพื่อไม่ให้ค่าเริ่มต้นเขียนทับ early input

รายละเอียดอยู่ใน [Frontend README](../../apps/frontend/README.md#reconciliation-และเหตุผล-adjustment-ft-17b), [Frontend Architecture](../architecture/frontend-architecture.md#reconciliation-state-และ-current-reads-ft-17b), [Reconciliation workflow](workflows/11-reconciliation/README.md) และ [PRD](prd-thai.md) D1–D4/ขอบเขต D3 ถูกบันทึกใน PAR-234 ก่อนแก้ source

## Revision และสภาพแวดล้อม

Production revision ที่ rebuild และตรวจจริงคือ `2e7c801922cd239f4e36919d5271929a860e6074` Working tree สะอาดก่อน freeze มี SHA-256 manifest ของ tracked inputs 792 ไฟล์ และตรวจกลับหลัง Preview ว่าไม่เปลี่ยน Commit เอกสารส่งมอบอาจใหม่กว่า โดยไม่เปลี่ยน production inputs ชุดนี้

ใช้ Windows host, native Git Bash, Next.js 16.3.4 และ Chromium ผ่าน project Playwright 1.63.0 ที่ `https://preview.finance-tracker.localhost` Browser plugin ไม่พร้อมใช้ จึงใช้ workflow Playwright ของ repository ตามที่บันทึกไว้ Smoke ตรวจ TLS ด้วย local CA จริง Browser viewport เป็น Chromium emulation ไม่ใช่ physical device

Frontend runtime image `sha256:16895e0413499d3c40d6f9f8f07cba63c4bee97acc92008a653b3144e9e99cfc` มี BUILD_ID `IQHCrh5GyhhLyDnytfwSZ` และ compiled reconciliation route Backend/infra ไม่เปลี่ยนจาก baseline Runtime API container เดิมกับ tag ที่ build จาก inputs เดิมมี SHA-256 ของ binary ตรงกัน จึงไม่ force restart/relabel Backend เพื่อให้ metadata ดูใหม่

## ผลตรวจ

| การตรวจ | ผลและขอบเขต |
|---|---|
| `bash infra/app.sh check --database` ผ่าน native Git Bash บน `aa3af8b` | Go/PostgreSQL 22 packages, generated contracts 74, lint/typecheck และ static 175 ผ่าน Runtime 3366 ผ่าน/2 ไม่ผ่าน เพราะ inventory ของ validator และ route ยังไม่รวม reconciliation รอบนี้ไม่ใช่ผลรวมสีเขียว และ build ไม่ได้รันหลัง test failure |
| Final Frontend บน production revision ข้างต้น | ผ่าน contracts 74, lint/typecheck, static 175 tests ใน 4 files, runtime/component 3374 tests ใน 108 files และ production build พร้อม `.next/standalone/server.js` ทั้ง pipeline exit 0 |
| Official `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` | ผ่านทั้งสองคำสั่ง Preview rebuild จาก frozen inputs Smoke ผ่าน TLS/web/assets/liveness/readiness 200/routing/error envelope |
| `FT17_E2E=1` project Playwright spec `reconciliation.spec.ts --grep FT17B --workers=1` | ผ่าน 1/1 test มี 27 receipts, matrix 16 ภาพ และ state 5 ภาพ Page errors/relevant console errors เป็น 0 |
| Read-only actual HTTPS UI probe เพิ่มเติม | ผ่าน 5 checks ของ type/account/search/sign/reason/recent, Accounts และ Dashboard current values โดยไม่แก้ข้อมูลการเงิน |
| Visual QA | ตรวจภาพ 16 matrix +5 states ด้วยตา ภายใต้ 320/390/768/1440px light/dark ของทั้งสองหน้า และตรวจ metrics overflow/nonblank/overlay/focus/Dock ผ่านทั้งหมด |

Final Frontend ใช้ `node tools/contracts.mjs check`, `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm test` และ `corepack pnpm build` ตามคำสั่งที่มีจริงใน repository หลังแก้ Frontend ตรวจว่า Backend/infra inputs ไม่เปลี่ยน จึงไม่อ้างว่า full infrastructure command ที่เคยไม่ผ่านกลายเป็นผ่านโดยไม่ได้รันใหม่

Browser proof ใช้ actual Go API/PostgreSQL กับ independent BigInt minor-unit oracle รวม positive/negative/no-op, lost response หลัง real COMMIT, same key/body/result retry ข้าม navigation, no-op replay หลัง Income, reason unknown/conflict/edit, Delete/Undo ทั้งสอง sign และ Delete → Reconcile ใหม่ → Undo เก่า ยืนยัน ordinary Ledger effect โดยไม่มี auto-supersession

Controlled cases แยกจาก Backend proof ได้แก่ GET 503 หลัง real save, JavaScript chunk delay สำหรับ hydration และ component/deferred-read probes ของ stale RSC, old browser reads และ session generation ไม่ใช้ controlled response เป็นหลักฐานว่า Go fault path นั้นเกิดจริง

## Test cases ของ B

| ID | ผลและขอบเขตที่พิสูจน์ |
|---|---|
| B-T01 | ผ่าน Active owner entry/deep link และ invalid duplicate query ใน HTTPS; missing/foreign selection, empty account gate, read failure และ session paths ตรวจด้วย schema/component กับ auth/onboarding regression |
| B-T02 | ผ่าน Actual positive/negative created และ no-op ใน HTTPS UI ไม่มี fake transaction ID |
| B-T03 | ผ่าน Signed-int64 bounds/precision/zero/negative และ trim/NFC/Unicode 500/501 ใน schema; tracking error mapping/raw draft/focus ใน component; live UI ตรวจ required/zero/negative ไม่อ้างว่าบันทึกทุก bound ใน runtime |
| B-T04 | ผ่าน Exact minor-unit strings/BigInt oracle, immutable as-of/current แยกกัน และ actual negative warning ที่ยัง submit ได้ |
| B-T05 | ผ่าน Synchronous double-submit guard ใน provider และ real COMMITTED response loss/Enter/navigation/retry ด้วย key/body/result เดิม |
| B-T06 | ผ่าน Pending/unknown/saved ข้าม client navigation, raw draft/options/result คงอยู่ และ document reset limit ถูกอธิบายตามจริง |
| B-T07 | ผ่าน No-op response loss → Income mutation → explicit original retry คง no-op เดิม ขณะที่ current balance เปลี่ยน |
| B-T08 | ผ่าน Actual logout ระหว่าง committed pending response และ session ใหม่ไม่เห็น intent เดิม; in-memory reset/late effects ตรวจเพิ่มใน component |
| B-T09 | ผ่าน Controlled provider 409 IDEMPOTENCY_CONFLICT/408/unknown และ validation/rejected component recovery พร้อม safe Thai/request ID/raw draft; ไม่อ้างว่าจงใจสร้าง UUID collision ใน live UI |
| B-T10 | ผ่าน Real save + controlled read 503 แล้ว zero extra POST; invalidation failure/deferred stale RSC/browser/session/revision ตรวจใน component; current Accounts/Dashboard ตรวจ actual UI เพิ่ม |
| B-T11 | ผ่าน Real reason-only PATCH/version conflict, explicit latest-version choice และ draft ที่เก็บแยกจาก latest |
| B-T12 | ผ่าน Real committed PATCH loss → latest GET → explicit desired-state acknowledgement โดยไม่ PATCH ซ้ำ; foreign GET/PATCH denied และ edit route ไม่มี reason controls; missing/deleted safe recovery ใช้ contract/lifecycle regressions |
| B-T13 | ผ่าน Actual positive/negative Delete/Undo, reconcile-new/old Undo, durable reload, filtered search/sign/edited reason/recent และ current balances |
| B-T14 | ผ่าน Both B surfaces ที่ 4 widths ×2 themes, keyboard/focus/errors/loading/disabled/labels และ no overflow/Dock obstruction; slow real Next chunks ตรวจ readiness จริง ไม่เพิ่ม sleep/retry-fill เพื่อซ่อนปัญหา |
| B-T15 | ผ่าน Go-generated created/no-op validators, malformed/context/math/+1µs rejection, equivalent instant acceptance และ existing safe error/conflict transport suites; fixture storage probe และ source review ไม่พบ financial persistent cache |
| B-T16 | ผ่าน Full Frontend regression และ actual Income/Expense/Transfer UI create พร้อม oracle; provider lifetime, read admission, editor/list/Delete/Undo/session regressions คงเดิม |

Source tests ที่รันซ้ำได้อยู่ใน [reconciliation](../../apps/frontend/features/transactions/reconciliation/), [reason editor tests](../../apps/frontend/features/transactions/edit/adjustment-reason-content.test.tsx), [account admission tests](../../apps/frontend/test/account-balance-admission.test.tsx), [existing read reconciliation tests](../../apps/frontend/test/transaction-read-reconciliation.test.tsx) และ [Playwright fixture/spec](../../apps/frontend/test/e2e/reconciliation.spec.ts)

## เกณฑ์ตรวจรับ 6 ข้อ

| เกณฑ์ | สถานะ |
|---|---|
| AC1 D1/D2/D3/D4 และ contracts | ผ่านในขอบเขต implementation D3/D4 บันทึกใน PAR-234 ก่อน source changes |
| AC2 Reconciliation และ reason-only workflows | ผ่าน automated component/HTTPS UI scope ตามตาราง ไม่แทน owner acceptance ผลรวม |
| AC3 Boundaries/lifetime/generated variants | ผ่าน source checks และ tests พร้อม independent review แยกจากผู้เขียน ใช้ gpt-6.1-sol high โมเดลเดียวกันตาม AGENTS |
| AC4 Component/transport/browser evidence | ผ่านผลรันที่ระบุด้านบน แยก historical failures และ controlled cases ชัดเจน |
| AC5 README/docs และหลักฐานที่แนบเปิดได้ | เอกสารสอดคล้องกับ implementation; รอผู้ส่งงาน คัดแนบและตรวจดาวน์โหลดหลักฐานจาก Linear/PR ก่อนติ๊กครบ |
| AC6 In Review/PR/parent B เท่านั้น | รอผู้ส่งงาน ส่ง PR และอัปเดต Linear/parent เฉพาะ B ไม่ปิดเกณฑ์รวมของ FT-17 จากผลของงานนี้ |

## หลักฐานและข้อจำกัด

หลักฐานการรันเก็บเป็น local ignored artifacts เท่านั้น ไม่ commit logs/screenshots/reports/archives แผนแนบคือ archive `par234-ft17b-evidence.zip` ใน Resources ของ [PAR-234](https://linear.app/parinyadagon/issue/PAR-234) รวม `owner/acceptance-map.json`, final Frontend log, historical full-check failure log, `browser/ft17b-receipts.json`, 21 screenshots, independent reviews และ `root-verification/final.json` สำหรับ independent UI/cleanup/binding การอ้างชื่อ archive นี้ยังไม่ใช่การยืนยันว่า upload/download verification เสร็จแล้ว

Synthetic foreign owner cleanup ผ่านใน browser driver Main isolated fixture ถูกเก็บชั่วคราวสำหรับ independent UI verification และ login-only rerun; final guarded owner cleanup รวม idempotency records ที่ resource เป็น SQL NULL ยังรอผู้ส่งงาน และต้องยืนยันจาก `root-verification/final.json` ก่อนอ้างว่าล้างครบ Credentials/raw probe scratch ไม่อยู่ในชุดหลักฐานส่งตรวจ

ยังไม่ได้รัน Safari/Firefox/physical mobile devices, remote GitHub runtime CI, full WCAG audit, production deployment หรือ FT-17C/owner acceptance ผลรวม ไม่มีการใช้ Vercel service ไม่เพิ่ม Budget/Reports/full Dashboard business, offline queue, persistent cache, account lifecycle หรือ automatic adjustment replacement
