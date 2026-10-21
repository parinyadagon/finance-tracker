# FT-14 — Delete/Undo และ cleanup validation

วันที่ตรวจ: 7 ตุลาคม 2026 · Branch: `codex/ft-14-delete-undo-cleanup` · เริ่มจาก `main` ที่ `40a6a28`

พัฒนา [PAR-129 / FT-14](https://linear.app/parinyadagon/issue/PAR-129) ตาม [PRD](prd-thai.md), [Delete/Undo workflow](workflows/10-delete-undo/README.md) และ architecture ที่เกี่ยวข้อง ผลอัตโนมัติไม่แทน owner acceptance และยังไม่ปิด issue

## ผลลัพธ์และขอบเขต

- Backend เพิ่ม versioned Delete และ single-use Undo โดยใช้ ordered account locks และ fresh row read ภายใน READ COMMITTED Transaction รวม Transfer สองบัญชีเป็น mutation เดียว รองรับ Income, Expense, Transfer และ Adjustment ที่มีใน storage โดยไม่เพิ่ม create/edit ของ Transfer/Adjustment
- Soft-delete ตัดรายการออกจาก reads/derived balance ทันทีหลัง commit Undo คืน ID/reference เดิมและเพิ่ม version; ไม่ reset usage markers หรือ archive state ตรวจ bigint balance range และ rollback ทั้ง mutation เมื่อ write/commit ล้มเหลว
- Raw token เป็น random 32 bytes แบบ canonical base64url เก็บใน response/browser memory เท่านั้น PostgreSQL เก็บ SHA-256 hash Migration 8 เพิ่ม owner-scoped partial lookup index และ migrator เพิ่ม UPDATE lifecycle columns/DELETE transactions แบบ least privilege
- Worker อยู่ใน Go API ทำรอบแรกเมื่อเริ่มและทุกหนึ่งนาที ครั้งละไม่เกิน 500 rows มี timeout 5 วินาที ใช้ SKIP LOCKED และ recheck expiry ปิด worker ก่อน pool และ retry รอบถัดไปเมื่อ error Logs ไม่มี token/SQL detail
- Frontend เพิ่ม confirmation จาก saved representation บน list และหน้าแก้ Income/Expense พร้อม independent Undo notifications ใต้ authenticated layout ยังคงใช้ Container/Presentational Pattern และ Sonner ตาม UI foundation
- หลัง success invalidate list/new/accounts/Dashboard และ dynamic edit pages ไม่ส่ง mutation ซ้ำเพราะ refresh ล้มเหลว Notification อยู่เหนือ mobile dock ปุ่ม 44px และ deadline ไม่ยืดเมื่อ hover/focus

## Failure/retry และ capability lifetime

Delete ที่ response หายต้องอ่านล่าสุดก่อนส่งใหม่ หากรายการถูกลบแล้วและ browser ไม่ได้รับ raw token จะกู้ capability จาก read ไม่ได้ UI อธิบายข้อจำกัดนี้ ไม่ auto-replay Delete Undo ที่ response หายอ่าน detail/version ก่อนส่งใหม่ ถ้ารายการกลับมาแล้วให้แสดงผลสำเร็จที่ตรวจพบ

Token อยู่เฉพาะ memory และล้างเมื่อ Undo สำเร็จ/session reset/unmount หรือ timer พบ deadline ผ่าน Handler ตรวจ deadline ซ้ำ กรณี response หายคง ID/version เพื่ออ่านผลโดยไม่คง token หลังหมดเวลา Logout/session reset abort คำขอและไม่รับ late response

`410 UNDO_EXPIRED` ไม่เปิดเผยว่า token เป็นของใคร เคยใช้แล้วหรือถูก cleanup หรือไม่ Malformed token ตอบ 422 และ Delete missing/foreign/deleted ตอบ 404; stale version ตอบ 409 พร้อม latest representation

## ผลการตรวจ

| การตรวจ | ผลและหลักฐาน |
|---|---|
| Backend formatting/vet/unit/PostgreSQL/API+migrator builds และ generated contract drift | ผ่านทั้งรอบแรกและรอบสุดท้ายของ `check --database`; migrations เป็น no-op ที่ version 8 ในรอบสุดท้าย |
| Focused PostgreSQL lifecycle/cleanup/migration grants | ผ่านบน PostgreSQL จริง ครอบคลุมทั้งสี่ประเภท, owner isolation, single use, parallel Undo, before/after purge, fresh expiry หลังรอ lock, moved-account conflict, SKIP LOCKED, batch 500+1, parallel workers, write/deferred commit failure และ bigint range rollback |
| Frontend API/provider tests | ผ่าน 10/10 หลังเพิ่ม JSDOM Pointer Capture stub; focused provider+revalidation รอบล่าสุดผ่าน 9/9 |
| Frontend full suite | รอบแรก 466 ผ่าน/1 ไม่ผ่าน ใน 76 files: source เปลี่ยนระหว่างรัน; focused rerun ผ่านแล้ว รอบซ้ำผ่าน 467/467 ใน 76 files |
| TypeScript/ESLint | ผ่านรอบล่าสุดรวม deadline handler และ bundled Sonner CSS; temporary harness type mismatch แก้แล้วก่อนรันซ้ำ |
| HTTPS Preview build และ smoke | ผ่าน production TypeScript/standalone build, TLS/web/assets/liveness/readiness/routing/error envelope บน Go API/PostgreSQL จริง |
| Browser FT-14 matrix | ผ่าน Chromium บน production HTTPS Preview: light/dark 320/390/768/1440px, keyboard Undo, balance/version, client navigation, conflict/read/reconfirm, lost Delete response หลัง commit, foreign token, expiry และ actual worker physical purge; รอบสุดท้ายผ่านเพิ่มหน้าแก้พร้อม unsaved draft/Cancel preservation รวมกับ Backend refactor regression 2/2 tests (1.6 นาที) |
| Full checks รอบสุดท้าย | `bash infra/app.sh check --database` ผ่าน exit 0: production Bash syntax, Go formatting/vet/unit/PostgreSQL/API+migrator builds, Platform/Auth/Ledger contract drift, Vitest 467/467 ใน 76 files, ESLint และ Next.js production TypeScript/standalone build; log อยู่ใน ignored `infra/.state/ft14-check-final.log` |

รอบก่อนผลสุดท้ายมี failures ที่แก้แล้ว: fixture expected schema 7 ต้องเปลี่ยนเป็น 8, JSDOM Pointer Capture stub, source เปลี่ยนระหว่าง test run และ temporary harness imports/types ถูก lint/TypeScript ตรวจพบ หลังแก้และลบ harness รัน full checks ซ้ำผ่านทั้งหมด

CI smoke เพิ่ม FT-14 opt-in และ explicit Compose project สำหรับ disposable CI project แล้ว `bash -n infra/ci-smoke.sh` ผ่าน แต่ยังไม่ได้ execute Linux/CI integration ในรอบนี้

คำสั่งตรวจ Backend/Frontend รวมใช้ `bash infra/app.sh check --database` และ generated output ใช้ `bash infra/app.sh generate-contracts` จาก repository root ผ่าน Git Bash บน Windows PostgreSQL tests ใช้ local runtime/migrator configuration และ isolated schemas โดยไม่แสดง credentials

Browser command หลัง `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` จาก `apps/frontend`:

```bash
SIGNUP_E2E_MODE=enabled \
FT12_E2E_DATABASE_FIXTURES=1 FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT13_E2E_DATABASE_FIXTURES=1 FT13_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT14_E2E_DATABASE_FIXTURES=1 FT14_E2E_COMPOSE_PROJECT=finance-tracker-backend \
corepack pnpm test:e2e --workers=1 --output=test-results/ft14
```

Browser รอบแรก 23 ผ่าน/1 timeout/1 skip/3 ยังไม่ได้รัน โดย FT-13 concurrent test หยุดก่อน FT-14; focused FT-13 และ FT-12 full-stack rerun ผ่านจาก sessions เดิม Temporary harness ใช้ ignored `test-results` และไม่เป็น production code; หลังตรวจลบ harness และ session snapshots แล้ว เก็บภาพ matrix ใน `apps/frontend/test-results/ft14-final` พบและแก้ลำดับ FT-14 ให้รันก่อน FT-12 Logout และใช้ bundled Sonner CSS asset เพราะ CSP บล็อก injected styles โดยไม่ผ่อน CSP

FT-14 reuse authenticated sessions จาก Auth/FT-12/FT-13 suite เพิ่มรายการผ่าน API จริงและเก็บ manifest ID/owner/note marker เพื่อ cleanup เฉพาะ fixtures ที่สร้าง ไม่ reset database Fixtures ต้อง explicit opt-in และตรวจ Compose/database identity ก่อน SQL Browser ตรวจ light/dark ที่ 320/390/768/1440px, keyboard Undo, balance/version, client navigation, stale confirmation, lost Delete response หลัง server commit, foreign token, expiry และ observe worker physical purge จริง ไม่มี SQL manipulation เพื่อเร่ง expiry

ก่อนเริ่ม Finance Tracker containers เป็น stopped และ PostgreSQL ของโปรเจกต์อื่นทำงานอยู่ การตรวจเริ่ม Dev/Preview โดยไม่ลบ volumes Migration 8 เปลี่ยน draft index จาก unique เป็น non-unique ระหว่างพัฒนา และปรับเฉพาะ index ที่เคย apply แล้วใน local Dev ให้ตรง SQL สุดท้าย ไม่เปลี่ยนข้อมูลผู้ใช้ หลังตรวจคืน Preview/Dev database/Caddy เป็น stopped ด้วย lifecycle commands และปล่อย PostgreSQL ของโปรเจกต์อื่นทำงานต่อ

ภาพ light/dark ทั้ง 8 combinations อ่าน PNG แบบ manual บน Windows และ mobile geometry ผ่าน; ภาพ 768px จับระหว่าง Sonner enter animation จึงไม่ใช้ภาพนั้นยืนยันตำแหน่งสุดท้ายของ toast ส่วน keyboard Undo ผ่านทุก viewport; raw browser artifacts อยู่ใน ignored test-results ไม่แนบ token หรือ session cookies ในเอกสาร

## รอบแก้ review findings — เวลา client และ FT-12 cleanup

แก้บน branch เดิมโดยไม่เพิ่ม migration, ไม่เปลี่ยน worker interval และคง Undo 10 วินาที:

- Delete response เพิ่ม `serverTime` UTC RFC3339Nano อ่าน PostgreSQL clock หลังตรวจ balances ภายใน transaction แล้วชดเชยระยะเวลาถึง commit สำเร็จด้วย monotonic elapsed time ไม่มี database read ที่อาจล้มเหลวหลัง commit; client ใหม่ต้องได้รับ field นี้ จึงต้องเตรียม Backend ก่อน client
- Frontend ใช้ `undoExpiresAt - serverTime` จำกัด 0–10,000 ms และ deadline บน `performance.now()` ทั้ง notification/timer/handler/recovery ไม่ขึ้นกับ `Date.now()` API ยังตัดสิน expiry จริงเมื่อ response เดินทางมาช้า
- FT-12 อ่าน database time พร้อม snapshot ใน query เดียว ยอมรับเฉพาะ row ที่เดิม soft-delete และหมดอายุแล้วถูก purge ทุก Transaction ที่ยังอยู่, accounts, categories และ idempotency records ต้องตรงเดิม เก็บ canonical row JSON เป็นข้อความเพื่อรักษา BIGINT/metadata numeric precision และเปรียบเทียบ expiry ถึง sub-millisecond ปฏิเสธ active row หาย, purge ก่อน expiry, row ใหม่ และ financial/lifecycle/usage metadata เปลี่ยน
- Fixture cleanup รวม manifest IDs ที่ผ่าน owner/account/note-marker guards กับ rows ที่ยังค้นพบ เพื่อ cleanup idempotency records หลัง worker purge Transaction โดยไม่หยุด worker และรักษา snapshot interface เดิมของ tests อื่น

| การตรวจรอบแก้ | ผลและหลักฐาน |
|---|---|
| Backend service/HTTP tests | ผ่าน: database clock reference และ commit elapsed 250 ms, clock/read/write/balance/commit failures ไม่คืน token, UTC nanosecond wire field |
| PostgreSQL clock failure rollback | ผ่าน focused test บน isolated schemas: clock read ทั้งก่อน mutation และหลัง balance ล้มเหลวแล้ว row เดิมไม่เปลี่ยนและไม่คืน token; write/deferred commit failures อยู่ในชุด integration เดิม |
| Frontend focused tests | ผ่าน 29/29 รอบแรก: client clock ±15 วินาทีและเปลี่ยน wall clock ระหว่าง countdown, remaining window จาก response, deadline/410/lost response/session reset, cleanup-only comparator และ manifest cleanup guards; comparator/fixture รอบเพิ่ม precision ผ่าน 16/16 รวม BIGINT เปลี่ยน 1 หน่วยเหนือ safe integer และ purge ก่อน expiry 1 microsecond |
| `bash infra/app.sh check --database` | รอบสุดท้ายผ่าน exit 0: Bash syntax, Go formatting/vet/unit/PostgreSQL/API+migrator builds รวม tests ใหม่, generated contract drift, Vitest 485/485 ใน 77 files, ESLint และ Next.js production TypeScript/standalone build; log ใน ignored `infra/.state/ft14-review-fixes-check-final.log` |
| TypeScript | `corepack pnpm exec tsc --noEmit` ผ่านหลังเพิ่ม mock method ที่ FT-13 ใช้ร่วมกับ database fixture |
| HTTPS Preview และ smoke | ผ่าน build/start และ verified TLS/web/assets/liveness/readiness=200/routing/error envelope; logs ใน ignored `infra/.state/ft14-review-fixes-preview.log` และ `ft14-review-fixes-smoke.log` |
| Browser FT-12/FT-14 | Auth preparation ผ่านหลังรอ Retry-After; focused rerun ด้วย sessions เดิมผ่าน FT-14 43.8 วินาที และ FT-12 1.1 นาที รวม 2/2 ใน 1.9 นาที บน HTTPS Preview/API/PostgreSQL จริง; log ใน ignored `infra/.state/ft14-review-fixes-browser-final.log` และภาพใน `apps/frontend/test-results/ft14-review-fixes-final` |

คำสั่ง browser รอบแก้จาก `apps/frontend` ใช้ Auth scenario เพื่อเตรียม sessions เดิมของ suite แล้วเลือกเฉพาะ FT-12/FT-14:

```bash
SIGNUP_E2E_MODE=enabled \
FT12_E2E_DATABASE_FIXTURES=1 FT12_E2E_COMPOSE_PROJECT=finance-tracker-backend \
FT14_E2E_DATABASE_FIXTURES=1 FT14_E2E_COMPOSE_PROJECT=finance-tracker-backend \
corepack pnpm test:e2e --workers=1 \
  --grep "completes registration|verifies Delete|verifies FT-12 full-stack" \
  --output=test-results/ft14-review-fixes
```

Browser รอบแรก Auth preparation ตอบ 429 พร้อม Retry-After 86 วินาที จึงรอตาม server โดยไม่ reset rate limits รอบถัดไป Auth ผ่านและ FT-14 clock-skew matrix ผ่าน แต่ fixture read หลังคลิก Undo ระหว่างเปลี่ยนหน้าพบ 404 ก่อน commit แล้ว server ตอบ Undo 200 ปรับ polling ให้รอ active version โดยยอมรับเฉพาะ 404 ชั่วคราว ส่วน status ผิดอื่นยัง fail จากนั้นใช้ temporary harness ใน ignored `test-results` กับ sessions เดิมรันเฉพาะ FT-14/FT-12 ซ้ำผ่าน แล้วลบ harness และ extracted session snapshots

FT-14 รอบผ่านตรวจ light/dark 320/390/768/1440px พร้อม `Date.now()` skew +15/-15 วินาที, keyboard Undo, balance/version, saved edit draft/Cancel, navigation, conflict/read/reconfirm, lost Delete response, foreign token, expiry และ worker purge จริง FT-12 ตรวจ snapshot ขณะส่ง list reads รอ actual worker purge ยืนยันว่า idempotency record ยังอยู่ก่อน fixture cleanup แล้วคืน ledger เดิมหลัง cleanup โดย comparison เดียวกัน ไม่หยุด worker หรือเร่ง expiry ด้วย SQL สำหรับรอบ worker observation

ยังไม่ push/deploy/ปิด Linear issue และ owner acceptance ยังแยกจากผล automated checks เช่นเดิม

รักษา `TDG.md` ของผู้ใช้โดยไม่แก้ไขหรือรวมใน commit ลบ temporary harness/session snapshots หลังตรวจ และคืน Finance Tracker Preview/Dev database/Caddy เป็น stopped โดยไม่ลบ volumes หรือหยุด PostgreSQL ของโปรเจกต์อื่น

## รอบเปลี่ยน notification component — shadcn Base UI Toast

เปลี่ยนเฉพาะ component จาก Sonner เป็น [shadcn Base UI Toast](../../apps/frontend/components/ui/toast.tsx) และ mapping API ของ toast; ถอน dependency Sonner ใช้ CSS ที่ build กับแอปภายใต้ CSP เดิม คง Provider/memory token/deadline/recovery และ Undo 10 วินาทีเดิม Refresh ยังทำให้ Undo หาย ไม่เพิ่ม persistence หรือแก้ Backend Undo ไม่มีปุ่มปิด/swipe dismissal และ Escape ไม่ปิด notification

| การตรวจรอบ component | ผลและหลักฐาน |
|---|---|
| API/provider tests | ผ่าน 15/15 ใน 2 files รวมหลาย Undo, deadline/hover/focus/Escape, clock skew, response ล่าช้า/หาย, 410 และ session reset |
| TypeScript/ESLint | `corepack pnpm exec tsc --noEmit` และ `corepack pnpm lint` ผ่านหลังลบ temporary harness |
| HTTPS Preview production build และ smoke | ผ่าน Next.js TypeScript/standalone build และ TLS/web/assets/liveness/readiness/routing/error envelope; logs ใน ignored `infra/.state/ft14-base-toast-preview.log` และ `ft14-base-toast-smoke.log` |
| Browser FT-14 | ผ่าน 1/1 ใน 46.8 วินาทีบน HTTPS Preview: light/dark 320/390/768/1440px, keyboard Undo, balance/version, clock skew, saved edit draft/Cancel, client navigation, conflict/read/reconfirm, lost response, foreign token, expiry และ actual worker purge; log ใน ignored `infra/.state/ft14-base-toast-browser-final.log` และภาพใน `apps/frontend/test-results/ft14-base-toast` |

Browser สองรอบแรกผ่าน matrix แต่หยุดที่ edit fixture: `fill("999.99")` ได้ค่า `123.45999.99` ใช้ temporary harness ให้กรอกและรอยืนยันค่าก่อนตรวจ Cancel แล้วรัน scenarios เดิมต่อจนผ่าน โดยไม่แก้ production form หรือไฟล์ E2E เดิม ตรวจภาพ mobile dark/desktop light แบบ manual และ mobile geometry ผ่าน Temporary harness/import ถูก ESLint ตรวจพบก่อนลบและรัน checks ซ้ำ

ใช้ Auth identities เดิมและ cleanup เฉพาะ fixture rows/idempotency records ไม่ reset database; ลบ temporary harness/identity JSON หลังตรวจ หยุดเฉพาะ Preview ที่เริ่มในรอบนี้ คง Dev database/Caddy และ PostgreSQL ของโปรเจกต์อื่นที่ทำงานอยู่ก่อนเริ่ม รักษา `TDG.md` ไม่รวมใน commit รอบนี้ไม่ได้รัน full `check --database` หรือ FT-12 ซ้ำเพราะเปลี่ยนเฉพาะ Frontend component; owner acceptance, push/deploy และการปิด Linear issue ยังแยกเช่นเดิม

## รอบแก้ Undo ถูกจำกัดด้วยจำนวน Toast

Native Base UI Provider ใช้ `limit=5` กับทุก notification เดิม เมื่อมี Undo มากกว่า 5 รายการ notification เก่าถูกทำให้ `limited` และ `inert` แม้ Provider ยังมี token และยังไม่หมดเวลา Browser reproduction ก่อนแก้ยืนยัน `inert=true`, `limited=true` และปุ่มเก่าสุดอยู่นอก viewport

แก้ให้ [Toaster](../../apps/frontend/components/ui/toast.tsx) รับ projection ของ Undo/recovery จาก lifecycle Provider และแสดงใน native Provider ส่วนตัวที่ไม่มีจำนวนจำกัด โดย rendering store เก็บเฉพาะ ID ส่วน token/deadline/mutation/recovery ยังอยู่กับ Provider เดิม Generic notifications คง native limit 5 ทั้งสองพื้นที่แสดงแบบ normal flow และเลื่อนได้ภายในความสูงของ viewport เหนือ Bottom Dock ไม่มี persistence และ refresh ยังทำให้ Undo หายเช่นเดิม

รักษา F6 ด้วย native Viewport เพียงชุดเดียว: เมื่อ generic store ว่างจึงให้ F6 เข้า Undo region ส่วน Shift+Tab คืน control เดิม การเข้าทาง Tab/click/F6 จำ control ก่อนหน้าเพื่อคืน focus เมื่อ notification สุดท้ายสำเร็จหรือหมดเวลา หาก control ถูกถอดออก จะไม่ดัก Shift+Tab หรือค้าง focus บน region ที่ซ่อนอยู่ การเพิ่ม notification ไม่ดึง focus จากหน้า

| การตรวจรอบแก้ limit | ผลและหลักฐาน |
|---|---|
| Regression ก่อนแก้ | Six-Undo test fail เพราะปุ่มเก่าสุดอยู่ใต้ `inert`; browser ก่อนแก้ยืนยัน `inert=true`, `limited=true` ส่วน regression ก่อนแก้ focus รายการสุดท้ายได้รับ `sr-only` region แทน control เดิม |
| Provider/API tests | ผ่าน 20/20 ใน 2 files รวม six Undo + six generic, native quota/close/promotion, token เก่าสุดถูก restore ครั้งเดียวด้วย Enter, expiry/recovery/session reset, F6/Shift+Tab และ focus หลังรายการสุดท้ายหาย/return control ถูกถอดออก |
| Full Frontend suite | ผ่าน 490/490 ใน 77 files ด้วย `corepack pnpm test --maxWorkers=1 --testTimeout=20000` ใน 391.74 วินาที; log ใน ignored `infra/.state/ft14-toast-limit-vitest-final-complete.log` |
| TypeScript/ESLint | `corepack pnpm exec tsc --noEmit` และ `corepack pnpm lint` ผ่านกับ source สุดท้ายหลังนำ temporary harness ออก; logs ใน ignored `infra/.state/ft14-toast-limit-tsc-final-source.log` และ `ft14-toast-limit-lint-final-source.log` |
| HTTPS Preview production build และ smoke | ผ่าน Next.js TypeScript/standalone build และ verified TLS/web/assets/liveness/readiness=200/routing/error envelope; logs ใน ignored `infra/.state/ft14-toast-limit-preview-final-source.log` และ `ft14-toast-limit-smoke-final-source.log` |
| Browser component/lifecycle | รอบสุดท้ายผ่าน 8/8 ใน 1.1 นาที: light/dark 320/390/768/1440px, six Undo + six generic, oldest keyboard Undo, F6 ของทั้งสองพื้นที่, Shift+Tab, scroll/bounds เหนือ Dock, no focus stealing และ focus หลัง expiry/last Undo success; log ใน ignored `infra/.state/ft14-toast-limit-browser-verified.log` และภาพใน `apps/frontend/test-results/ft14-toast-limit-verified` |
| Read-only review | Reviewer อิสระพบ focus รายการสุดท้ายและตรวจ fix กับ regressions ซ้ำแล้วไม่พบ actionable issue เพิ่ม |

Browser รอบนี้ใช้ component/lifecycle จริงและ CSS จาก HTTPS production Preview โดยควบคุม mutation responses/router/monotonic clock ใน temporary harness เพื่อสร้างหลาย Undo พร้อมกัน ไม่ได้ทดสอบ API/PostgreSQL/worker ซ้ำ และไม่มีการสร้างหรือแก้ ledger rows ไม่แทนผล full-stack ของรอบก่อน Temporary harness อยู่ใน ignored `test-results` และนำออกหลังตรวจ

Lint รอบแรกพบการเขียน dialog ref ระหว่าง render หลังตัด imperative notification sync ออก ย้ายการ sync ไป `useLayoutEffect` เพื่อให้ handlers ใช้ dialog ล่าสุดที่ commit แล้ว จากนั้น lint และ tests ผ่าน การเรียก smoke ครั้งแรกใช้ WSL Bash ซึ่งไม่พบ Go จึงรันซ้ำด้วย Git Bash บน Windows ตามคู่มือ infrastructure และผ่าน ไม่เปลี่ยน PATH หรือ configuration ถาวร

Full suite รอบแรกมี timeout ที่ 5 วินาทีขณะรัน checks พร้อมกัน จึงยุติรอบที่ไม่ผ่านและรันซ้ำด้วย worker เดียวกับ timeout 20 วินาทีต่อ test จนผ่านทั้งชุด ไม่เปลี่ยน test timeout ใน configuration ของโปรเจกต์หรือกฎ Undo 10 วินาที

หลังตรวจหยุดเฉพาะ Preview ที่เริ่มในรอบนี้ คง Dev database/Caddy และ PostgreSQL ของโปรเจกต์อื่นที่ทำงานอยู่ก่อนเริ่ม ไม่ลบ volumes รอบนี้ไม่ได้รัน `check --database`, FT-12 หรือ full-stack FT-14 ซ้ำเพราะเปลี่ยนเฉพาะ Frontend presentation

ยังไม่ push/deploy/ปิด Linear issue และ owner acceptance ยังคงแยกจาก automated checks รักษา `TDG.md` ของผู้ใช้และการเปลี่ยนแปลงอื่นนอก scope โดยไม่รวมใน commit

## เกณฑ์ตรวจรับโดยเจ้าของ

- [ ] ตรวจ dialog แสดง saved representation และปุ่ม Cancel/Confirm ชัดเจน โดยเฉพาะหน้าแก้ที่มี unsaved draft
- [ ] ลบ Income/Expense แล้ว list/balance ถูกต้อง; Undo ภายใน 10 วินาทีคืนรายการเดิม
- [ ] ทดลองหลาย notifications และเปลี่ยนหน้าภายใน app แล้ว Undo ยังใช้ได้
- [ ] ทดลอง deadline, version conflict และ response หาย; ข้อความ recovery เข้าใจได้และไม่ส่ง mutation ซ้ำโดยไม่ยืนยัน
- [ ] ทดลอง keyboard, light/dark และ mobile dock บนอุปกรณ์จริง
- [ ] ตรวจผลรวมและยืนยันปิด FT-14 ใน Linear

ยังไม่ได้ตรวจ Linux/race/GitHub Actions, Safari/อุปกรณ์จริง, owner acceptance หรือ production deployment ของรอบนี้ Budget/Reports และ account/category lifecycle APIs ที่ยังไม่มี implementation อยู่นอกขอบเขต

## แหล่งอ้างอิง

- [Backend README](../../apps/backend/README.md), [Frontend README](../../apps/frontend/README.md), [Local Development](../../infra/README.md)
- [Backend Architecture](../architecture/backend-architecture.md), [Frontend Architecture](../architecture/frontend-architecture.md), [Database Design](../database/database-design.md)
- [Migration 8](../../apps/backend/migrations/00008_transaction_undo_lookup.sql), [Lifecycle service](../../apps/backend/internal/ledger/application/transaction_delete_undo_service.go), [Worker](../../apps/backend/internal/ledger/adapter/worker/transaction_cleanup_worker.go)
