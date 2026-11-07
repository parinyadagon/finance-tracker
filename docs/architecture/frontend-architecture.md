# Frontend Architecture: MVP Target

REF-05 เพิ่ม read-admission fence สำหรับ List และ Income/Expense Containers. Provider ถือ pending deleted IDs ส่วนแต่ละ Container ถือ stamped snapshot; authoritative browser read retire IDs ได้โดยไม่เปิดรับ stale RSC อีก ดู [protocol และผลตรวจ](../product/ref-05-validation.md)

Delete/Undo มี implementation ใน FT-14 แล้ว: Container เป็นเจ้าของ dialog, capability ใน memory, read-before-retry และ invalidation ส่วน View รับ props เท่านั้น ดู [FT-14 validation](../product/ft-14-validation.md)

เอกสารนี้กำหนด Target Architecture ของ Next.js Web สำหรับ Finance Tracker ครบขอบเขต MVP โดย [PRD ภาษาไทย](../product/prd-thai.md) ยังคงเป็น source of truth ของ requirements, business rules และ acceptance criteria ส่วน [คำศัพท์กลางของ Domain](../product/domain-glossary.md) เป็น source ของชื่อ actor และข้อมูลทางการเงิน

Architecture นี้เป็นเป้าหมายสำหรับการพัฒนาต่อ ไม่ใช่รายการ feature ที่ implement แล้ว สถานะปัจจุบันอยู่ใน [Frontend README](../../apps/frontend/README.md) และสถานะ Go API อยู่ใน [Backend README](../../apps/backend/README.md)

## Decisions ที่มีผลอยู่แล้ว

- [DEC-0002](../decisions/0002-nextjs-go-monorepo.md) กำหนดให้ Next.js Web และ Go API เป็นคนละ service ใน monorepo และเปิดผ่าน same-origin reverse proxy
- [DEC-0005](../decisions/0005-go-dtos-as-api-contract.md) กำหนดให้ Go DTOs เป็น API contract source และใช้ `tygo` สร้าง TypeScript types
- [DEC-0007](../decisions/0007-server-side-user-sessions-without-recovery.md) กำหนดให้ Go API เป็นเจ้าของ server-side user session และ MVP ไม่มี password recovery
- [Backend Architecture](backend-architecture.md) กำหนดขอบเขต Authentication, Ledger, Budgeting และ Reporting & Insights ซึ่ง Frontend ใช้เป็น capability boundaries โดยไม่จำลอง Domain/Application/Adapter layers ของ Backend

## เป้าหมาย

1. ทำให้รายการทั่วไปบันทึกได้เร็วบน Mobile/iPad โดยยังรักษา ledger correctness และ failure semantics จาก PRD
2. ให้ Go API เป็นเจ้าของ authentication, authorization, validation, finance rules และค่าคำนวณทั้งหมด
3. ใช้ Server Components สำหรับ initial reads และลด client JavaScript โดยคง Client Components ไว้เฉพาะ interaction ที่ต้องใช้ browser state
4. ทำให้การเปลี่ยน route, API contract หรือ UI primitive เกิดผลอยู่ใน capability ที่เกี่ยวข้องและตรวจ dependency direction ได้
5. รักษาข้อมูลการเงินไว้ใน memory เท่าที่จำเป็น ไม่สร้าง offline หรือ persisted client cache นอกขอบเขต MVP
6. รองรับภาษาไทย, THB, Asia/Bangkok, responsive layouts และ WCAG 2.2 AA ตาม PRD

## สิ่งที่ Architecture นี้ไม่ทำ

- ไม่ย้าย finance rules, balance formula, report aggregation หรือ authorization มาไว้ใน Next.js
- ไม่สร้าง Next.js Backend-for-Frontend, Route Handlers หรือ Server Actions เพื่อ proxy Go API ซ้ำ
- ไม่ใช้ TanStack Query, Redux, Zustand หรือ persisted server-state cache ใน MVP
- ไม่สร้าง `packages/ui`, Storybook, i18n framework, PWA, offline queue หรือ third-party product analytics
- ไม่กำหนดว่า Backend capabilities หรือ API endpoints มี implementation แล้ว รายละเอียด wire contract ต้องเกิดจาก Go DTOs ก่อนเสมอ

## Runtime Topology

Target deployment ใช้ reverse proxy เดียวตาม DEC-0002:

~~~text
Browser
  ├─ page/navigation request ──> /*      ──> Next.js Web
  └─ API request ──────────────> /api/*  ──> Go API ──> PostgreSQL

Next.js Server Component
  └─ server transport ─────────> internal Go API URL ──> Go API
~~~

- Browser เห็น origin เดียวและเรียก mutation ไปยัง `/api/*` โดยตรง
- Next.js server เรียก Go API ผ่าน internal service URL ที่ไม่ส่งเข้า client bundle
- Go API เป็น security boundary และตรวจ session, ownership, version, idempotency และ business constraints ทุกครั้ง
- Infrastructure ปัจจุบัน route `/api/*` ไป Go และ path อื่นไป Next.js ตาม [Local Development](../../infra/README.md) พร้อมใช้ topology นี้จริงใน `/system-status`, Public Sign Up, Login, Logout, Settings/Password Change, Onboarding และหน้าจัดการ active accounts; FT-10D เพิ่ม `/transactions/new` สำหรับ Income และ `/transactions` สำหรับรายการล่าสุดขั้นต่ำภายใต้ protected App layout FT-12B ขยาย `/transactions` เป็น list เต็มพร้อม URL state แล้ว ส่วน Budget/Reports ยังไม่มี route consumer

## Rendering Model

ใช้ Hybrid Server-first โดยเลือก boundary ตามหน้าที่ตามหลัก [Server and Client Components ของ Next.js](https://nextjs.org/docs/app/getting-started/server-and-client-components):

| งาน | Runtime | เหตุผล |
|---|---|---|
| Layout, page shell และ initial read | Server Component | ลด client bundle และส่ง HTML ที่มีข้อมูลตั้งแต่ response แรก |
| Session-aware redirect ใกล้ protected data | Server Component ผ่าน server transport | ตรวจ session จริงกับ Go API โดยไม่เชื่อถือ client state |
| Form, dialog, menu และ interactive filter controls | Client Component | ต้องใช้ event handlers และ local state |
| Chart | Client Component ที่โหลดเฉพาะ route ที่ใช้ | Recharts ต้องใช้ browser interaction และไม่ควรเพิ่ม bundle ให้ทุก route |
| Mutation | Browser transport ไป Go API โดยตรง | ไม่เพิ่ม Next.js mutation boundary ซ้ำกับ Go API |

วาง `'use client'` ที่ leaf boundary เท่าที่จำเป็น ห้ามกำหนดที่ protected layout หรือ capability root โดยไม่มีเหตุผล เพราะ imports ใต้ boundary นั้นจะเข้าสู่ client module graph

ไม่ใช้ `proxy.ts` เพื่อตรวจ session ใน MVP เพราะ session source อยู่ใน PostgreSQL ผ่าน Go API การตรวจใน Proxy ไม่แทน authorization ที่ API และเพิ่ม network hop ให้ navigation ทุกครั้ง Protected layout ตรวจ session ใกล้ data request และ redirect ไป Login เฉพาะ `401` ส่วน Go API ยังคงตรวจทุก request `proxy.ts` ที่มี implementation ใช้เฉพาะสร้าง CSP nonce/response headers และไม่เรียก session API

### Session-boundary reset

แม้ไม่ใช้ client-side server-state library แต่ Next.js Router ยังเก็บ RSC payload และ route state ใน memory เพื่อให้ navigation เร็ว การเริ่มหรือสิ้นสุด authenticated identity จึงต้องสร้าง browser document ใหม่แทน client-side navigation ปกติ เพื่อไม่ให้ข้อมูลหรือ state ของ session เดิมค้างใน React tree และ Router Cache

- Login หรือ Sign Up สำเร็จให้ใช้ full-document `location.replace()` ไป Onboarding หรือ Dashboard หลัง browser ได้รับ session cookie แล้ว
- Logout หรือ Password Change สำเร็จให้ล้าง pending Undo/form state แล้วใช้ `location.replace("/login")` หลัง Go API ยกเลิก session และล้าง cookie
- `401` จาก request ที่ระบุว่า session required ใช้เส้นทางเดียวกับ session expiry: ล้าง user-scoped memory และ replace ไป Login ส่วน public Auth request คืน typed error ให้หน้า Login/Sign Up แสดงผลโดยไม่ navigate
- หลังเริ่ม session ใหม่ Browser transport ต้อง bootstrap CSRF state ใหม่ก่อน unsafe request แรก
- Browser transport แจ้ง `subscribeBrowserSessionReset` ก่อน full-document navigation ให้ IncomeIntentProvider ล้าง intent/outcome และยกเลิก unload warning แบบ synchronous พร้อม ignore late response ของ generation เดิม การล้าง CSRF cache จาก `CSRF_INVALID` ไม่ใช่ session reset
- `router.push()`, `router.replace()` และ `router.refresh()` ใช้ได้กับ navigation ภายใน authenticated identity เดียวกัน

Full-document reset เป็น privacy boundary ของ UI ไม่ใช่ authorization control แม้ UI มี stale state อยู่ Go API ต้องยังปฏิเสธ request ที่ไม่มี valid session เสมอ

## Route และ Application Composition

Route groups แยก shell โดยไม่เปลี่ยน URL จริง:

~~~text
app/
├─ (public)/
│  ├─ login/page.tsx
│  └─ sign-up/page.tsx
├─ (onboarding)/
│  ├─ layout.tsx                       # authenticated shell ไม่มี main navigation
│  └─ onboarding/page.tsx
├─ (app)/
│  ├─ layout.tsx
│  ├─ page.tsx                         # Dashboard
│  ├─ transactions/
│  │  ├─ page.tsx
│  │  ├─ new/page.tsx
│  │  └─ [transactionId]/edit/page.tsx
│  ├─ accounts/[accountId]/reconcile/page.tsx
│  ├─ budget/page.tsx
│  ├─ reports/page.tsx
│  └─ settings/
│     ├─ page.tsx
│     ├─ accounts/
│     ├─ categories/
│     ├─ profile/
│     └─ password/
├─ error.tsx
├─ global-error.tsx
├─ layout.tsx
└─ not-found.tsx
~~~

ชื่อ dynamic parameter และ path สุดท้ายต้องสอดคล้องกับ generated contract และ UX copy เมื่อ implement Route files ทำเฉพาะ parsing URL state, เรียก feature public API, จัด loading/error boundary และ compose screen ห้ามบรรจุ finance rules

Add/Edit Transaction ใช้ dedicated routes ทุก viewport เพื่อให้ refresh, direct link, browser back, error recovery และ conflict state มี semantics เดียวกัน Mobile แสดง form เต็มจอ ส่วน iPad/Desktop จัดเป็น centered panel ด้วย responsive CSS โดยไม่ใช้ intercepting/parallel route ใน MVP

Navigation ใช้โครงสร้างเมนูเดียวกันแต่มี presentation ต่างกัน:

- Mobile ใช้ bottom navigation และปุ่ม `+` ที่เข้าถึง Add Transaction ได้จากหน้าหลัก
- iPad/Desktop ใช้ sidebar
- ทั้งสองรับ navigation model เดียวกันและใช้ semantic links เดียวกัน
- การตัดสิน viewport ใช้ CSS เป็นหลัก ไม่อ่าน `window.innerWidth` ระหว่าง render

## Capability และ Directory Boundaries

Target directory รักษา `app/` ที่ repository ใช้อยู่แล้วและยังไม่เพิ่ม `src/`:

~~~text
apps/frontend/
├─ app/                                # routing และ application composition
├─ components/
│  ├─ ui/                              # shadcn/ui primitives เท่านั้น
│  ├─ shells/                          # presentation-only shells
│  ├─ errors/                          # safe recoverable error UI
│  └─ theme/                           # theme controls
├─ features/
│  ├─ auth/
│  │  ├─ server.ts                    # public server-only entrypoint
│  │  └─ client.ts                    # public client entrypoint
│  ├─ ledger/
│  │  ├─ accounts/
│  │  ├─ categories/
│  │  ├─ transactions/
│  │  └─ reconciliation/
│  ├─ budgeting/
│  └─ reporting/
├─ lib/
│  ├─ api/
│  │  ├─ generated/                    # tygo output; ห้ามแก้ด้วยมือ
│  │  ├─ browser.ts
│  │  ├─ server.ts
│  │  └─ error.ts
│  ├─ date-time/
│  ├─ money/
│  └─ utils.ts
├─ providers/
│  ├─ theme-provider.tsx
│  └─ pending-undo-provider.tsx
└─ test/
   ├─ mocks/
   └─ setup.ts
~~~

แต่ละ capability เพิ่ม `api`, `components`, `schemas` หรือ `model` เมื่อมีงานจริงเท่านั้น ห้ามสร้างโฟลเดอร์ว่างให้ครบ template และห้ามใช้ `common`, `shared` หรือ `utils` เป็นที่รวม code ที่ยังไม่มีเจ้าของ

Onboarding และ Settings เป็น application composition ตาม Backend Architecture:

- Onboarding ประสาน authenticated user state กับการสร้าง Financial Account แรก แต่ไม่เป็น domain capability ใหม่
- Settings compose Profile/Password จาก Auth กับ Financial Account/Category lifecycle จาก Ledger
- Dashboard อยู่ใน Reporting & Insights ในเชิง read model แม้ route `/` จะ compose navigation และ quick actions จาก capability อื่น

### Dependency rules

1. `app/` import public modules ของ capabilities, providers และ UI primitives ได้
2. Capability import `components/ui`, `lib/api`, `lib/money` และ `lib/date-time` ได้
3. Capability หนึ่งห้าม import internal path ของอีก capability; composition ของ routes อยู่ใน `app/` ส่วน orchestration ที่มี consumer จริง เช่น Onboarding ใช้ Accounts ผ่าน public entrypoint ตาม runtime
4. `components`, `providers` และ `lib` ห้าม import `features` หรือ `app`; shells รับ feature actions ผ่าน props แล้วให้ `app/` เป็นผู้ประกอบ
5. `lib/api/generated` ห้าม import handwritten application code และ generated files ห้ามแก้ด้วยมือ
6. แต่ละ capability แยก public entrypoints เป็น `server.ts` และ `client.ts` เพื่อไม่ให้ `server-only` module หลุดเข้า client graph และ `app/` ห้าม import capability internals โดยตรง
7. Handwritten code ใช้ relative import เฉพาะไฟล์ใน directory เดียวกัน และใช้ alias `@/` เมื่อข้าม directory เพื่อให้ boundary rules ตรวจได้
8. บังคับกฎที่ตรวจได้ด้วย ESLint `no-restricted-imports` และ local rule ที่ใช้ TypeScript resolver ตรวจ runtime graph โดยยังไม่เพิ่ม architecture-analysis tool หรือ dependency แยกใน MVP

### โครงสร้างที่มี implementation หลัง PAR-182

โครงสร้าง `ledger/` ข้างต้นยังเป็น target งาน refactor นี้คง features เดิมและจัดเฉพาะ modules ที่มี consumer:

~~~text
features/
├─ accounts/       # api/browser, api/server; client.ts และ server.ts
├─ auth/           # login, sign-up, logout, settings; Containers/Views
├─ onboarding/     # preparation/form/submit/recovery Container และ Form View
├─ reporting/      # dashboard/ และ server.ts
└─ transactions/   # income, expense, recent, api, model, components; server.ts
~~~

Routes/layouts อ่าน Accounts โดยตรงผ่าน `accounts/server` และ compose Dashboard ผ่าน `reporting/server`; Onboarding ใช้ `accounts/client` สำหรับ browser reads และ schema/types ของบัญชี โดยไม่สร้าง DTO ใหม่ Public exports เพิ่มเฉพาะ consumer จริงและไม่เปิด feature internals ทั้งหมด

Containers ถือ React Hook Form, schema binding, reads, mutation, errors/focus, retry และ conflict แล้วส่ง bindings/status/callbacks ให้ Views; Accounts Page รับ dialog slots ที่ Container ประกอบด้วย dialogs เดิม การแยก controlled fields รักษาลำดับ RHF registration เพื่อไม่เปลี่ยน focus ของ invalid field แรก Income/Expense intent providers ยังอยู่ใต้ authenticated layout และ session reset ยังใช้ full-document navigation

[ESLint config](../../apps/frontend/eslint.config.mjs) ตรวจ shared layers, cross-directory aliases และ public entrypoints ทั้ง static import/export กับ literal dynamic import; Auth คงขอบเขตไม่พึ่ง features อื่น Views (`*-view.tsx` และ presenters เดิมที่ระบุใน config) ห้าม value imports ของ API/schema/RHF/session owner และ fetch แต่รับ schema/generated/RHF types ผ่าน type-only imports ได้

### Static analysis ที่มี implementation

[ESLint config](../../apps/frontend/eslint.config.mjs) ใช้ built-in `no-restricted-syntax` บังคับให้ object type ใน handwritten `**/*.{ts,tsx,mts,cts}` มีชื่อ รวม props, function signatures, generic arguments, constraints/defaults, casts, `satisfies`, nested fields และ union/intersection branches

อนุญาต object และ mapped types ที่ประกาศตรงด้วย `type Name = ...`, members ของ `interface` และ runtime objects ที่ infer type จากค่า Nested shapes ต้องแยกเป็น named types แม้ outer type มีชื่อแล้ว เช่น:

```ts
type Notice = { message: string };
type NoticeProps = { notice: Notice };

function renderNotice({ notice }: NoticeProps) {
  return notice.message;
}
```

Parser ของเวอร์ชันที่ติดตั้งอนุญาต parentheses รอบ direct alias body Handwritten declarations และ namespace อยู่ใน scope ด้วย ข้อยกเว้น `lib/api/generated/**` อยู่เฉพาะ block ของกฎนี้และยังคง generated ownership/import checks เดิม `.cts` ผ่าน lint probes แต่ไม่อยู่ใน include ของ app `tsconfig.json` ปัจจุบัน

[Local ESLint graph rule](../../apps/frontend/eslint-boundaries.mjs) ใช้ TypeScript module resolver จาก `tsconfig.json` ทำให้ aliases, extension และ path normalization มี identity เดียวกัน ตรวจ runtime reachability จาก top-level `use client` ผ่าน helpers, barrels, re-exports และ literal dynamic imports ไปยัง server entrypoints/transport, `server-only`, `next/headers`, `next/cache`, `next/server` และ Node builtins Views ตรวจ API/schema/RHF/session-owner dependencies กับ fetch ผ่าน local helpers ด้วย

Runtime graph ละ type-only imports/exports ที่ compiler ลบออก แต่ structural ownership ยังปฏิเสธ type-only import เข้า private feature internals ข้ามเจ้าของ Graph อ่านไฟล์ใหม่ต่อ lint invocation และใช้ source overlay ของ `lintText` เป็น root จึงไม่เก็บ dependency cache ข้ามการแก้ไฟล์ Top-level `use server` เป็น Server Function boundary ตาม Next.js และไม่เดิน dependencies ฝั่ง execution เข้า Client graph กฎปฏิเสธ module ที่ประกาศทั้ง `use client` และ `use server`

Scope คือ production JavaScript/TypeScript ใน `app`, `features`, `components`, `providers`, `lib` ไม่รวม test/spec/test-support/fixtures, declarations และ generated contracts ที่เป็น lint roots แต่ Client graph ยังเดินผ่าน generated modules เมื่อมี runtime imports เพื่อป้องกัน server dependencies หลุดผ่านข้อยกเว้น Production ห้าม runtime imports เข้า test/fixture/declaration/tooling ที่ยกเว้น Production computed imports, CommonJS และ unresolved local runtime imports ไม่ผ่าน อนุญาต local assets ที่ Next รองรับและมีไฟล์จริง Test/config/tooling ยังใช้ Node ได้ Source-level alias และ generated-contract rules เดิมยังทำงานร่วมกัน

`lint` ใช้ `--max-warnings 0`, unused disable directives เป็น error และปิด inline configuration เพื่อป้องกัน source suppressions `typecheck` ใช้ `next typegen && tsc --noEmit` ทั้ง lint/typecheck รันก่อน tests/build ใน `infra/app.sh check` และ CI เดิม Regression cases รัน config จริงใน [feature-boundaries.test.ts](../../apps/frontend/test/feature-boundaries.test.ts) และ [runtime-boundaries.test.ts](../../apps/frontend/test/runtime-boundaries.test.ts)

`test` จัด checker suites กับ UI/HTTP suites เป็นสองขั้นตามลำดับ โดยไม่ตัด tests ออก `test:static` ระบุสองไฟล์ architecture checker, [deprecated-gates.test.ts](../../apps/frontend/test/deprecated-gates.test.ts) และ [named-object-types.test.ts](../../apps/frontend/test/named-object-types.test.ts) ส่วนขั้นถัดไป exclude เฉพาะสี่ไฟล์ที่รันไปแล้วเพื่อให้ไฟล์ใหม่ยังถูกค้นพบ แยก ESLint/TypeScript initialization ออกจากช่วง UI/HTTP assertions และคง business-test timeouts เดิม Named type suite ตรวจ diagnostic ของกฎโดยตรง, parser failures, suppression, generated ownership และ actual zero-warning CLI ทั้ง TS/TSX/MTS/CTS/declarations พร้อม negative experiment ที่ปิดกฎแล้ว assertions ต้อง fail

[Type migration verifier](../../apps/frontend/tools/verify-type-migration.mjs) รับ explicit base commit ผ่าน `node tools/verify-type-migration.mjs --base <commit>` จาก `apps/frontend` และใช้ installed TypeScript กับ options ของ `tsconfig.json` เปรียบเทียบ complete canonical emitted JavaScript ของ existing changed TypeScript โดยละ comments/source maps ตรวจ Git-normalized generated/compiler files, dependencies และ runtime file inventory รวม untracked files ปฏิเสธ runtime files ที่เพิ่ม/ลบโดยไม่อยู่ในรายการยกเว้น New policy test/tool เป็น explicit exclusions ส่วน ESLint config เป็น governance change ที่ต้อง source review ตรวจ six positive architecture probe strings แยกด้วย snippet emit parity และยืนยันว่าส่วนอื่นของ test source ไม่เปลี่ยน Self-check ยอมรับ type extraction และปฏิเสธ runtime literal/import mutations หลักฐานนี้ใช้ร่วมกับ typecheck/tests/build ไม่ได้พิสูจน์ assignability หรือพฤติกรรม Next runtime ทั้งหมด

[Typed deprecation config](../../apps/frontend/eslint.deprecated.config.mjs) ใช้ upstream `@typescript-eslint/no-deprecated` จาก `typescript-eslint@8.69.0` และ [explicit TS project](../../apps/frontend/tsconfig.eslint.json) ตรวจ deprecated declarations, methods, fields, types และ resolved overloads ผ่าน TypeScript symbols รวม JavaScript, tests และ tooling ที่มี type information ปิด inline configuration และใช้ zero-warning CLI แยกจาก config ของ architecture probes ไม่เปิด strict typed preset อื่น กฎอาศัย `@deprecated` annotations ของ source/declaration files จึงไม่พิสูจน์ status ของ APIs ที่ไม่มี annotations

[Package gate](../../apps/frontend/tools/check-deprecated-packages.mjs) parse lockfile ด้วย `js-yaml@4.3.2` ตรวจ `packages[*].deprecated` และปฏิเสธ malformed metadata มีข้อยกเว้น exact `eslint@9.39.5` กับ reason ปัจจุบันพร้อม visible diagnostic เพราะ `eslint-plugin-react@7.37.5` ไม่รองรับ ESLint 10 จึงยังมี deprecated package นี้หนึ่งรายการ ข้อยกเว้นไม่ครอบคลุม versions/reasons ใหม่ ข้อมูลเป็น snapshot จาก lockfile ไม่ใช่ live registry scan หรือการตรวจ package ที่เลิกดูแลแต่ไม่มี metadata ถอด `vite-tsconfig-paths`/deprecated `tsconfck` โดยใช้ native Vite `resolve.tsconfigPaths`

CommonJS check ครอบคลุม global loader references/aliases, import-equals และ `module.exports`/`exports` Production ปฏิเสธ runtime imports/exports ทุกแบบของ `module`/`node:module` ซึ่งเปิดความสามารถสร้าง CommonJS loader รวม named, namespace, default และ dynamic imports เพื่อไม่ต้องเดา loader data flow Type-only imports และ callbacks ที่ผูกกับ local/props bindings ยังใช้ได้ นี่เป็น source/import analysis ไม่ใช่การพิสูจน์ JavaScript data flow ทุกกรณี

Import graph ไม่พิสูจน์ data ownership, state owner/lifetime, exact-money calculations, retry payload/key stability หรือ behavior ของ third-party package ภายใน จึงยังตรวจ Next.js production build, behavior/integration tests และ code review ผลแต่ละ revision และสิ่งที่ยังไม่ได้รันของ refactor เดิมอยู่ใน [รายงาน PAR-182](../product/frontend-refactor-validation.md)

## API Contract และ Transport

Go DTOs เป็น wire-contract source ตาม DEC-0005 Frontend ไม่ประกาศ request/response interfaces ที่ซ้ำกับ generated types และไม่เขียน Zod schema ซ้ำเพื่อ parse response ทุกตัว

### Server transport

- อยู่ใน module ที่ import `server-only`
- อ่าน internal Go API base URL จาก `API_INTERNAL_URL` ซึ่งไม่มี prefix `NEXT_PUBLIC_`
- forward เฉพาะ session cookie และ headers ที่ contract อนุญาต ไม่ forward raw browser headers ทั้งชุด
- ใช้ `cache: "no-store"` สำหรับ session และข้อมูลเฉพาะผู้ใช้
- normalize non-success response เป็น typed API error
- ไม่ retry mutation เพราะ Server Components ใช้ transport นี้สำหรับ reads เท่านั้นใน MVP

### Browser transport

- ใช้ relative URL `/api/*` และ same-origin credentials
- แนบ JSON content type, CSRF token, idempotency key และ version ตาม endpoint contract
- รองรับ `AbortSignal` เพื่อยกเลิก request เมื่อ interaction ถูกแทนที่
- normalize error envelope แบบเดียวกับ server transport
- ไม่ retry unsafe request อัตโนมัติ

Shared server/browser transports, typed errors, Thai presenter, CSRF bootstrap, Auth server/client entrypoints, current-session reader และ consumers ของ Sign Up, Login, Logout กับ Password Change มี implementation แล้ว โดย health transport ยังคงใช้ timeout 2 วินาทีและ response DTO ของ Platform แยกจาก shared request transport ฝั่ง Ledger มี Onboarding/บัญชี และ FT-10D เพิ่ม Income form/network retry กับรายการล่าสุดขั้นต่ำแล้ว ขอบเขตปัจจุบันอยู่ใน [Frontend README](../../apps/frontend/README.md)

Endpoint functions อยู่ใกล้ capability ที่เป็นเจ้าของ เช่น transaction commands อยู่ใต้ Ledger/Transactions ส่วน transport กลางรู้เฉพาะ HTTP, security headers และ error envelope Components ห้ามเรียก raw `fetch`

TypeScript generation และ contract drift check มี implementation แล้วสำหรับ Platform/Auth/Ledger DTOs โดย Generated output commit ตามกติกาของ DEC-0005 เพื่อให้ checkout หนึ่ง build ได้จาก contract version ที่ตรงกัน Onboarding และ Dashboard เริ่มต้นใช้ Ledger DTOs แล้ว; เมื่อเพิ่ม contract ใหม่ต้อง generate output และรักษา drift check เดิม

### Frontend–Backend contract prerequisites

Frontend ห้ามสร้าง endpoint path หรือ handwritten response type เพื่อข้ามการรอ Backend ตารางนี้เป็นรายการ contract ที่ Go DTOs ต้องกำหนดก่อนเริ่ม consumer ที่เกี่ยวข้อง ไม่ได้กำหนด wire format แทน Go API:

| Contract ที่ต้องมี | เนื้อหาที่ Frontend ต้องใช้ | Consumer หลัก | สถานะปัจจุบัน |
|---|---|---|---|
| Platform health | `status` success และ base error envelope พร้อม `requestId` | `/system-status` และ browser refresh | Implement แล้วโดยใช้ Go endpoints เดิม |
| Current session และ onboarding state read | authenticated user ที่แสดงได้และข้อมูลพอสำหรับเลือก Onboarding หรือ protected destination โดยอาจเป็นหนึ่งหรือหลาย reads | Public/protected route entry | Current-session API/generated DTO/server reader และ account gate ผ่าน `GET /api/accounts` ใน protected layouts มีแล้ว |
| CSRF bootstrap | `GET /api/auth/csrf`, readable host cookie, `X-CSRF-Token`, Origin/Fetch Metadata และ safe errors | Browser transport, Login, Sign Up และ app shell | Go API, generated DTO, Frontend browser transport, Sign Up/Login forms และ Logout action implement แล้ว |
| List query และ pagination envelope | filter/sort parameter names, items และ pagination metadata | Transactions และ Report drill-down | FT-12A มี Go DTO/generated list query/page/filter-options และ FT-12B มี `/transactions` consumer แล้ว; recent เดิมยังไม่เกิน 20 รายการ ส่วน Report drill-down ยังไม่มี |
| Mutation success และ idempotency replay | resource ID/version, success representation และผลที่ replay ด้วย key เดิม | Create Transaction, Transfer และ Reconciliation | Income/Expense API/Go DTOs/generated contract และฟอร์ม/retry consumers มีแล้วใน FT-10/FT-11; Transfer create/retry consumer เพิ่มใน FT-16 แล้ว; Reconciliation ใช้ generated created/no-op validators และ retained provider แล้วใน FT-17B |
| Optimistic-concurrency conflict | `currentVersion` และ latest representation ที่ user มีสิทธิ์อ่าน | Edit/Delete/Archive/Unarchive และ Budget | Account edit มี `AccountConflictResponse` / `currentAccount`; Income/Expense/Transfer edit มี `TransactionConflictResponse` / `currentTransaction` และ FT-13B consumer ที่เก็บ draft, เปรียบเทียบ latest และยืนยันก่อนแทนค่าฟอร์มแล้ว; FT-14 Delete อ่านล่าสุดและยืนยันใหม่หลัง conflict แล้ว; Archive/Budget ยังไม่มี consumer |
| Delete/Undo | raw token, `undoExpiresAt`, `serverTime`, success result และ `410 UNDO_EXPIRED` | Pending Undo provider | FT-14 มี Go DTO/generated contract, API และ `TransactionLifecycleProvider` แล้ว; client ต้องใช้เวลาอ้างอิงจาก server |
| Screen-oriented read models | Dashboard summary, Budget status, Report series/filter metadata และ exact money/date strings | Dashboard, Budget และ Reports | ยังไม่มี Reporting/Budget endpoint |
| Error envelope | stable code, safe message, `fieldErrors`, `requestId` และ optional conflict fields | ทุก transport และ form | Base envelope และ Frontend runtime parser/presenter มีแล้ว; Account/Income/Expense/Transfer edit ตรวจ conflict shape/version และเก็บเฉพาะ safe `currentAccount` / `currentTransaction` แล้ว |

สถานะ Backend อ้างอิงจาก [Backend README](../../apps/backend/README.md) เมื่อ contract ใดถูก implement ต้องอัปเดตตารางนี้, generated output, API tests และ Frontend consumer ให้สอดคล้องกัน โดยยังไม่เปลี่ยน PRD เป็น source of truth

## Read Flow และ State Ownership

Go API ส่ง screen-oriented read models สำหรับ Dashboard, Budget และ Reports โดยคำนวณ aggregate, period boundary และ Asia/Bangkok semantics ก่อนตอบ Frontend ห้ามโหลด transaction ทั้งหมดมารวมยอดเอง

Read flow ปกติ:

~~~text
URL + session cookie
  -> Server page ตรวจและ canonicalize search params
  -> server transport เรียก Go API ด้วย cache: no-store
  -> Go API ตรวจ user_id และคืน generated read model
  -> Server Component render HTML
  -> Client leaf รับเฉพาะ serializable props ที่ต้องใช้โต้ตอบ
~~~

ไม่ใช้ client-side server-state library ใน MVP ดังนั้นไม่มี query-key, hydration หรือ invalidation graph:

- เมื่อ mutation สำเร็จและยังอยู่ route เดิม ให้ใช้ `router.refresh()` เพื่ออ่าน route ปัจจุบันใหม่
- เมื่อ mutation สำเร็จแล้วต้องออกจาก form ให้ navigate ไป canonical destination ซึ่งโหลดข้อมูลใหม่จาก server
- Filter, sort, page, selected month และ report range อยู่ใน URL search params สำหรับ FT-12B initial/reload/refresh อ่านผ่าน Server Page ส่วน controls ใช้ native History API ที่ Next.js เชื่อมกับ `useSearchParams` แล้ว Client Container อ่าน Go API โดยตรง ไม่สร้าง BFF หรือ persisted cache และ Back/Forward โหลด query ปัจจุบันใหม่
- Search params เป็น untrusted input ต้อง parse ด้วย Zod, จำกัดค่าที่อนุญาต และสร้าง canonical URL
- URL ห้ามมี transaction note payload, amount, session ID, CSRF token หรือ Undo token FT-12B เก็บเฉพาะคำค้นหมายเหตุใน `search` ตาม requirement URL state รวม opaque account/category IDs ที่เป็น filter; query อาจมีข้อมูลส่วนตัวจึงห้าม infrastructure log raw query string

State แต่ละชนิดมีเจ้าของเดียว:

| State | เจ้าของ | Lifetime |
|---|---|---|
| Finance data และ aggregates | Go API/PostgreSQL | โหลดใหม่ต่อ server request |
| Filter, sort, page, month, report range | URL | อยู่ตาม navigation/history |
| Form values และ validation state | React Hook Form ใน feature form | จน unmount/refresh |
| Dialog, menu และ pending interaction | Local React state | จน component unmount |
| FT-12B control draft ที่ยังไม่กดค้นหา/กรอง | Client Container local state | จน URL เปลี่ยน/unmount; ไม่มีผลต่อรายการจนส่งไป URL |
| Theme `light`/`dark`/`system` | Browser cookie | ข้าม session บน browser นั้น |
| Pending Undo capability | Provider ใน authenticated app shell | จนสำเร็จ, หมดอายุ, refresh หรือปิด tab |
| Submitted Income intent และ raw draft | IncomeIntentProvider ใน authenticated App layout | อยู่ข้าม client navigation จนยืนยันผล, เปลี่ยน session, refresh หรือปิด tab |
| Authenticated session | Go API + secure HttpOnly cookie | ตาม session lifetime ใน PRD |

ห้าม persist finance response, form draft หรือ Undo token ใน `localStorage`, `sessionStorage`, IndexedDB หรือ service worker โดย Theme cookie เป็นข้อยกเว้นเพราะไม่มีข้อมูลการเงินและช่วยให้ server render theme ที่ถูกต้องก่อนแสดงหน้า

## Mutation, Idempotency และ Refresh

Mutation flow ปกติ:

~~~text
Client form
  -> client-side validation
  -> สร้าง request intent และ idempotency key เมื่อ endpoint กำหนด
  -> browser transport ส่ง CSRF header + payload ไป Go API
  -> Go API ตรวจ session/ownership/version/business rules
  -> COMMIT
  -> success response
  -> navigate หรือ router.refresh()
~~~

- ปิด submit ซ้ำระหว่าง request เดียวกัน แต่ไม่ถือ disabled button เป็น idempotency control
- สร้าง idempotency key ด้วย browser cryptographic API ต่อ request intent สำหรับ Income เก็บ payload/key/raw draft ใน Provider ใต้ authenticated App layout เพื่อรักษาคำขอข้าม client navigation ส่วน draft ที่ยังไม่ submit อยู่ใน form ตามเดิม
- Network error อาจเกิดหลัง commit จึงแสดงสถานะ “ยังยืนยันผลไม่ได้” ไม่แสดงว่า mutation ล้มเหลวแน่นอน
- Retry mutation ทำเมื่อผู้ใช้สั่งและต้องใช้ payload กับ idempotency key เดิม
- IncomePageContent เป็น Client Container ของ React Hook Form, validation/error mapping และ derived reads; IncomeFormView รับ field bindings, สถานะและ callbacks ผ่าน props โดยไม่เรียก API หรือเป็นเจ้าของ retry state ซึ่งยังอยู่ใน Provider ใต้ layout
- Income/Expense Containers ใช้ `useTransactionFormOrchestration` ร่วมกันสำหรับ deferred outcome consumption, synchronous read lock, reset, local feedback และ focus ตาม REF-04 Containers คง RHF/schema, views, operation API, field mapping และ copy; hook derive state/outcome จาก intent factory และไม่รวมสอง contexts ดู [ผลตรวจ REF-04](../product/ref-04-validation.md)
- IncomeIntentProvider อยู่ต่อเมื่อเปลี่ยนหน้าภายใน App routes และเป็นเจ้าของ pending request ขณะ form unmount ผล success/rejection ที่จบขณะอยู่หน้าอื่นส่งกลับให้ form แสดงครั้งเดียว เมื่อมี unresolved intent ใช้ `beforeunload` เตือนก่อนทิ้ง document; ไม่ persist ข้อมูลเพื่อกู้คืนหลัง refresh และคำเตือนขึ้นกับ Browser support
- หากผู้ใช้เปลี่ยน payload ให้ถือเป็น intent ใหม่และห้าม reuse key เดิม
- ไม่อัปเดต Transaction, Balance, Budget หรือ Account/Category lifecycle แบบ optimistic รอ success หลัง commit ก่อน
- หลัง success สามารถปรับ visual state ชั่วคราวได้ แต่ค่าทางการเงินต้องมาจาก server refresh

### Delete และ Undo

หลัง Delete สำเร็จ เก็บ raw Undo token ใน memory ของ `TransactionLifecycleProvider` ที่ authenticated layout เท่านั้น Provider ทำให้ Undo ยังอยู่เมื่อ client-side navigation ภายใน app แต่ refresh หรือปิด tab จะล้าง token

- ห้ามเก็บ token ใน URL, browser storage, log, error report หรือ analytics
- คำนวณเวลาคงเหลือจาก `undoExpiresAt - serverTime` ใน Delete response จำกัด 0–10,000 ms แล้วนับด้วย `performance.now()` ใช้ deadline เดียวสำหรับ notification, timer, handler และ recovery โดยไม่เทียบกับ `Date.now()` API เป็นผู้ตัดสิน expiry จริงเมื่อส่ง Undo
- ล้าง token เมื่อ Undo สำเร็จหรือ timer ตรวจพบว่า `expiresAt` ผ่าน; ปุ่มและ mutation handler ตรวจ deadline ซ้ำเพื่อไม่ส่ง Undo หลังหมดเวลา กรณี response หายอาจคง ID/version เพื่ออ่านผลล่าสุดโดยไม่มี token
- Undo สำเร็จแล้ว refresh route ที่แสดงผลกระทบ
- `410 UNDO_EXPIRED` แสดงผลเหมือนกันไม่ว่า cleanup ลบ record แล้วหรือยัง

## Forms และ Validation

ใช้ React Hook Form สำหรับ form state และ Zod สำหรับ validation ที่ browser ตรวจได้ทันที เช่น required fields, length, format, confirm password และ amount input boundaries

- Go API ยังคงเป็น source of truth ของ validation, ownership และ business rules
- Zod schemas อยู่กับ feature form ที่ใช้ ไม่สร้าง schema กลางขนาดใหญ่
- `fieldErrors` จาก API map กลับไป field ที่ตรงกันโดยไม่ล้างค่าที่ผู้ใช้กรอก
- Form model แยกจาก generated request DTO เมื่อรูปแบบ input ต่างจาก wire format เช่นบาทที่มีจุดทศนิยมกับ `amountMinor`
- ใช้ `inputMode="decimal"` กับจำนวนเงินและคง raw input เป็น string ระหว่างแก้ไข
- Archived Financial Account/Category ที่ transaction เดิมอ้างต้องแสดงได้ตาม workflow แม้ไม่ปรากฏเป็นตัวเลือกสำหรับรายการใหม่

Zod ใช้ตรวจ form และ URL ซึ่งมาจากผู้ใช้ แต่ไม่เขียน response schemas ซ้ำกับ Go DTOs ส่วน Contract correctness ฝั่ง response ใช้ generation drift check, API integration tests และ E2E tests หากภายหลัง generator สร้าง runtime schemas ได้จึงค่อยเพิ่มโดยไม่ดูแล schema สองชุดด้วยมือ

## Error และ Conflict Model

`lib/api/error.ts` แปลง generated error envelope เป็น discriminated client error ที่อย่างน้อยรักษา HTTP status, stable `code`, `fieldErrors` และ `requestId` ส่วน fields เฉพาะ conflict ต้องมาจาก Go DTO จริงก่อนนำมาใช้

| Error | Frontend policy |
|---|---|
| `401` | ล้าง pending user-scoped memory และใช้ full-document `location.replace("/login")` เพื่อทิ้ง Router/RSC state เดิม โดยไม่ใช้ client UI เป็น authorization boundary |
| `403` | แสดงข้อความทั่วไป ไม่เปิดเผย resource ownership |
| `404` | ใช้ route/feature not-found state ตามบริบท |
| `422 VALIDATION_ERROR` | map `fieldErrors` เข้าฟอร์มและ focus error แรก |
| `409 RESOURCE_CONFLICT` | คง draft และแสดง current server state/version ให้ผู้ใช้ตรวจ ก่อน reload หรือ submit intent ใหม่ |
| `409 IDEMPOTENCY_CONFLICT` | ห้ามเปลี่ยน key แล้ว retry payload ใหม่ ให้คง intent เดิมและตรวจผลตาม API contract |
| `410 UNDO_EXPIRED` | ปิด Undo state และแจ้งว่าช่วงเวลากู้คืนหมดแล้ว |
| `429` | แสดงข้อความกลางตาม Auth policy และไม่แสดง limit keys/remaining count |
| Network/`5xx` | คง input, แสดง retry และ `requestId` เมื่อมี โดย mutation ที่ขาด response ถือว่าผลยังไม่แน่ชัด |

Components ไม่ branch จาก raw status code เอง Feature presenter เลือกข้อความภาษาไทยและ recovery action จาก typed error ห้ามแสดง raw server message, stack หรือ response body

## Money และ Date-Time

### Money

Wire format ใช้ `amountMinor` เป็น decimal string ตาม PRD:

~~~text
ค่าที่ผู้ใช้กรอก  "1250.75"  บาท
ค่าที่ส่ง API     "125075"   สตางค์
ค่าที่ helper ใช้ 125075n     bigint ชั่วคราว
ค่าที่แสดง        ฿1,250.75
~~~

- Form เก็บ string และ parse บาทเป็นสตางค์โดยไม่ผ่าน floating-point arithmetic
- JSON และ props ที่ข้าม Server/Client boundary คงเป็น string เพราะ JSON ส่ง `bigint` โดยตรงไม่ได้
- Money helper ใช้ `bigint` สำหรับ exact comparison, sign และ formatting preparation
- Frontend ไม่คำนวณ Balance, Budget usage, monthly net หรือ report aggregates
- Chart adapter แปลงสำเนาเป็น `number` เพื่อวาดพิกัดเท่านั้น Label, tooltip และ accessible table ใช้ค่า string ต้นฉบับที่ format แบบ exact
- หาก chart value เกิน precision ที่ adapter รองรับ ให้ยังคงค่าข้อความที่ถูกต้องและถือ geometry เป็นภาพประกอบ ไม่เป็น source of truth

### Date-Time

แยก semantic types แทนการใช้ JavaScript `Date` กับทุกค่า:

| ชนิด | Wire form | ตัวอย่าง |
|---|---|---|
| Instant | ISO 8601 พร้อม offset หรือ `Z` | `2026-09-07T10:30:00+07:00` |
| Local Date | `YYYY-MM-DD` | `2026-09-07` |
| Year-Month | `YYYY-MM` | `2026-09` |

- แสดง Instant ด้วย `Intl.DateTimeFormat` ที่กำหนด locale ไทย, Gregorian calendar และ `timeZone: "Asia/Bangkok"`
- ห้าม parse Local Date ด้วย `new Date("YYYY-MM-DD")` เพราะ timezone อาจทำให้วันเลื่อน ให้ parse ส่วนปี/เดือน/วันใน date adapter
- Date picker library อาจใช้ `Date` ภายในได้ แต่ conversion ต้องอยู่ที่ adapter boundary และคืน Local Date string ให้ feature
- Go API เป็นผู้ตัดสิน calendar month, inclusive range และ report preset semantics

## UI System, Theme และ Responsive Design

ใช้ shadcn/ui source ที่อยู่ใน `components/ui` กับ Tailwind CSS v4 และ CSS variables ภายใน Frontend app เดียว ไม่แยก workspace package

รายละเอียด presentation และ tokens ที่เจ้าของยืนยันอยู่ใน [UI Style Guide](../product/ui-style-guide.md) และคู่มือค่าดีไซน์พร้อมตัวอย่าง components สำหรับนักพัฒนาอยู่ใน [DESIGN.md](../../DESIGN.md) เอกสารเหล่านี้ไม่เปลี่ยน data/state ownership หรือ Container/Presentational boundaries ที่กำหนดไว้ใน architecture นี้

- UI primitives ไม่มี finance behavior และไม่ import features
- Feature components ประกอบ primitives และอยู่กับ capability ที่เป็นเจ้าของ
- Design tokens ครอบคลุม neutral background, pale blue primary accent, semantic success/warning/error, spacing, radius, soft elevation และ focus ring ตาม UI Style Guide โดย map เข้ากับ UI system เดิม
- สีไม่เป็นช่องทางเดียวในการสื่อ state ทุก status มีข้อความ, icon หรือ marker ประกอบ
- Theme มีค่า `light`, `dark`, `system` เก็บใน browser-local cookie โดย Next.js อ่าน cookie ตอน server render เพื่อหลีกเลี่ยง theme flash
- UI ใช้ภาษาไทยและ `<html lang="th">` โดยยังไม่ติดตั้ง i18n framework

Responsive screen ใช้ semantic component tree และ read model เดียวก่อน แล้วแยก presentation เฉพาะเมื่อ interaction ต่างจริง เช่น transaction cards บน Mobile กับ table บน Desktop ห้าม render เนื้อหาสองชุดพร้อมกันเพียงเพื่อซ่อนด้วย CSS เพราะ screen reader อาจอ่านซ้ำและ DOM โตโดยไม่จำเป็น

Charts ใช้ [shadcn Chart](https://ui.shadcn.com/docs/components/chart) บน Recharts รุ่นที่ lockfile pin ตอนติดตั้ง:

- Category comparison ใช้ bar แนวตั้งเมื่อพื้นที่แสดงผลกว้างตั้งแต่ 768px และแนวนอนเมื่อแคบกว่า ตาม PRD/UI Style Guide โดยใช้ read model และ filter state เดียวกัน
- Trend ใช้ grouped bars สำหรับ Income/Expense และ line สำหรับ net ตาม PRD
- เปิด accessibility layer และรองรับ keyboard/focus
- ทุก chart มี heading, legend, text summary และตารางค่าที่เข้าถึงได้โดยไม่พึ่ง hover
- Chart code อยู่ใน client boundary และโหลดเฉพาะ Dashboard/Reports routes

## Security และ Privacy

### Session และ CSRF

- Go API ออก session cookie แบบ Secure, HttpOnly, SameSite=Strict และใช้ `__Host-` prefix เมื่อ deployment รองรับตาม PRD
- JavaScript ห้ามอ่าน session cookie Server transport forward cookie ไป Go API เฉพาะ request ที่ต้องใช้
- CSRF token ใช้ cookie แยกที่ browser อ่านได้และ browser transport ส่งเป็น header ตามชื่อที่ Go contract กำหนด
- Login, Sign Up และ authenticated shell ต้องมี safe bootstrap/read path เพื่อรับ CSRF cookie ก่อน unsafe request
- Go API ตรวจ CSRF token ร่วมกับ Origin/Fetch Metadata ตาม API policy และ [Echo CSRF middleware](https://echo.labstack.com/docs/middleware/csrf)
- ห้ามส่ง CSRF token ใน URL, finance payload หรือ log

Go API implement Auth lifecycle ตั้งแต่ CSRF/session lookup ถึง Sign Up, Login, Logout และ Change Password แล้ว Frontend browser transport รวม CSRF bootstrap/cache ไว้จุดเดียว พร้อมมี Auth server/client entrypoints/consumers, protected App/Onboarding layouts, Auth/App shells และ responsive navigation; Onboarding, Accounts, Dashboard เริ่มต้น, Income/Expense, recent และ FT-12B Transaction list มี consumers แล้วตาม [Frontend README](../../apps/frontend/README.md) โดย Budget/Reports ยังไม่มี

### Client data handling

- ห้าม log password, cookie, session ID, CSRF/Undo/idempotency token, amount, note หรือ finance payload
- ไม่มี third-party analytics หรือ error monitoring ใน MVP
- `error.tsx` และ `global-error.tsx` แสดงข้อความปลอดภัยและ `requestId` เมื่อ Go API ให้มา
- Production browser console ห้ามพิมพ์ raw error response หรือ form state
- URL มีได้เฉพาะ navigation/query state ที่จำเป็น และต้องไม่บันทึก raw URL/query ใน infrastructure logs
- Authorization และ data isolation อยู่ที่ Go API เสมอ การซ่อนปุ่มหรือ redirect ใน Next.js เป็น UX เท่านั้น

### Response security-header ownership

Security headers คือคำสั่งใน HTTP response ที่บอก browser ว่าจะ cache, รัน script หรือฝังหน้าใน frame ได้อย่างไร แต่ละ header ต้องมีเจ้าของหลักเพียงจุดเดียวเพื่อไม่ให้ Caddy, Next.js และ Go API ส่งค่าซ้ำหรือขัดกัน:

| เจ้าของ | Headers/หน้าที่หลัก | กติกา |
|---|---|---|
| Caddy | HTTPS redirect, TLS และ HSTS | ตั้งที่ public edge ซึ่งเห็น scheme จริง และ preserve security headers จาก upstream |
| Next.js Web | CSP/nonce ของ HTML, `frame-ancestors`, Referrer Policy และ cache policy ของ session-dependent HTML | Policy ต้องรองรับ Next.js scripts/RSC โดยไม่เปิด source กว้างเกินจำเป็น Authenticated HTML ใช้ private/no-store และ static assets ใช้ cache policy แยก |
| Go API | API `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, JSON content type และ `X-Request-ID` | ใช้กับ `/api/*` ทั้ง success/error และไม่เปิดเผย raw internal error |

- Caddy ห้าม overwrite CSP หรือ cache policy ของ upstream ด้วยค่าที่ความหมายต่างกัน
- Next.js กับ Caddy ต้องทดสอบ CSP ร่วมกันก่อน enforce หากใช้ per-request nonce ให้ Next.js เป็นผู้สร้าง nonce และส่ง policy เดียวออกสู่ browser
- `frame-ancestors`/frame protection ลด clickjacking ส่วน CSP ลดผลจาก script ที่ไม่ได้รับอนุญาต แต่ไม่แทน output escaping, CSRF หรือ authorization
- ตรวจ final response ที่ browser ได้จริงทั้ง HTML, static asset และ API route ใน Phase 4 ไม่ตรวจเฉพาะ configuration ของ service ใด service หนึ่ง

สถานะ implementation ปัจจุบัน: Next.js `proxy.ts` สร้าง nonce ต่อ document request และเป็นเจ้าของ CSP/Referrer Policy/private HTML cache policy โดยไม่ตรวจ session; Caddy ส่ง HSTS ที่ HTTPS edge และ preserve upstream policy; Playwright ตรวจ final HTML, static asset และ API responses ผ่าน Preview stack แล้ว

## Loading, Refresh และ Performance

- ใช้ route-level `loading.tsx` สำหรับ navigation และ skeleton ที่รักษาขนาด layout ลด content shift
- ใช้ granular `Suspense` เฉพาะส่วนที่เป็น independent read จริง ไม่แยก screen read model เดียวจนผู้ใช้เห็นข้อมูลคนละ snapshot
- ใช้ `useTransition` กับ URL-driven filters เพื่อแสดง pending state โดยไม่สร้าง client cache
- Go API ต้อง paginate Transaction/Report drill-down และ aggregate Dashboard/Reports ฝั่ง PostgreSQL ตาม PRD
- Client Components ต้องเล็กและเฉพาะ interaction; chart และ component ขนาดใหญ่โหลดตาม route
- User-specific responses ใช้ `no-store` และห้ามเข้า public/shared cache
- Performance validation ต้องวัดกับ representative data และ mobile network ก่อนอ้างว่า Dashboard usable ภายในประมาณ 2 วินาที

## Testing Strategy

ติดตั้ง test foundation สำหรับ transport และ System Status แล้ว และเพิ่ม test ตาม consumer จริงในแต่ละ feature:

| ระดับ | เครื่องมือ | ขอบเขต Frontend | สถานะ |
|---|---|---|---|
| Unit | Vitest | Money/date adapters, URL parsers, error mapping, idempotency intent และ pure presenters | ติดตั้งแล้ว; ครอบคลุม typed errors/presenter และ transport validation |
| Component | Testing Library | Form behavior, field/server errors, keyboard interaction และ responsive variants ที่แยกจริง | ติดตั้งแล้ว; ครอบคลุม System Status, theme control, Auth/App shells, navigation และ safe error UI |
| Feature integration | MSW | Browser transport, form submission และ error/retry flows ด้วย response ตาม generated contract | ติดตั้งแล้ว; ครอบคลุม browser/server transport ผ่าน HTTP boundary และ protected-route decision ผ่าน typed errors |
| End-to-end | Playwright | Critical journeys ผ่าน Next.js, Go API และ PostgreSQL ตาม PRD | ติดตั้งแล้วสำหรับ `/system-status`, initial theme, CSP nonce และ response-header ownership |
| Accessibility | [`@axe-core/playwright`](https://playwright.dev/docs/accessibility-testing) + manual checklist | Automated WCAG findings, keyboard/focus, touch target, chart alternative และ contrast | ยังไม่ติดตั้ง |

Testing rules:

- ทดสอบ user-visible behavior ไม่ผูกกับ internal component structure และหลีกเลี่ยง snapshot ขนาดใหญ่
- Generated contract drift ทำให้ CI fail เมื่อ Go DTOs กับ committed TypeScript output ไม่ตรงกัน
- Automated accessibility violation ที่อยู่ในขอบเขต rule set ทำให้ CI fail โดย Known exception ต้องมีเหตุผลและขอบเขตแคบ
- ระหว่างพัฒนา critical E2E ใช้ Chromium target เดียวเพื่อลดเวลา CI
- ก่อน release รัน WebKit กับ critical Sign Up, Onboarding, Add Transaction, Transfer, Delete/Undo และ viewports ขั้นต่ำ
- ก่อน release ตรวจ Safari จริงบน iPhone/iPad แบบ manual อย่างน้อยหนึ่งรอบ เพราะ automated WebKit ไม่แทน Safari hardware/browser ได้ทั้งหมด
- Viewports ขั้นต่ำคือ Mobile portrait, iPad portrait, iPad landscape และ Desktop ตาม PRD

## Implementation Phases

แต่ละ phase เพิ่มเฉพาะ abstraction ที่มี consumer จริงและอัปเดต Frontend README กับ validation status ตามสิ่งที่ตรวจผ่านจริง

Full Stack Foundation ทำ same-origin routing, server/browser health transport, standalone image และ Playwright smoke ก่อนเริ่ม Phase 1 ด้าน product โดยไม่เพิ่ม Auth หรือ business contract ล่วงหน้า

### Phase 1 — Frontend foundation, Auth และ Onboarding

1. วาง route groups, root metadata ภาษาไทย, responsive shells, theme cookie, session-boundary reset และ error/loading boundaries
2. เพิ่ม generated contract pipeline, contract-prerequisite tracking, server/browser transports, typed error model และ CSRF bootstrap contract เมื่อ Go DTOs พร้อม
3. เพิ่ม React Hook Form, Zod และ test foundations
4. ทำ Login, Sign Up, session redirects และ Onboarding ตาม API implementation
5. เชื่อม same-origin reverse proxy โดยรักษา `/api/*` ให้ Go API และ path อื่นให้ Next.js

### Phase 2 — Ledger

1. Financial Account และ Category lifecycle
2. Create Income/Expense และ Transfer พร้อม idempotency intent
3. Transaction list ที่ใช้ URL search params
4. Edit conflict preservation, Delete/Undo memory provider และ Reconciliation
5. ตรวจ archived references, last-active-account path และ error semantics กับ workflows

### Phase 3 — Planning และ Insights

1. Dashboard จาก screen-oriented read model
2. Monthly Budget และ status thresholds
3. Reports, filter state เดียว, drill-down และ accessible charts/tables
4. ตรวจ Money/Date-Time adapters กับ month/range boundaries

### Phase 4 — Hardening และ Release

1. Critical E2E, contract drift และ automated accessibility gates
2. WebKit/release viewport suite และ manual Safari/iPad validation
3. Performance validation ด้วย representative data และ mobile network
4. Security/privacy review สำหรับ cookies, CSRF, final response headers, logs และ client storage

## Architecture Acceptance Checklist

- [ ] Route files ทำ routing/composition และไม่ถือ finance rules
- [ ] Server/Client module boundaries ไม่ทำ server environment หรือ cookies หลุดเข้า client bundle
- [ ] Login, Sign Up, Logout, Password Change และ `401` reset browser document ตาม session-boundary policy
- [ ] Browser mutation เรียก Go API โดยตรงและไม่มี Next.js BFF ซ้ำ
- [ ] Go DTO generation กับ CI drift check ทำงานก่อนเพิ่ม handwritten response types
- [ ] Contract prerequisites มี Go DTOs/tests ก่อน Frontend consumer และอัปเดตสถานะตาม implementation จริง
- [ ] User-specific reads ใช้ `no-store` และไม่มี persisted finance cache
- [ ] URL, form, theme และ Undo state มี owner/lifetime ตามตาราง
- [ ] Mutation error คง form input และ retry intent ใช้ idempotency key เดิม
- [ ] Conflict, Undo expiry และ session expiry ใช้ stable error semantics จาก API
- [ ] Money และ date-time ไม่พึ่ง floating-point หรือ browser timezone โดยไม่ตั้งใจ
- [ ] Mobile/iPad/Desktop variants ใช้ semantics และ data source เดียวกัน
- [ ] Charts มี text/table alternative และ interaction ที่ไม่พึ่งสีหรือ hover
- [ ] Browser ได้ security headers จาก owner เดียวตาม response type โดยไม่มีค่าซ้ำหรือขัดกัน
- [ ] Tests ที่รายงานว่าผ่านแยกจาก tests ที่ยังไม่ติดตั้งหรือยังไม่ได้รันอย่างชัดเจน

## Category management ของ FT-19B

Server Page `/settings/categories` ทำ initial management read และ protected-route error handling ก่อน compose Category Container `useCategoriesWorkspace` ถือ feature-local reducer ของ create/edit/lifecycle intent กับ ready/pending/recovery และ RHF เป็นเจ้าของ mutable draft ชุดเดียว View/dialogs รับ field bindings, errors, snapshots และ callbacks ผ่าน props เท่านั้น

`lib/api/category.ts` ใช้ generated guards และ safe projection ของ Category response ส่วน API adapter ตรวจ ID/type/state และ exact version ของ mutation เพิ่ม Category conflict projection ใน shared typed error โดยคง Account/Transaction validation เดิม สี/icon สำหรับเขียน derive จาก generated request schema อ่าน legacy appearance ได้โดยไม่แทนค่าเงียบ ๆ ชื่อ trim ตาม Go White_Space แล้ว NFC และนับ Unicode codepoints ส่วน uniqueness เป็นหน้าที่ API

การอ่านหลัง conflict/unknown เปลี่ยน observation แต่ไม่เปลี่ยน base/version/draft การเลือกใช้เวอร์ชันล่าสุดที่คงค่ากรอก หรือการยืนยันแทนค่าฟอร์ม เป็นคนละ action กับ submit ไม่มี automatic mutation replay ชื่อที่พบหรือหมวดที่หายไปไม่ใช่ receipt ของคำขอเดิม Delete รอ API โดยไม่ลบ row แบบ optimistic เพราะ `hasBeenUsed` และ references อาจเปลี่ยนหลังเปิด dialog โดย version เท่าเดิม

Management reads ใช้ `useTransactionViews` เดิม Known same-session success เพิ่ม shared revision แบบ synchronous แม้ Container unmount แล้ว และ invalidate routes เดิมพร้อม Category Settings ส่วน document session revision จาก browser transport ใช้กั้น completion หลัง session reset ไม่มีการเปลี่ยน CSRF bootstrap/abort/retry policy Income/Expense/Transfer intent providers และ lifetime ใต้ authenticated layout คงเดิม ผลตรวจแยกไว้ใน [FT-19B validation](../product/ft-19b-validation.md)

## Implementation เพิ่มเติมของ FT-11B

IncomeIntentProvider และ ExpenseIntentProvider อยู่ใต้ authenticated App layout โดยใช้ [transaction intent protocol](../../apps/frontend/features/transactions/model/transaction-intent.tsx) ร่วมกัน แต่แยก contexts ตาม operation ไม่ย้าย state เข้า local form และไม่ขยาย lifetime เกิน session/document policy เดิม Server Page อ่าน `searchParams.type` เพื่อ compose Income หรือ Expense Container/View แล้ว initial reads โหลด owner-scoped form preferences จาก Go API; บัญชีล่าสุด/หมวดใช้บ่อย derive จาก committed history จึงไม่เพิ่ม persisted client cache รายละเอียด read policy อยู่ใน [Backend README](../../apps/backend/README.md#form-preferences-สำหรับ-incomeexpense-ft-11b) และผลตรวจใน [FT-11B validation](../product/ft-11b-validation.md)


## Implementation เพิ่มเติมของ FT-16

Transfer ใช้ Container/View/schema/provider ใน `features/transactions/transfer/` และ public feature exports เดิม. Server initial reads ใช้ `Promise.all` สำหรับ accounts/recent/preferences; browser mutation เรียก Go API โดยตรง. Preferences ให้ source-only `lastAccountId` และ `categoryIds: []`; destination เป็น explicit selection. Intent factory เดิมมีสาม instances ใต้ authenticated layout จึงแยก key/payload/draft/options ของ Income/Expense/Transfer และใช้ session reset/generation guard เดียวกัน. Transfer Container เรียก shared form orchestration และ read-admission ผ่าน `useTransactionViews` เพื่อไม่คืน stale accounts/recent หลัง Delete/Undo.

Edit ใช้ schema-derived discriminated union ระบุ source/destination ตาม variant และ exhaustive mapping ไป complete replacement PATCH. Presentational View รับ bindings/errors/callbacks และแสดงทั้งสอง roles เมื่อเป็น Transfer. Options เก็บ original account set ทั้งสองฝั่งพร้อม archived/fallback labels; Backend เป็น authoritative สำหรับ reference eligibility. Recovery reducer เดิมเก็บ frozen candidate/base snapshot แล้วเทียบทั้งสอง roles/category/amount/note/instant กับ latest โดยไม่ replay unknown PATCH. การเปลี่ยน type ของ latest conflict ไม่ทำ draft หายจนผู้ใช้ยืนยันแทนค่า. Original subsecond instant คงเดิมเมื่อ wall-clock input ไม่เปลี่ยน.

Detail generated validator ตรวจ wire shape และ [semantic boundary](../../apps/frontend/lib/api/transaction.ts) ตรวจ distinct account IDs สำหรับ Transfer. Summary และ timestamp policy เดิมคงอยู่. ผล focused checks และสถานะ HTTPS/owner acceptance แยกไว้ใน [FT-16 validation](../product/ft-16-validation.md).

## Reconciliation state และ current reads (FT-17B)

`features/transactions/reconciliation/` เป็นเจ้าของ operation และฟอร์มใหม่ Provider อยู่ใต้ Transaction lifecycle ใน authenticated layout และแยกจากสาม create intents เดิม State เป็น idle/pending/unresolved/rejected/saved มี key/command/raw draft/frozen option labels และ receipt จาก Go-generated created/no-op contracts ไม่ใช้ shared intent result knobs

Confirmed save เก็บ receipt แล้วเพิ่ม shared revision แบบ synchronous ก่อน await server invalidation แม้ form unmount อยู่ Accounts, Dashboard เริ่มต้น และสาม create forms ใช้ discriminated admitted read โดย loading/failed ไม่มี current financial value Late browser reads และ RSC เก่าคืนยอดไม่ได้ การ invalidation สำเร็จอย่างเดียวไม่แปลว่า browser read พร้อม Saved readiness ต้องมาจาก admitted snapshot ของ session/revision ปัจจุบัน การอ่านซ่อมถูก guard ด้วย session/operation generation และ read revision

Accounts dialog ยังถือ draft/conflict/selection ใน Container เดิม ผล Account mutation เป็น revision-scoped overlay ที่จับ revision/read generation ตั้งแต่เริ่มคำขอ ทิ้งเมื่อ read/session/revision เปลี่ยน จึงไม่มี extra GET บังคับหลัง Account save และ late save ไม่ restamp ยอดเก่าให้เป็นยอดปัจจุบัน

Reason-only editor และ client detail dispatcher อยู่ใน transactions/edit ส่วนแสดงผลรับ immutable saved identity กับ bindings/callbacks ไม่เรียก API จาก View Unknown ต้อง latest GET ก่อน mutation ใหม่ Matching reason เป็น desired observed state เท่านั้น ไม่พิสูจน์ว่าคำขอเดิมชนะ Draft, candidate และ latest คงแยกกันจนผู้ใช้เลือก

ฟอร์มใหม่ของ FT-17B ใช้ `useTransactionFormReady` ที่อาศัย React `useSyncExternalStore` เพื่อให้ SSR controls ไม่ interactive จน hydration พร้อม ค่าบนฟอร์มเป็น controlled RHF bindings จึงแสดงเหตุผลเดิมใน SSR ตรง saved representation สถานะเตรียมฟอร์มแยกจากการบันทึกทางการเงิน ReasonState, version/conflict และสาม create intents เดิมไม่เปลี่ยน
