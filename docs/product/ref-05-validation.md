# REF-05 validation

งาน [PAR-214 / REF-05](https://linear.app/parinyadagon/issue/PAR-214) เพิ่ม authoritative reconciliation ของ deleted IDs ใน Transactions frontend โดยใช้ transitions จาก REF-03. ผลอัตโนมัติแยกจาก owner acceptance; หยุดก่อน merge ตามคำขอเจ้าของ.

หลักฐานการรันเดิมทั้งหมดใน `docs/product/evidence/ref-05` ได้แก่ JSON, LOG, PNG และ TXT ย้ายไป attachment `ref-05-run-evidence-complete.zip` ใน [PAR-214](https://linear.app/parinyadagon/issue/PAR-214) แล้ว ลิงก์หลักฐานด้านล่างเปิด issue นี้และระบุชื่อไฟล์ที่ต้องค้นใน archive ผลตรวจเดิมไม่เปลี่ยนและไม่มีการรันตรวจซ้ำในการย้ายนี้

หลักฐานจากการรันใหม่จัดเก็บตาม [กติกาหลักฐานการรัน](../../AGENTS.md#การจัดเก็บหลักฐานการรัน)

## Protocol ที่มี implementation

`TransactionLifecycleProvider` ใต้ authenticated layout ถือ read-admission revision, session identity และ `ReadonlySet<string>` ของ pending deletions. List และ Income/Expense Containers ถือ snapshot แบบ `initial` หรือ `browser` ที่มี stamp ของตัวเอง. Presentational Components รับ props เท่านั้น; form draft, schema, frozen intent และ retry ยังมีเจ้าของและ lifetime เดิม.

1. Delete/Undo ที่ยืนยันสำเร็จเปลี่ยน fence แบบ synchronous. ทุก explicit Provider refresh เปลี่ยน read-admission revision ก่อนรอ invalidation หลังตรวจ epoch/ended รวม 410, confirmed-gone recovery และ invalidation retry. Revision นี้เป็น read generation ไม่ใช่ server version หรือจำนวน ledger mutations.
2. หลัง revision เปลี่ยนครั้งแรก uncorrelated initial/RSC ไม่มีสิทธิ์แทน browser snapshot ตลอด Provider session แม้ IDs ว่างแล้ว. Same-query RSC ที่มาช้าไม่ reset attempt, abort read ปัจจุบัน หรือทิ้ง filter draft.
3. `reconcile` จับ session/revision ก่อนเรียก browser reader ใหม่. รับผลได้เมื่อ signal ยังไม่ abort และ stamp ยังตรงก่อน commit เท่านั้น. Read ที่ failed, delayed จนถูก supersede หรือมาจาก session เก่าไม่ acknowledgment.
4. เมื่อรับ fresh read ได้ ให้ commit stamped snapshot และ retire pending IDs โดยไม่เปลี่ยน revision. Consumer อื่นที่ยังถือ snapshot เก่าตรวจ stamp ของตัวเอง จึงไม่กลับมาแสดงเพียงเพราะ Set ถูกล้าง.
5. Filter/page/recent ที่ไม่พบ ID ไม่ใช่หลักฐาน global absence. ความปลอดภัยของ retirement มาจาก read ที่เริ่มหลัง confirmation และการปฏิเสธข้อมูลเก่าทุกทาง. Fresh server authority อาจมี ID ที่ถูก Undo จาก client อื่นได้.
6. Undo success ล้าง ID ที่เกี่ยวข้องและ invalidate old reads. Timer expiry และ 410 retire capability แต่ไม่ล้าง ID เอง. Session reset ล้าง IDs และปิด admission ของ instance เดิม. List ใช้ total จาก admitted server page ตรง ๆ โดยไม่หักซ้ำ.

ไม่ได้เพิ่ม persisted cache, backend endpoint หรือ generated contract. ไม่อ้าง performance improvement. ระหว่าง outage หรือไม่มี consumer ทำ successful authoritative read จะคง IDs ที่ยังไม่ยืนยันไว้ ไม่มี TTL หรือ hard cap ที่ทิ้ง protection. หลัง read generation เปลี่ยน การเข้า list/Income/Expense ต้อง browser read เพิ่มเพื่อกัน uncorrelated RSC.

## Design และ review

เลือก scalar fence กับ stamped local snapshots หลังเทียบสามแบบกับ per-ID probes และ reader leases. Probes เพิ่ม reads ตามจำนวน deletions และยังต้องกัน stale RSC; leases เพิ่ม registry/unmount semantics ที่ scope นี้ไม่ต้องใช้. ใช้หลัก Model the Domain เพื่อรวม Set/fence/snapshot admission, Type System Discipline เพื่อแยก initial/browser และ Laziness Protocol เพื่อเลี่ยง cache/registry. หลัก Prove It Works ให้ตรวจ actual HTTPS Preview และ mutation sensitivity ของ tests.

Independent reviewers เป็น agent แยกจากผู้ implement แต่ใช้ `gpt-6.1-sol` high โมเดลเดียวกันตาม AGENTS.md. Review พบ refresh notification ที่ขาดใน 410/404 recovery แล้วแก้ที่ Provider refresh entry เดียว. Final correctness review ผ่าน ไม่มี P1/P2 ค้าง. No-comments ลบ comment ใหม่หนึ่งบรรทัด; final scan 13 source/test files ไม่มี comments หรือ suppressions ใหม่. Root ตรวจ source hashes ตรงกับ reviewer ก่อน final checks ดู [check record ใน `checks.json`](https://linear.app/parinyadagon/issue/PAR-214).

Throughput checkpoint เริ่มจากอ่าน source/issue/dependencies และ baseline ก่อน fan-out. ใช้สาม design agents และ independent cross-judge แบบ read-only; ให้หนึ่ง writer ถือ exclusive branch เพราะ Provider protocol กับ consumers ต้องเปลี่ยนพร้อมกัน. ไม่แยก writers ที่เขียน shared state เดียวกันตามหลัก Separate Before Serializing Shared State. หลัง writer คืน branch และหยุดแล้ว root รัน suites, browser, docs และ delivery. ไม่มี product decision ค้าง; Architect Agree ไม่ได้ร้องขอ และ design ไม่ contested จึงไม่เรียก interrogate.

## Test cases ของ issue

| Test case | ผลปัจจุบัน | หลักฐาน |
|---|---|---|
| Delete แล้ว stale initial/RSC ไม่คืนรายการ | ผ่าน | Provider/List integration ก่อนและหลัง prune; [actual same-query RSC replay ใน `ref05-browser-evidence.json`](https://linear.app/parinyadagon/issue/PAR-214) และ filter draft คงอยู่ |
| Authoritative fresh snapshot อนุญาต prune | ผ่าน | [Read-state tests](../../apps/frontend/features/transactions/lifecycle/transaction-read-state.test.ts) จับ stamp ก่อนเริ่ม read และตรวจ Set จาก 1,000 IDs เป็น 0; browser แสดง fresh server page |
| Refresh failure/delay คง tombstone | ผ่าน | Tests ตรวจ failure/abort/pre-Delete/Undo/redelete response/invalidation retry; [actual abort และ explicit retry ใน `ref05-browser-evidence.json`](https://linear.app/parinyadagon/issue/PAR-214) โดย stale row ไม่คืน |
| Undo success คืนรายการและล้าง ID | ผ่าน | Tests ตรวจ Set โดยตรงและ 410 external-restore/404 recovery ทั้ง live/expired; browser Undo อ่าน API version 3 จริง |
| หลาย deletions ไม่คง state เกิน lifetime จำเป็น | ผ่าน | Tests ตรวจ 1,000 pending IDs retire หลัง fresh read โดย revision ยังอยู่; [actual independent capabilities ใน `ref03-regression-evidence.json`](https://linear.app/parinyadagon/issue/PAR-214) ของสอง deletions |
| Reset ล้าง IDs และ total ไม่ถูกหักซ้ำ | ผ่าน | Provider tests ตรวจ Set/late response; [actual logout 204/read 401/document reset ใน `session-reset-evidence.txt`](https://linear.app/parinyadagon/issue/PAR-214); browser total ตรงกับ raw API |

Tests ที่ตรวจ internal Set และ cross-consumer stamps ไม่ใช้ DOM absence แทนหลักฐาน prune. Browser ตรวจ behavior กับ server จริง; ไม่อ้างว่า browser อ่าน private Set ได้. Late successful response หลัง reset และ spent-token 410 จาก external restore ตรวจใน component tests; browser regression ตรวจ logout/401 และ real expired-token 410 แยกกัน.

## Checks

Baseline ก่อนแก้ผ่าน 4 files / 45 tests. Focused implementation รอบแรกผ่าน 6 files / 108 tests; หลังรวม refresh invalidation และเพิ่มสอง 404 cases รอบ Provider/integration ผ่าน 2 files / 39 tests. Typecheck, lint และ diff check ผ่านในรอบ delegate. รอบเพิ่ม tests ครั้งแรกมี locator ไม่เฉพาะเจาะจงหนึ่งข้อ แก้ test locator แล้วผ่าน ไม่ใช่หลักฐาน production defect.

Temporary mutants สองแบบทำให้ tests ไม่ผ่านตามคาด ได้แก่ [รับ initial หลัง fence เปลี่ยน ใน `mutation-initial-admission.log`](https://linear.app/parinyadagon/issue/PAR-214) และ [ไม่ clear Set หลัง acknowledgment ใน `mutation-set-retirement.log`](https://linear.app/parinyadagon/issue/PAR-214). แต่ละรอบเลือก test เดียว อีก 6 tests จึง skipped ตาม filter. Restore source กลับครบก่อน final green checks. หลัก Test Behavior, Not Implementation ทำให้ตรวจทั้งการปฏิเสธข้อมูลเก่าและ retirement ไม่ใช้ assertion ของ shape อย่างเดียว.

| คำสั่ง/การตรวจ | ผลจริง | หลักฐาน |
|---|---|---|
| `corepack pnpm test` | ผ่าน static 4 files / 175 tests และ runtime 83 files / 636 tests รวม 811 tests; เพิ่ม 19 behavior tests | [log ใน `frontend-test.log`](https://linear.app/parinyadagon/issue/PAR-214) |
| `corepack pnpm typecheck` | ผ่าน exit 0 | [log ใน `frontend-typecheck.log`](https://linear.app/parinyadagon/issue/PAR-214) |
| `corepack pnpm lint` | ผ่าน zero-warning และ deprecated API/package gates; ESLint 9 dependency exception เดิม | [log ใน `frontend-lint.log`](https://linear.app/parinyadagon/issue/PAR-214) |
| `corepack pnpm build` | ผ่าน Next.js 16.3.4 production build exit 0 | [log ใน `frontend-build.log`](https://linear.app/parinyadagon/issue/PAR-214) |
| `bash infra/app.sh preview` | Linux container rebuild/start ผ่านจาก worktree REF-05 | [log ใน `preview-build.log`](https://linear.app/parinyadagon/issue/PAR-214), [image record ใน `checks.json`](https://linear.app/parinyadagon/issue/PAR-214) |
| `bash infra/app.sh smoke --mode preview` | ผ่าน TLS/web/assets/liveness/readiness/routing/error envelope | [log ใน `preview-smoke.log`](https://linear.app/parinyadagon/issue/PAR-214) |
| Playwright REF-05 และ existing REF-03 specs, `--workers=1` | ผ่าน 2/2 tests รอบแรก 48.2s; รอบเก็บ JSON attachments ผ่านซ้ำ 47.5s | [final log ใน `browser.log`](https://linear.app/parinyadagon/issue/PAR-214), [REF-05 7 scenarios ใน `ref05-browser-evidence.json`](https://linear.app/parinyadagon/issue/PAR-214), [REF-03 regression ใน `ref03-regression-evidence.json`](https://linear.app/parinyadagon/issue/PAR-214) |

รัน Frontend จาก `apps/frontend` บน Windows และ infrastructure ผ่าน Git Bash. Browser ใช้ Chromium กับ HTTPS Preview, Go API และ PostgreSQL จริง; REF-05 ใช้ viewport 390×844. Opt-in `REF05_E2E=1` และ credentials ของ dedicated local fixture ผ่าน environment; REF-03 regression ใช้ fixture เดียวกันผ่าน environment ของตนเอง. ไม่ export credentials, tokens, cookies, IDs, raw RSC หรือ financial payloads. RSC replay เป็น payload จริงที่จับก่อน target Delete และใช้ matching query/router tree. Fault injection อีกแบบ abort browser list read; ไม่มี fabricated success response. ปิด auth trace/video/screenshots; [ภาพหลักฐาน ใน `results-heading.png`](https://linear.app/parinyadagon/issue/PAR-214) ตัดเฉพาะหัวข้อ results.

Root ทำ deslop/diff check, อ่าน Markdown และเทียบ TXN-09/10/25–28 กับ PRD. ตรวจ relative targets และ render styled HTML ทั้งสอง workflows ที่ 390/1440px; prose/footer ที่เพิ่มไม่ล้น viewport และ SVG ใช้ scroll container เดิมบนจอแคบ. Checker รอบแรกจับ link ที่มี parentheses ผิด แก้ parser แล้วตรวจผ่านโดยไม่แก้ source link. ก่อนส่ง PR เดิม Log artifacts ตัด trailing whitespace และแทน local worktree path; คงผลคำสั่งจริงไว้.

ข้อจำกัด: ไม่รัน backend full/unit/database/race suites เพราะ backend ไม่เปลี่ยน; ไม่รัน Safari หรือ physical mobile device. Linux Preview build/browser ผ่าน แต่ไม่ใช้แทน GitHub Actions; ผล CI ล่าสุดอยู่ใน PR/Linear. Owner acceptance ยังไม่ได้เกิดขึ้น.

## เกณฑ์ตรวจรับ

- [x] ส่งมอบ scoped implementation และ regression tests พร้อมหลักฐานจริงครบ.
- [x] ส่ง implementation/tests/docs/evidence ชุดเดียวใน PR เดิมที่อ้างอิงจาก Linear; ปัจจุบันหลักฐานเดิมจาก `docs/product/evidence/ref-05` ทั้งหมดอยู่ใน attachment ของ PAR-214; generated output ไม่ได้รับผล.
- [x] Checks ที่ตรง scope ผ่านและแยกผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รันตามจริง.
- [ ] Owner ยืนยันผลและ limitations ก่อนปิด Task; parent ยังรอ owner acceptance ผลรวม.

## แหล่งอ้างอิง

- [PRD](prd-thai.md), [Frontend Architecture](../architecture/frontend-architecture.md)
- [Delete/Undo workflow](workflows/10-delete-undo/README.md), [Transaction List workflow](workflows/13-transaction-list/README.md)
- [Frontend README](../../apps/frontend/README.md), [Local Development](../../infra/README.md)
