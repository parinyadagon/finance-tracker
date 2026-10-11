# REF-04 validation

ผลของ [PAR-213 REF-04](https://linear.app/parinyadagon/issue/PAR-213) วันที่ 11 ตุลาคม 2026 บน `codex/par-213-form-orchestration` จาก `main` ที่ `741113e` อ่าน description, comments และ relations ของ Task, [parent PAR-202](https://linear.app/parinyadagon/issue/PAR-202) และ [prerequisite PAR-210](https://linear.app/parinyadagon/issue/PAR-210) ก่อนแก้ production code REF-01 merge และ Done แล้ว ส่วน REF-04 ไม่มี comments เดิมในรอบที่เริ่มอ่าน

หลักฐานการรันเดิมทั้งหมดใน `docs/product/evidence/ref-04` ได้แก่ JSON, LOG และ PNG ย้ายไป attachment `ref-04-run-evidence-complete.zip` ใน [PAR-213](https://linear.app/parinyadagon/issue/PAR-213) แล้ว ลิงก์หลักฐานด้านล่างเปิด issue นี้และระบุชื่อไฟล์ที่ต้องค้นใน archive ผลตรวจเดิมไม่เปลี่ยนและไม่มีการรันตรวจซ้ำในการย้ายนี้

หลักฐานจากการรันใหม่จัดเก็บตาม [กติกาหลักฐานการรัน](../../AGENTS.md#การจัดเก็บหลักฐานการรัน)

## Implementation และขอบเขต

[Income Container](../../apps/frontend/features/transactions/income/income-page-content.tsx) และ [Expense Container](../../apps/frontend/features/transactions/expense/expense-page-content.tsx) ใช้ `useTransactionFormOrchestration` ร่วมกันสำหรับ outcome consumption, read lock/reload, reset, local feedback และ entry/server-error focus RHF, schema binding, initial draft, views storage, account accessor, ordered field map, ข้อความ, API wiring และ View composition ยังคงอยู่ใน Container ของแต่ละ operation

Provider สอง contexts อยู่ใต้ authenticated layout ตามเดิม Pending/unresolved intent ยังถือ frozen payload/key/raw draft/options ข้าม client navigation Hook ไม่สร้าง Context, cache หรือ canonical payload ใหม่ `prepareSubmit` ตรวจ synchronous read lock แล้วล้าง local feedback ก่อน Container เรียก `start` เดิม Retry ยังคงเรียก Provider โดยตรง

Success consume หลัง microtask และ mounted guard ใช้ clock ขณะ consume กับบัญชีที่ยังอยู่ใน views ก่อน reload เพื่อ reset จากนั้นแสดง notice, refresh route และ reload views Rejected outcome คืน raw draft แล้ว map fields ตามลำดับ account, category, amount, occurredAt และ note การ focus รอจน controls ปลดล็อก Read failure เก็บ views และ intent เดิม ไม่เริ่ม mutation ใหม่

API, schema/generated contracts, PRD และ workflow behavior ไม่เปลี่ยน จึงไม่แก้ Mermaid หรือ styled HTML งานนี้ไม่รวม generic form framework, การรวม contexts, Edit หรือ Delete/Undo refactor

## เหตุผลของโครงสร้าง

เปรียบเทียบสาม design candidates ด้วย `gpt-6.1-sol` high ตาม AGENTS.md Candidate A ให้ hook ถือ views และ RHF Candidate B ใช้ form callbacks ส่วน Candidate C derive controller types จาก intent factory และรับ RHF methods ที่ต้องใช้เท่านั้น Independent cross-judge เลือก C เช่นเดียวกับผู้ implement

ใช้ C เป็นฐานและเลือก `prepareSubmit` จาก B เพื่อรักษา snapshot/create/start wiring ใน Container ยอมรับ callbacks สำหรับความต่างของ operation แลกกับการไม่ย้าย schema ไปเป็น form configuration Hook derive state/outcome จาก factory เดิมและมี writer ของ views ผ่าน read-success setter เพียงจุดเดียว ไม่คัดลอก union หรือสร้าง adapter layer เพิ่ม

หลัก Model the Domain ทำให้ common lifecycle อยู่ใน hook เดียว หลัก Type System Discipline ให้ derive controller และผูก field paths กับ RHF input หลัก Laziness Protocol จำกัด extraction ให้สอง consumers จริงและรักษา maps/copy เดิม หลัก Prove It Works ให้ pin behavior ก่อนย้ายและตรวจฟอร์มกับ Go API/PostgreSQL จริงหลังย้าย

## Test cases ของ issue

[Characterization suite](../../apps/frontend/test/transaction-form-orchestration.test.tsx) ผ่าน **18/18** ก่อนเปลี่ยน production code Existing Income/Expense/schema/HTTP/navigation/intent tests ผ่าน **10 files / 67 tests** ก่อน extraction เช่นกัน

| Test case | สถานะ | หลักฐาน |
|---|---|---|
| Income/Expense success reset fields และ refresh views เดิม | ผ่าน | pin clock/account และ browser replay/reset/read recovery; [ภาพ Income ใน `income-mobile-settled.png`](https://linear.app/parinyadagon/issue/PAR-213), [ภาพ Expense ใน `expense-mobile-settled.png`](https://linear.app/parinyadagon/issue/PAR-213) |
| Validation map account/amount/date/note และ focus ถูก field | ผ่าน | Go API ตอบ 422 จริงครบ account/category/amount/occurredAt/note ต่อ operation; focus และ raw draft ถูกต้อง และ ledger ไม่เปลี่ยน; [browser matrix ใน `ref04-redacted-evidence.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| Unknown/retry ใช้ frozen intent และ key เดิม | ผ่าน | commit สำเร็จก่อนทำ response loss แล้ว explicit replay ได้ key/body/id เดิมและ 201 ทั้งสองครั้ง มี ledger row เดียว; [replay evidence ใน `ref01-replay-redacted-evidence.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| Reload failure แสดง recovery โดยไม่เปลี่ยน intent/options | ผ่าน | browser abort read ขณะ unresolved แล้ว draft/options ยังล็อก; หลัง replay สำเร็จ read failure recovery โหลด row/balance ได้โดยไม่มี POST เพิ่ม; [browser matrix ใน `ref04-redacted-evidence.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| เปลี่ยน type/navigation รักษา operation intent แยกกัน | ผ่าน | existing real-Preview intent test ตรวจสอง unresolved contexts, client navigation, explicit replay, full reload และ session reset; [ผลรัน ใน `browser-first.log`](https://linear.app/parinyadagon/issue/PAR-213), [ledger/session evidence ใน `ref01-redacted-evidence.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| Mobile amount focus และ Container/Presentational ไม่ regression | ผ่าน | Chromium viewport 390×844 focus amount หลัง hydration ทั้งสอง operation ไม่มี horizontal overflow; [browser matrix ใน `ref04-redacted-evidence.json`](https://linear.app/parinyadagon/issue/PAR-213), static boundaries ผ่านใน [test log ใน `frontend-test-final.log`](https://linear.app/parinyadagon/issue/PAR-213) |

## Checks และหลักฐาน

รอบ pin แรกผ่าน 10/14 และไม่ผ่าน 4 จาก test assumptions ได้แก่ไม่มี hidden account input, refresh mock ต้อง clear ต่อ case และ DateTimePicker focus เวลาเมื่อวันที่ยัง valid แก้ tests ให้ตรงพฤติกรรมเดิมก่อนเปลี่ยน implementation แล้วผ่าน 14/14 เพิ่ม ordered-errors/read-lock cases อีกสี่กรณีและผ่าน 18/18 ไม่ใช้ test failure รอบนี้เป็นหลักฐาน production defect

| คำสั่ง/การตรวจ | ผลจริง | หลักฐาน |
|---|---|---|
| `pnpm lint` | ผ่าน exit 0; มี known dependency exception ของ ESLint 9 เดิม | [log ใน `frontend-lint-final.log`](https://linear.app/parinyadagon/issue/PAR-213) |
| `pnpm typecheck` | ผ่าน exit 0 | [log ใน `frontend-typecheck-final.log`](https://linear.app/parinyadagon/issue/PAR-213) |
| `pnpm test` | ผ่าน static 4 files / 175 tests และ runtime 81 files / 617 tests รวม 792 tests | [log ใน `frontend-test-final.log`](https://linear.app/parinyadagon/issue/PAR-213) |
| `pnpm build` | ผ่าน exit 0, Next.js 16.3.4 production build | [log ใน `frontend-build-final.log`](https://linear.app/parinyadagon/issue/PAR-213) |
| `pnpm exec playwright test --list` | พบ 34 tests / 6 files; discovery เท่านั้น | [check record ใน `checks.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| `bash infra/app.sh preview` | rebuild/start ผ่าน exit 0 จาก worktree REF-04 | [image/context record ใน `checks.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| `bash infra/app.sh smoke --mode preview` | ผ่าน TLS/web/assets/liveness/readiness/routing/error envelope | [log ใน `preview-smoke.log`](https://linear.app/parinyadagon/issue/PAR-213) |
| Playwright `transaction-intent.spec.ts` พร้อม `REF01_E2E=1` | ผ่าน 1 test / 22.1s ในรอบแรก | [log ใน `browser-first.log`](https://linear.app/parinyadagon/issue/PAR-213) |
| Playwright `transaction-form-orchestration.spec.ts` พร้อม `REF04_E2E=1` | รอบสุดท้ายผ่าน 1 test / 6.4s; 18 scenario records ผ่าน | [log ใน `browser-ref04.log`](https://linear.app/parinyadagon/issue/PAR-213), [matrix ใน `ref04-redacted-evidence.json`](https://linear.app/parinyadagon/issue/PAR-213) |
| หลังแก้ browser assertions: scoped ESLint และ `pnpm typecheck` | ผ่าน exit 0 ทั้งคู่ | [check record ใน `checks.json`](https://linear.app/parinyadagon/issue/PAR-213), [typecheck log ใน `final-fixture-typecheck.log`](https://linear.app/parinyadagon/issue/PAR-213) |

รันคำสั่ง Frontend จาก `apps/frontend` ผ่าน `corepack pnpm` และ infrastructure ผ่าน Git Bash บน Windows ใช้ Chromium, HTTPS Preview, Go API และ PostgreSQL จริง Route interception ส่ง payload ที่ผิดไป API เพื่อรับ validation จริง และทำ response loss หลัง API commit แล้ว ไม่มี fabricated success/error response เก็บเฉพาะ redacted evidence ไม่บันทึก credentials, cookies, raw idempotency keys หรือ payloads

Full lint รอบแรกไม่ผ่าน named-object-type rule สองจุดใน test ใหม่ แก้เป็น type alias โดยไม่เปลี่ยน assertions แล้ว full checks ผ่าน Browser REF-04 สองรอบแรกไม่ผ่าน assertion ของ category/account text เพราะ `textContent` รวม icon `▼` แต่ `innerText` ไม่รวม แก้ให้ตรวจ placeholder state และ `select-value` ที่แสดงผลจริง แล้วผ่านโดยไม่แก้ production code ดู [รอบแรก ใน `browser-first.log`](https://linear.app/parinyadagon/issue/PAR-213) และ [รอบสอง ใน `browser-second.log`](https://linear.app/parinyadagon/issue/PAR-213)

Preview attempt แรกถูก checkout ownership guard ปฏิเสธ จึงหยุดชุดเดิมด้วยคำสั่ง `down` จาก checkout เจ้าของที่เก็บ database/CA volumes แล้ว rebuild จาก worktree นี้ ทั้ง API และ web image/context บันทึกไว้ใน check record

Independent correctness และ comment review ใช้ reviewer แยกจาก implementer ด้วย `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS.md ไม่พบ actionable findings หรือ comments/suppressions ใหม่ Review ตรวจ source และ logs; root เป็นผู้ execute final checks/browser ไม่ใช้ review verdict แทน owner acceptance

ก่อนส่ง PR เดิม Log artifacts ตัด trailing whitespace และ blank lines ท้ายไฟล์เพื่อผ่าน diff check โดยคงข้อความและผลคำสั่ง ตรวจ Markdown/PRD scope, relative links 271 targets มีอยู่จริง และ staged diff ผ่าน ไม่มีไฟล์งานอื่นรวมใน commit

ข้อจำกัด: ไม่รัน backend full/unit/race suites เพราะไม่มี backend changes; ไม่ตรวจ Linux, Safari หรือ physical mobile device New characterization ไม่แยกทดสอบ Strict Mode/callback identity churn, submit ใน turn เดียวกับ read ตอน idle และ queued-consume timing แบบ microtask probe ตรวจส่วนเหล่านี้ด้วย source equivalence กับ baseline และ existing lifecycle/navigation coverage ตามขอบเขต ไม่อ้างเป็น standalone runtime proof Owner review ยังไม่ได้เกิดขึ้น และ CI แสดงผลล่าสุดที่ PR/Linear โดยไม่ใช้ local checks แทน CI

## เกณฑ์ตรวจรับ

| เกณฑ์จาก issue | สถานะ |
|---|---|
| ผลในขอบเขตพร้อม behavioral regression tests | ผ่าน; test cases 6/6 พร้อม browser/ledger evidence ด้านบน |
| หนึ่ง PR ครบ implementation/tests/generated ที่ได้รับผล/docs | การส่งมอบเดิมครบใน PR เดียวที่อ้างอิงจาก Linear; ปัจจุบันหลักฐานเดิมจาก `docs/product/evidence/ref-04` ทั้งหมดอยู่ใน attachment ของ PAR-213; generated contracts ไม่ได้รับผล รวม AGENTS.md ของเจ้าของเป็น commit แยกในรอบเดิม |
| Checks ตรงขอบเขตพร้อมผลและหลักฐาน | ผ่าน checks ที่รันจริงตามตาราง; ข้าม/ยังไม่ได้รันตามข้อจำกัด |
| Owner review ยืนยันผลและ limitations ก่อนปิด Task/parent | รอเจ้าของยืนยัน; agent review ไม่แทน owner acceptance |

## แหล่งอ้างอิง

- [PRD](prd-thai.md), TXN-21 ถึง TXN-24 และ validation rules
- [Frontend Architecture](../architecture/frontend-architecture.md), Container/Presentational และ provider lifetime
- [Create Income/Expense workflow](workflows/07-create-income-expense/README.md)
- [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md)
