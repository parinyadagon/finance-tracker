# FT-13A — Edit Income/Expense Backend/API และ generated contracts

งาน: [PAR-192](https://linear.app/parinyadagon/issue/PAR-192) · Parent: [PAR-128 / FT-13](https://linear.app/parinyadagon/issue/PAR-128) · วันที่ตรวจ: 5 ตุลาคม 2026

พัฒนาบน branch `codex/par-192-ft-13a-edit-transactions` จาก `main` ที่ `2576a02` โดยรักษา `TDG.md` เดิมของเจ้าของไว้นอก commits งานนี้ส่งมอบ Backend/API/contracts; UI อยู่ [PAR-193 / FT-13B](https://linear.app/parinyadagon/issue/PAR-193) และ Full-stack/owner acceptance อยู่ [PAR-194 / FT-13C](https://linear.app/parinyadagon/issue/PAR-194)

[PRD](prd-thai.md) เป็น source of truth ใช้ TXN-01–03, TXN-07–08, ACC-16, CAT-10, CON-01–05, CON-07–08 และ validation ที่เกี่ยวข้อง รายละเอียด API ที่ implement อยู่ใน [Backend README](../../apps/backend/README.md#edit-incomeexpense-backendapi-ft-13a); ลำดับ locks/failure paths อ้าง [Edit workflow](workflows/09-edit-transaction/README.md) และ [Backend architecture](../architecture/backend-architecture.md)

## ขอบเขตที่ส่งมอบ

- GET transaction detail ของ owner พร้อม version, labels และ archived markers; missing/foreign/soft-deleted transaction คืน 404
- PATCH editable fields ของ Income/Expense และเปลี่ยน Income ↔ Expense โดยคง ID เพิ่ม version หนึ่งครั้ง Success คืน updated detail; 409 คืน currentVersion/currentTransaction; ไม่ใช้ creation Idempotency-Key
- Domain แยก reconstitution ของข้อมูลเก่าออกจากกฎ edit ซึ่งใช้ locked account/category และ injected server clock; archived reference เดิมคงได้ แต่ archived reference ใหม่ไม่ได้
- Application/PostgreSQL ใช้ READ COMMITTED, ordered union account/category locks และ fresh transaction row read/lock ก่อนตรวจ version/account set; conditional update, range check ทุก instant ของทุก affected account, usage markers และ final read อยู่ใน transaction เดียว Success ออกหลัง commit เท่านั้น
- Schema คง migration 7; runtime column-level UPDATE grants เฉพาะ editable transaction columns โดยไม่เปิด owner/ID/creation/Undo fields หรือ DELETE; ต้องรัน migrator เพื่อ apply grants ก่อนเปิด API revision แม้ไม่มี schema migration ใหม่
- Generated TypeScript detail extends summary ให้ตรง flattened JSON และมี compile/runtime contract regression test ไม่เพิ่ม UI แก้ไขหรือเปลี่ยน Income/Expense intent lifetime

ไม่รวม Transfer/Adjustment mutations, delete/Undo, lifecycle, Budget/Reports หรือ production deployment การตรวจรับ FT-13 ทั้งชุดต้องรอ B/C และเจ้าของ

## TDG baseline และ Red → Green

Go unit coverage baseline ก่อนเพิ่ม source ผ่าน **62.0%** โดยไม่ตั้ง PostgreSQL integration environment; ไม่อ้างเป็น PostgreSQL coverage หรือ Frontend coverage รอบแรก PowerShell แยก argument coverage ผิดและ test command ล้มเหลว จากนั้นรันซ้ำด้วย `go test -count=1 '-coverprofile=coverage.out' ./...` และ `go tool cover '-func=coverage.out'` จนผ่าน

TDG helper SHA-256 จริง `016e3db3d7af645b2af0e4b98c15f107e47ba4f00081ae59c0254280b6ea2111` ไม่ตรงค่าของ skill `86e2fcc4601f23c5b77c7d565de763a0da4e5953c327fca7265318d4dbe781cf` จึงไม่ execute helper ใช้ผล tests และ commit history ระบุ phase; commits ใช้ red/green/refactor พร้อม `(#PAR-192)` ตาม TDG ที่เจ้าของสั่ง

| Specification | Red จริง | Green / หลักฐาน |
|---|---|---|
| Domain edit | `5ab577a`: Transaction ยังไม่มี Edit | `c32d626`: edit คง ID/เปลี่ยนผล/เพิ่ม version ผ่าน |
| Persisted state | `3563946`: ไม่มี ReconstituteTransaction | `1492d9f`: shape/version validation ผ่าน; Domain negative/archived regressions ผ่าน |
| Application edit | `8d156a5`: ไม่มี edit service/ports | `03d3329`: ordered union locks → fresh read → write/range/markers/read/commit ผ่าน |
| PostgreSQL edit | `e24be24`: Repository ยังไม่ implement edit UOW/detail reader | `8dbe4ed`: runtime SQL/column grants ผ่านบน PostgreSQL จริง |
| Archived balance range | `db7f204`: archived account underflow ถูกยอมรับเพราะ query เดิมข้าม archived | `e2e5fa3`: range query ตรวจ archived accounts และ rollback เมื่อเกิน int64 ผ่าน |
| HTTP edit | `57caab4`: ไม่มี routes/detail contract | `befdbb7`: GET/PATCH ใช้ owner/session และ exact money ผ่าน |
| Generated wire shape | `edd34f4`: TypeScript ไม่รู้จัก fields ระดับบนเพราะ generated type มี nested summary | `73d84ca`: ใช้ tygo `tstype:",extends"`, regenerate แล้ว TypeScript และ focused Vitest ผ่าน |

Scenarios ที่ implementation รองรับอยู่แล้วเพิ่มเป็น Green regression โดยไม่สร้าง Red เทียม ได้แก่ ownership, archived selection, atomic failures, stale version, concurrent updates และ error protection

## หลักฐานรายพฤติกรรม

| พฤติกรรม | หลักฐาน |
|---|---|
| คง ID/version, เปลี่ยน fields/type และย้ายบัญชี | Domain/application tests และ PostgreSQL happy path: บัญชีเดิมกลับ −1,000 minor units; บัญชีใหม่ 1,000 − 150 = 850; Expense → Income ภายหลังเป็น 1,250 |
| เปลี่ยนเดือน/หมวด/เวลา/หมายเหตุ | HTTP+PostgreSQL test ใช้ 1 ก.ย. 00:00 Bangkok = 31 ส.ค. 17:00 UTC; list filter Bangkok แสดง ID/version ใหม่, recent view ถูกต้อง, note NFC/clear และ labels ถูกต้อง |
| Version conflict/concurrency | สองคำสั่ง version 1 สำเร็จหนึ่งคำสั่ง อีกคำสั่งคืน latest version 2; fixture ที่รายการย้ายบัญชีระหว่างรอ account lock คืน conflict โดยไม่ใช้ lock set เก่า |
| Concurrent create/edit | `TestTransactionEditRepositorySharesCreateLockAndChecksCommittedBalance` ให้ create ถือ account lock หลัง insert และยืนยันว่า edit รอ lock จริง เมื่อ create commit แล้ว edit เห็นยอดใหม่และปฏิเสธ overflow; create สำเร็จ ส่วน transaction ที่ edit คง version 1/บัญชีเดิม ยอดสองบัญชีเป็น −900 และ MaxInt64 − 100 |
| Ownership/validation | foreign/missing transaction, foreign/missing account/category, category ผิดประเภท, archived reference ใหม่, ก่อน tracking และ unsupported mutation ไม่เปลี่ยน row; API คืน 404/422 โดยไม่เปิดเผย owner/internal fields |
| Archived references | คง account/category เดิมที่ archived ได้พร้อม labels/markers; ย้ายไป active reference ได้; creation replay key เดิมยังคืน ID/version metadata เดิมโดยไม่สร้างรายการซ้ำ |
| Balance range | ตรวจ archived/active, บัญชีเดิมและใหม่ และทุก instant หลังย้าย occurrence รวมช่วงที่ยอดชั่วคราวเกิน int64 แม้ยอดสุดท้ายอยู่ในช่วง; rejection rollback |
| Write/commit failure | PostgreSQL trigger fixtures จำลอง marker failure หลัง transaction update และ deferred failure ตอน commit: row/version และ new-account marker ไม่เปลี่ยน, ไม่มี success result |
| Request protection/errors | HTTP tests ตรวจ strict JSON/body limit 16 KiB, session, CSRF, Origin/Fetch Metadata, malformed UUID, safe 404/409/422/500, request ID/no-store และไม่ log note/internal error |
| Runtime grants/contracts | Tests ตรวจเฉพาะ editable column grants; owner/ID/creation/Undo fields ไม่ได้รับ UPDATE และ DELETE ยังถูกจำกัด; generated detail แบบ flattened ใช้ได้ทั้ง success/conflict |

## ผล checks และข้อจำกัด

| การตรวจ | ผลจริง |
|---|---|
| Go coverage baseline | ผ่าน 62.0%; integration fixtures ถูก skip เพราะไม่ได้ตั้ง DB environment ในรอบ baseline |
| Focused Domain/application/HTTP/composition tests | ผ่าน; รวม negative/rollback/conflict regression |
| PostgreSQL Ledger และ migration suite ก่อน final API integration | ผ่านทั้งสอง packages (Ledger 38.2 วินาที, migrations 19.5 วินาที) บน isolated schemas |
| Focused edit PostgreSQL specs | ผ่าน รวม concurrency, lock-wait move, ownership, archives, grants และ write/commit rollback |
| Final Backend regression หลังเพิ่ม create/edit lock case | บน source/test revision `9125f6c`, `go vet ./...` และ `go test -count=1 -run '^TestTransactionEdit' ./internal/ledger/adapter/postgres ./internal/ledger/application ./internal/ledger/domain ./internal/ledger/adapter/http` ผ่านทั้ง 4 packages โดยตั้ง PostgreSQL environment; PostgreSQL package ใช้เวลา 19.497 วินาที |
| HTTP + PostgreSQL integration | ผ่าน detail/patch/conflict/session/ownership/month-boundary/list/recent/balance round trip |
| TypeScript + focused contract Vitest | ผ่าน; Vitest 1/1 หลัง generated shape fix |
| `bash infra/app.sh check --database` รอบแรก | Go/DB/contracts ผ่าน; Frontend 368 ผ่าน/28 ข้าม แต่ suite boundary tests ไม่ผ่านเพราะ ESLint configuration setup hook เกิน 10 วินาที จึงยังไม่ผ่าน checks ทั้งชุด และยังไม่ถึง lint/build |
| `check --database` รอบซ้ำ | Go/DB/contracts และ Frontend 396/396 ใน 67 files ผ่าน; lint พบ relative import ข้าม directory ใน contract test ใหม่ จึงยังไม่ถึง build แก้ให้ใช้ alias ตามกติกาเดิมและตรวจซ้ำ |
| `check --database` รอบที่สามหลังแก้ alias | Go/DB/contracts ผ่าน; Frontend 395 ผ่าน/1 ไม่ผ่าน ใน 67 files เนื่องจาก Expense navigation lost-response test เดิมเกิน timeout 5 วินาที จึงยังไม่ผ่านคำสั่งรวมและยังไม่ถึง lint/build |
| Focused Frontend regressions หลัง failures | Boundary tests เดิมผ่าน 28/28 เมื่อรันแยกโดยไม่เปลี่ยน hook timeout; Expense navigation เดิมผ่าน 2/2 เมื่อรันแยกโดยไม่เปลี่ยน test timeout; ไม่แก้สอง test files นี้ |
| Frontend lint/TypeScript/build หลังแก้ alias | `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit` และ `corepack pnpm build` ผ่าน; มี `.next/standalone/server.js` |
| Frontend suite ด้วย worker เดียว | `corepack pnpm test --maxWorkers=1` ผ่าน 396/396 tests ใน 67 files ใช้เวลา 648.18 วินาที โดยไม่เปลี่ยน config/timeout; เป็นผลของคำสั่งนี้ ไม่ใช่การอ้างว่า default `check --database` ผ่านครบ |
| Markdown/relative targets/diff | ตรวจเนื้อหาเทียบ PRD/implementation, code fences และ relative file targets 168 รายการในเอกสารที่แก้ 5 files ผ่าน; `git diff --check` ผ่าน |

รอบแรกที่ test จำลอง account-set change ไม่ผ่าน เกิดจาก blocker fixture ล็อก old/new accounts ผิดลำดับจน deadlock; แก้ fixture ให้ล็อก union ตาม ID และใช้บัญชี target อีกบัญชีที่เรียงหลัง เพื่อให้ request รอ old account จริง จากนั้นรัน edit suite ใหม่ผ่าน ไม่เปลี่ยน locking protocol ของ production เพื่อให้ test ผ่าน

Git Bash entrypoint ของ tool แบบ shell override เลือก WSL ซึ่งไม่มี Go จึงใช้ Git for Windows Bash ผ่าน PowerShell โดยตรงเพื่อรัน DB checks ตาม infra README ไม่พิมพ์ local credentials และใช้ fixtures แยก schema ไม่ลบ volumes/reset counters

ยังไม่ได้ตรวจ HTTPS Preview/browser E2E ของหน้าแก้ไข (อยู่ B/C), Linux/race/GitHub Actions, Safari/อุปกรณ์จริง หรือ owner acceptance และไม่ได้ deploy production จึงไม่ปิด parent FT-13 จากผลรอบนี้

## ขั้นต่อไป

- [ ] FT-13B เชื่อมหน้า `/transactions/[id]/edit`, draft/conflict/network recovery ผ่าน generated contracts นี้
- [ ] FT-13C ตรวจ HTTPS Preview, cross-layer UI behavior และ regression ทั้ง flow
- [ ] เจ้าของตรวจรับผลรวมก่อนปิด parent FT-13
