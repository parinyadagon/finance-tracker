# REF-03 validation

ผลของ [PAR-212](https://linear.app/parinyadagon/issue/PAR-212) วันที่ 11 ตุลาคม 2026 บน `codex/par-212-lifecycle-state` จาก main `829bc7d`. อ่าน description, comments และ relations ของ PAR-212, [parent PAR-202](https://linear.app/parinyadagon/issue/PAR-202) และ [PAR-214](https://linear.app/parinyadagon/issue/PAR-214) ก่อน implement. ทั้งสาม issue ไม่มี comments ในรอบที่อ่าน. PAR-212 ไม่มี prerequisite และเป็น dependency ของ PAR-214.

หลักฐานการรันเดิมทั้งหมดใน `docs/product/evidence/ref-03` ได้แก่ JSON และ PNG ย้ายไป attachment `ref-03-run-evidence-complete.zip` ใน [PAR-212](https://linear.app/parinyadagon/issue/PAR-212) แล้ว ลิงก์หลักฐานด้านล่างเปิด issue นี้และระบุชื่อไฟล์ที่ต้องค้นใน archive ผลตรวจเดิมไม่เปลี่ยนและไม่มีการรันตรวจซ้ำในการย้ายนี้

หลักฐานจากการรันใหม่จัดเก็บตาม [กติกาหลักฐานการรัน](../../AGENTS.md#การจัดเก็บหลักฐานการรัน)

## Implementation และขอบเขต

[Lifecycle model](../../apps/frontend/features/transactions/lifecycle/lifecycle-state.ts) แทน boolean combinations ด้วย phase. [Provider](../../apps/frontend/features/transactions/lifecycle/transaction-lifecycle-provider.tsx) ยังคงเป็นเจ้าของ state ใต้ authenticated layout และเปลี่ยน entry ด้วย functional setter ที่รับ current entry.

| State | Phase และสิทธิ์ |
|---|---|
| Delete dialog | ready ยืนยันลบได้, deleting รอ mutation, needs-read ต้องอ่านล่าสุด, reading รอ read, gone กลับรายการล่าสุด |
| Undo operation | ready ส่ง Undo ได้เมื่อ capability ยัง live, undoing รอ mutation, needs-read ต้องตรวจล่าสุด, reading รอ read |
| Undo capability | live มี token ใน memory, expired ไม่มี token property และส่ง Undo ไม่ได้ |

`expireUndo` ลบ idle entry เมื่อหมดเวลา แต่รักษา in-flight/recovery entry โดยเปลี่ยน capability เป็น expired. `settleUndo` ใช้ current capability กับ monotonic deadline จึงไม่คืน token จาก snapshot ก่อน request. Pending phase ไม่มี failure และ recovery phase ต้องมี failure. Views derive labels/disabled state จาก phase และรับข้อมูล/callbacks ผ่าน props.

คง synchronous Delete lock, per-ID Undo locks, generation guard, abort controllers, read-before-explicit-retry, focus และข้อความเดิม. Deadline ยังใช้ `performance.now()` กับ server remaining window ที่ clamp 0–10,000 ms. API, generated contracts, token duration, ownership, storage และ workflow behavior ไม่เปลี่ยน. การ prune deleted IDs หลัง authoritative reconciliation อยู่ PAR-214.

## Test cases ของ issue

Baseline [provider characterization](../../apps/frontend/features/transactions/lifecycle/transaction-lifecycle-provider.test.tsx) ผ่าน 27/27 ก่อน refactor และชุดเดียวกันผ่าน 27/27 หลัง refactor. เพิ่ม [pure model tests](../../apps/frontend/features/transactions/lifecycle/lifecycle-state.test.ts) 5 cases รวม token removal และ settlement หลัง expiry. Reviewer รันชุด provider/model แยกผ่าน 32/32.

| Test case | ผล | หลักฐาน |
|---|---|---|
| Delete success ปิด dialog ซ่อน row และสร้าง notice | ผ่าน | Provider tests และ Browser ส่ง Delete ถึง Go API จริง, dialog/row หาย, Undo notice ปรากฏ และ Undo คืน row ที่ version 3 |
| Double Delete/Undo ไม่ส่ง concurrent mutation ซ้ำ | ผ่าน | Provider deferred requests ตรวจ same-tick events ก่อน render; Browser เรียก click สองครั้งใน task เดียว ได้ Delete/Undo อย่างละหนึ่ง request |
| 409/unknown Delete อ่าน latest และยืนยันใหม่ | ผ่าน | Browser PATCH เพิ่ม version จริงก่อน Delete ได้ 409, read แล้ว version 2 ยัง active จนกดยืนยันใหม่; lost committed Delete response อ่าน 404 และไม่ส่งซ้ำหรือสร้าง token |
| Unknown Undo อ่าน latest ก่อน retry | ผ่าน | Browser ตัด response หลัง commit จริง, read ยืนยัน version 3 โดยไม่ replay; อีกกรณี abort ก่อน write, read 404 แล้วจึง explicit retry |
| Expiry/410 ล้าง token และ notices ทำงานแยกกัน | ผ่าน | Model tests ตรวจไม่มี token property หลัง expiry; Provider tests ตรวจ monotonic skew/late response และหก notices; Browser hold Undo จน deadline แล้ว API ตอบ 410, สอง notices Undo แยกกันและใช้ keyboard ได้ |
| Reset/unmount abort reads, ignore late responses และรักษา focus | ผ่าน | Provider deferred matrix ตรวจ reset/unmount ของ Delete read, Undo และ Undo read พร้อม abort และ late suppression; focus/F6/Tab/expiry tests; Browser logout จริงระหว่าง recovery read ได้ 401 แล้ว /login ไม่มี stale notices/success |

Browser document replacement อาจ cancel request. หลักฐาน generation guard และ abort ภายใน Provider มาจาก deferred component tests ไม่ใช่คำยืนยันจาก Browser redirect เพียงอย่างเดียว.

## Checks และการใช้งานจริง

ตำแหน่ง `.audit/par-212/` ในตารางเป็นบันทึกตำแหน่งหลักฐาน local ของรอบตรวจเดิม

| Check ที่รันจริง | ผล |
|---|---|
| Focused baseline และ after-refactor | ผ่าน 27/27 ทั้งสองรอบ; local `.audit/par-212/baseline.log`, `after-refactor.log` |
| Independent focused provider/model | ผ่าน 32/32 ใน 14.30 s; local `.audit/par-212/independent-review.md` |
| `corepack pnpm test --maxWorkers=1` ใน Frontend | ผ่าน 764 tests / 84 files, static 175/4 และ runtime 589/80, exit 0; local `.audit/par-212/frontend-tests-final.log` |
| `corepack pnpm lint` | ผ่าน zero-warning ESLint, typed deprecation และ package gate ตาม exception เดิม, exit 0; local `.audit/par-212/lint-final.log` |
| `corepack pnpm typecheck` | ผ่าน Next route type generation และ tsc, exit 0; local `.audit/par-212/typecheck-final.log` |
| Production Docker build | ผ่าน Dockerfile ที่รัน `pnpm build`, Next compile/typecheck และ standalone image; local `.audit/par-212/docker-build-final.log` |
| Scoped HTTPS Playwright | ผ่าน 1/1 ใน 23.1 s หลัง fixture corrections, รวมแปด evidence assertions; local `.audit/par-212/browser-final.log` |
| `corepack pnpm exec playwright test --list` | ผ่าน collection 32 tests / 4 files, exit 0; local `.audit/par-212/e2e-collection.log` |
| Relative links และ `git diff --check` | ผ่าน 210 relative targets ใน validation/index/Frontend README และไม่มี whitespace error; local `.audit/par-212/doc-links.log` |

Frontend suite รอบแรกได้ static 175 pass และ runtime 559 pass/1 fail จาก Expense HTTP timeout 5 s. รันรอบสุดท้ายโดยจำกัด runtime worker เป็นหนึ่ง ไม่เปลี่ยน timeout หรือ assertions. Lint รอบแรกพบ unused parameters ใน mocks ที่เพิ่ม แก้ให้ใช้ typed function mocks แล้วรันใหม่.

Worktree เรียก Preview lifecycle ตรง ๆ ไม่ผ่าน checkout ownership guard. สร้าง Web image จาก worktree แล้วใช้ API instance แยกจาก image/config เดิม, PostgreSQL Preview เดิม และ Caddy ที่ bind เฉพาะ 127.0.0.1:8443. ไม่แก้ infrastructure source, ไม่ reset volumes และไม่ restart shared services. หลังเก็บหลักฐานหยุด/ลบเฉพาะ containers `par212-web`, `par212-api`, `par212-edge`.

[Scoped Browser spec](../../apps/frontend/test/e2e/transaction-lifecycle-state.spec.ts) opt-in ด้วย dedicated test identity ที่มีบัญชีและ Income category. Trace/video ปิดและไม่ export cookies/CSRF/Undo tokens. ใน Frontend directory เมื่อ HTTPS Preview พร้อมแล้ว:

```powershell
$env:E2E_BASE_URL = 'https://preview.finance-tracker.localhost'
$env:REF03_E2E_USERNAME = '<dedicated test username>'
$env:REF03_E2E_PASSWORD = '<dedicated test password>'
corepack pnpm exec playwright test test/e2e/transaction-lifecycle-state.spec.ts --workers=1
```

Spec สร้างเฉพาะ transactions ที่มี note marker `REF03-<UUID>`, soft-delete fixture ที่ยัง active ผ่าน API ใน finally และปล่อย cleanup worker เดิม purge. Scenario reset จบด้วย logout. [Auth suite](../../apps/frontend/test/e2e/sign-up.spec.ts) เรียก lifecycle checks ก่อน existing scenarios และใช้ context ว่างที่ login สร้าง backend session ใหม่สำหรับ destructive reset หลัง shared-session scenarios.

[Browser evidence ใน `browser.json`](https://linear.app/parinyadagon/issue/PAR-212) คัดเฉพาะชื่อผล assertion จาก Playwright attachments ของ run ที่ผ่าน ไม่มี credentials, tokens, raw payload หรือ cookies. ภาพจาก run เดียวกันแสดง [unknown committed Undo ใน `undo-unknown-committed.png`](https://linear.app/parinyadagon/issue/PAR-212), [unsent Undo ใน `undo-unknown-not-sent.png`](https://linear.app/parinyadagon/issue/PAR-212) และ [session reset ใน `session-reset.png`](https://linear.app/parinyadagon/issue/PAR-212).

Independent reviewer แยกจาก implementer ใช้ gpt-6.1-sol โมเดลเดียวกันตาม AGENTS.md. พบ shared-session logout ordering ใน Browser suite. การย้าย reset ไปท้ายอย่างเดียวยังไม่พอเพราะ FT-12 เดิม logout ก่อนหน้า จึงแก้ให้ reset login จาก context ว่างและใช้ backend session ใหม่. Comment review ไม่มี suppression หรือ comment ที่ต้องลบ; คง Pointer Capture explanation เดิมเพราะ JSDOM ไม่มี API นี้. Direct phase replacements ลดการอ่าน boolean combinations โดยไม่เพิ่ม reducer/event/store framework.

ไม่ได้รัน full Backend/PostgreSQL/race suite, full opt-in FT-12/FT-14 Browser suite, Safari, อุปกรณ์จริง หรือ GitHub Actions ใน local validation นี้. Backend ไม่เปลี่ยน. Owner review ยังไม่ยืนยัน.

## เกณฑ์ตรวจรับ

| เกณฑ์จาก issue | สถานะและหลักฐาน |
|---|---|
| Implementation พร้อม behavioral regression tests | ผ่านตาม test-case matrix และ Browser evidence |
| หนึ่ง PR ครบ source/tests/generated ที่ได้รับผล/docs | ครบใน change เดิม; source/tests/docs/evidence ส่งใน logical change เดียว; ปัจจุบันหลักฐานเดิมจาก `docs/product/evidence/ref-03` ทั้งหมดอยู่ใน attachment ของ PAR-212; generated contracts ไม่ได้รับผล |
| Checks ที่ตรงขอบเขตพร้อมผลจริงและ limitations | ผ่าน local checks ตามตาราง พร้อมรอบที่ไม่ผ่านและสิ่งที่ยังไม่ได้รัน |
| Owner review ก่อนปิด Task และ parent | รอเจ้าของยืนยัน; agent review ไม่แทน owner acceptance จึงยังไม่ปิด PAR-212/PAR-202 |

## แหล่งอ้างอิง

- [PRD](prd-thai.md), TXN-09/10/25–28 และ CON-02–05
- [Delete/Undo workflow](workflows/10-delete-undo/README.md)
- [Frontend architecture](../architecture/frontend-architecture.md)
- [Frontend README](../../apps/frontend/README.md) และ [Local development](../../infra/README.md)
