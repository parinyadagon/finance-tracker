# FT-11C — Full-stack validation และตรวจรับ Expense

วันที่ตรวจ: 30 กันยายน 2026 · งาน: [PAR-171 / FT-11C](https://linear.app/parinyadagon/issue/PAR-171) · Parent: [PAR-126 / FT-11](https://linear.app/parinyadagon/issue/PAR-126)

รอบนี้เติม acceptance tests สำหรับ Expense ที่ยังขาดจาก [FT-11B](ft-11b-validation.md): ยอดและรายการหลัง reload, validation/idempotency conflict ที่ไม่เขียนข้อมูล และ ownership ระหว่างสองผู้ใช้ผ่าน browser/API จริง [PRD](prd-thai.md) เป็น source of truth; การตรวจอัตโนมัติไม่แทนการทดลองใช้และยืนยันของเจ้าของก่อนปิด FT-11C/parent FT-11

## ขอบเขตและหลักฐาน

ใช้ [Auth scenario](../../apps/frontend/test/e2e/sign-up.spec.ts) เดิมบน HTTPS Preview กับ Next.js, Go API และ PostgreSQL จริง ไม่เพิ่ม Sign Up/Login attempts ผู้ใช้อีกคนมาจากรอบ Sign Up ที่ Auth rate-limit scenario มีอยู่แล้ว หลัง [account ownership fixture](../../apps/frontend/test/e2e/account-validation-fixture.ts) สร้างบัญชีแรกให้ผู้ใช้นั้น เก็บ session เฉพาะ memory แล้วใช้ browser context แยกสำหรับตรวจ isolation สองทิศทาง ไม่บันทึก session ลงไฟล์

| พฤติกรรม / Requirement | หลักฐานที่ตรวจ |
|---|---|
| Expense ลด balance และข้อมูลคงอยู่หลัง reload — TXN-01/03, VAL-02 | [Expense fixture](../../apps/frontend/test/e2e/expense-fixture.ts): 1,150.75 − 250.25 = 900.50 บาท, UI แสดง −250.25 บาทหนึ่งรายการ; API หลัง reload มี Transaction ID เดิม, amount/account/category/note ถูกต้องและ usage flag เป็น true |
| ยอดติดลบยังบันทึกได้ — ACC-17, VAL-08 | Expense fixture: บันทึกอีก 1,000.00 บาท ได้ −99.50 บาทและ Warning ก่อน/หลัง reload; ตรวจ UI รายการ −1,000.00 บาทและ API มีสอง Transaction IDs ตรงกับผล create/replay; บัญชีอื่นไม่เปลี่ยน |
| Lost response, navigation และ replay — TXN-21–24 | Expense fixture: API commit จริงแล้ว abort เฉพาะ response; เปลี่ยนหน้าและกลับมา retry ได้ key/body/ID เดิม มีรายการเดียวและหักยอดครั้งเดียว |
| Client/API validation — VAL-01/02/07/10 | Expense fixture: จำนวนเงิน 0 ในฟอร์มไม่ส่ง Expense POST; API ปฏิเสธ amountMinor 0, เวลาก่อน tracking date และเกิน server clock พร้อม fieldErrors; accounts/categories/recent snapshot ไม่เปลี่ยน |
| Payload ต่างบน key เดิม — TXN-23 | Expense fixture: ใช้ committed key แต่เปลี่ยนจำนวนเงิน ตอบ 409 IDEMPOTENCY_CONFLICT; snapshot ไม่เปลี่ยน และ reload ยังมีรายการเดิมหนึ่งรายการ |
| Ownership และ safe errors | [Expense validation fixture](../../apps/frontend/test/e2e/expense-validation-fixture.ts): ผู้ใช้เห็นเฉพาะ accounts/categories/recent ของตน; แยก foreign account กับ foreign category ทีละ field และตรวจทั้งสองทิศทาง; foreign/nonexistent IDs ตอบ public error code/message/fieldErrors เหมือนกัน; reload ทั้งสอง context แล้วยอดและรายการไม่เปลี่ยน |
| Mobile preferences, focus และ responsive — TXN-06/15/16 | Expense fixture: บัญชีล่าสุด/ลำดับหมวดหลัง reload, amount focus/inputMode และ controls/no overflow ที่ 390×844, 768×1024, 1024×768, 1440×900 พร้อม screenshots |
| Regression และ concurrency/rollback | [Income fixture](../../apps/frontend/test/e2e/income-fixture.ts), Auth/account fixtures และ [FT-11A validation](ft-11a-validation.md); database tests ครอบคลุม locking/idempotency/rollback, ownership และ balance range แยกจาก browser tests |

## ผล validation ของรอบนี้

Branch: `codex/par-171-ft-11c-expense-validation` จาก `main` ที่ `8390acf` ไม่มี production code, dependencies, schema หรือ generated contracts เปลี่ยนในรอบนี้ รักษา `TDG.md` เดิมของผู้ใช้ไว้นอกงาน

| Check | ผลจริง |
|---|---|
| TypeScript, focused ESLint และ Playwright discovery | ผ่าน; discovery ยังคง 10 tests ใน 2 files |
| `bash infra/app.sh check --database` | ผ่านบน Windows/Git Bash: production Bash syntax, Go formatting/vet/unit/PostgreSQL integration/API+migrator builds, generated contract drift, Vitest 230/230 ใน 50 files, ESLint และ Next.js production TypeScript/standalone build |
| HTTPS Preview rebuild/smoke | ผ่าน: Preview images/build/start และ verified TLS, Web/assets, liveness/readiness 200, routing และ safe error envelope |
| Enabled full E2E | `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1 --output=test-results/ft-11c-enabled` ผ่าน 9 scenarios ใน 1.3 นาที; ข้าม disabled scenario 1 รายการตาม mode รวม Income/Expense, reload, validation/conflict/isolation สองทิศทาง, Auth/account guards และ status/CSP/headers |
| Disabled full E2E | เปลี่ยนเฉพาะ Preview API เป็น `AUTH_SIGNUP_ENABLED=false`; `SIGNUP_E2E_MODE=disabled corepack pnpm test:e2e --workers=1 --output=test-results/ft-11c-disabled` ผ่าน 6 scenarios ใน 4.6 วินาที ข้าม enabled scenarios 4 รายการตาม mode |
| Screenshots | เปิดตรวจภาพ Expense ทั้งสี่ viewport แบบ manual; labels/controls อ่านได้และไม่ล้นแนวนอน Chromium viewport ไม่แทน Safari/อุปกรณ์จริง |
| Linux/race/GitHub Actions ของ branch นี้ | ยังไม่ได้รัน |
| Safari/iPad/อุปกรณ์จริง และเจ้าของตรวจรับ | ยังไม่ได้ตรวจรับ |

ผล CI ของ FT-11B เป็นหลักฐานของ revision ก่อนหน้า ไม่ใช่ผลของ tests ที่เพิ่มใน branch นี้ รายละเอียด historical local runs ที่พบ Sign Up 429 อยู่ใน FT-11B validation; ไม่ใช้ผลบางส่วนแทน full enabled suite

รอบ enabled แยก rate-limit keys ด้วย random `PREVIEW_AUTH_RATE_LIMIT_HMAC_SECRET` ผ่าน environment ของคำสั่ง Preview ตามวิธีที่บันทึกไว้ใน [Local Development](../../infra/README.md) ไม่เปลี่ยน attempts/window, ไม่ลบ counters/volumes และไม่แก้ `infra/.env.local` หลัง enabled จบ เริ่ม API ใน disabled mode ด้วย key จากไฟล์เดิม แล้วหลัง disabled จบคืน Sign Up เป็นค่า default true ด้วย Compose `up -d --no-deps --wait api-preview`; smoke/readiness ผ่านอีกครั้ง Lifecycle/database checks จบก่อน browser tests และไม่มีการเปลี่ยน services ระหว่าง suite

Artifacts อยู่ใต้ `apps/frontend/test-results/ft-11c-enabled/` และ `apps/frontend/test-results/ft-11c-disabled/` (local ignored output) รวม Expense/Income/account screenshots และผล Playwright รอบนี้ไม่ใช้ temporary harness หรือ `SIGNUP_E2E_MODE=skip` แทน enabled acceptance ตรวจ Markdown, relative links และ diff แบบ manual ผลรวมพร้อมให้เจ้าของทดลองตรวจรับ; ยังไม่ปิด FT-11C/parent FT-11 และยังไม่ได้ส่ง branch นี้ไป GitHub Actions

## Checklist สำหรับเจ้าของตรวจรับ

- [ ] ทดลอง Expense 250.25 บาทจากยอด 1,150.75 บาท เห็น 900.50 บาทและรายการเดิมหลัง reload
- [ ] ทดลองบันทึกเกินยอดคงเหลือ เห็น Warning และยอด/รายการถูกต้องหลัง reload
- [ ] ทดลอง lost-response retry/navigation และ validation โดยไม่สร้างรายการซ้ำ
- [ ] ตรวจบัญชีล่าสุด ลำดับหมวด focus/แป้นจำนวนเงิน และ layout บนอุปกรณ์ที่ใช้จริง
- [ ] ตรวจ Safari/iPad จริงและบันทึกผล; Chromium viewport ไม่ถือเป็นหลักฐาน Safari/อุปกรณ์จริง
- [x] ยืนยันผลรวมก่อนปิด FT-11C/parent FT-11 — เจ้าของตรวจรับและอนุมัติสร้าง PR พร้อม squash merge เมื่อ 1 ตุลาคม 2026

## การตรวจรับของเจ้าของ — 1 ตุลาคม 2026

เจ้าของยืนยันในแชตงานนี้ว่า “ตรวจรับและให้ PR และ squash and merge ได้” จึงตรวจรับผลรวมและอนุมัติส่งมอบผ่าน PR โดยรอ CI/review ของ revision ที่ส่งก่อน merge รายการ manual scenarios ด้านบนคงตามหลักฐานที่มี Safari/iPad/อุปกรณ์จริงยังไม่มีผลทดสอบในรอบนี้; การยืนยันของเจ้าของไม่ใช่หลักฐานว่าได้รัน scenarios เหล่านั้นแล้ว

ตารางผล local วันที่ 30 กันยายนเป็น historical evidence ก่อนส่ง PR ผล CI และสถานะ merge ของรอบส่งมอบให้ดู PR ที่เชื่อมกับ PAR-171 ใน Linear

Transaction list เต็มอยู่ FT-12 ส่วน Budget/Reports และ production deployment อยู่นอกขอบเขตงานนี้
