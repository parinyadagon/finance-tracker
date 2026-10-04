# UI Foundation — ผล implementation และ validation

## ขอบเขต

รอบแรกของ [ชุดงาน UI / PAR-172](https://linear.app/parinyadagon/issue/PAR-172) ทำ UI-01–UI-03 บน local branch `codex/ui-foundation-dashboard` ซึ่งเริ่มจาก `codex/design-guide` commit `6198e43` ใช้ [PRD](prd-thai.md), [UI Style Guide](ui-style-guide.md) และ [Frontend Architecture](../architecture/frontend-architecture.md) เป็นข้อกำหนด

รอบนี้ไม่มี Backend/API, migration หรือ generated DTO change; Dashboard เต็มพร้อม aggregates/กราฟยังอยู่ FT-20 และ UI-04–UI-09 ยังอยู่นอก implementation รอบนี้

## UI-01 — Tokens, typography และ primitives

เพิ่ม palette น้ำเงินอ่อน/charcoal ผ่าน semantic tokens เดิม พร้อม `action-foreground` แยกสีลิงก์จากพื้น primary โหลด Inter/Noto Sans Thai ด้วย `next/font/google` แบบ self-hosted และรักษา Geist Mono ใช้ radius การ์ด 14px, fields 10px, ปุ่ม pill/ไอคอนวงกลม, elevation 0.2 และ Card `variant="hero"` โดย props เดิมยังใช้ได้

Button/Input/NativeSelect และ ThemeControl ที่ใช้ ToggleGroup มีพื้นที่สัมผัสอย่างน้อย 44px; Textarea มีความสูงขั้นต่ำ 64px และ fields ใช้ตัวอักษร 16px ทั้งจอแคบ/กว้าง รักษา theme cookie/SSR และ data/state ownership เดิม

สีข้อความรอง Light ปรับจาก preview เป็น `#607085` โดยอัปเดต DESIGN.md/Style Guide พร้อมกันเพื่อให้ข้อความบนพื้นหลักอ่านชัด แยก input borders และ focus จากเส้นตกแต่งบาง

### ผลตรวจ — 1 ตุลาคม 2026

| การตรวจ | ผลและหลักฐาน |
|---|---|
| Focused Vitest | **ผ่าน 48/48 tests ใน 9 files**: theme, shells, logout, Login/Sign Up forms, accounts, Income/Expense page-content |
| ESLint | **ผ่าน** |
| Next.js production build | **ผ่าน** รวม TypeScript และ routes เดิม; font assets ถูกสร้างโดย Next.js |
| Contrast calculation | สูตร relative luminance: secondary text `#607085` / page `#f0f4fa` **4.58:1**, input border `#7c8ba1` / white **3.46:1**, primary text / pale blue **7.15:1**, Dark secondary / surface **7.18:1**, Dark input border / surface **4.81:1**, Dark focus / surface **7.69:1** |
| Browser/screenshots | **ยังไม่ได้รัน ณ UI-01**; ratios ข้างต้นไม่แทนการตรวจ browser/focus/zoom จริง |

ยังไม่ใช่การรับรอง accessibility ทั้งแอปหรือผลเจ้าของตรวจรับ; หลักฐาน browser และผลรวมจะบันทึกเมื่อ UI-02/UI-03 พร้อม

## UI-02 — Responsive shells และ navigation

App Shell ใช้ floating sidebar กว้าง 240px ตั้งแต่ 768px และ bottom dock เมื่อพื้นที่แคบกว่า Header บน Mobile อยู่ใน document flow และ wrap ได้ Main สำรองพื้นที่ `96px + safe-area-inset-bottom` ส่วน dock ยกจากขอบล่าง `12px + safe-area-inset-bottom` Sidebar scroll ได้เมื่อความสูงจอไม่พอ และ Auth Shell ใช้พื้น/ระยะตาม tokens เดียวกัน

ยังใช้ navigation tree/model เดิม รวม links ไป Budget/Reports ที่ยังไม่มี implementation; งานนี้ไม่ได้เพิ่ม routes ดังกล่าว รักษา actions, authenticated context, providers และ session/account gate เดิม

Focused Vitest ของ shells/theme/logout/route boundary/account gate รอบส่งมอบ **ผ่าน 28/28 tests ใน 6 files** เพิ่ม regression ของ active menu `/transactions/new`, `/settings/accounts` และ `/` โดยยืนยันว่ามี active link เพียงรายการเดียว หลักฐาน browser/focus/viewport อยู่ในผลตรวจรวมด้านล่าง

## UI-03 — Dashboard เริ่มต้น

[Dashboard](../../apps/frontend/features/reporting/dashboard/dashboard.tsx) ยังคงเป็น presentation จาก props แสดงยอดรวมผ่าน Card hero ที่ 36px บน Mobile/44px ตั้งแต่ 768px ใช้ `BigInt` และ formatter เดิมโดยไม่แปลงยอดเป็น floating point บัญชีอยู่ใน accessible list เดียว มีชื่อ ประเภท ยอดชิดขวา และข้อความ/ไอคอนยอดติดลบ ชื่อและยอดหลายหลัก wrap ได้โดยไม่ตัดข้อมูล

ชื่อเดือนระบุ `calendar: "gregory"` และ `numberingSystem: "latn"` จึงแสดงปี ค.ศ. ตาม PRD พร้อม regression ที่แก้ expectation จาก พ.ศ. Skeleton ใช้รูปทรง hero/section โดยไม่แสดงยอดศูนย์ ไม่มีการเปลี่ยน initial reads, session/account gate, error handling หรือ Income/Expense intent providers

Focused Dashboard/account gate/shells **ผ่าน 12/12 tests ใน 3 files** เพิ่ม test ของยอดที่เกิน JavaScript safe integer, exact total/เศษสตางค์, ชื่อเต็มและ accessible list ไม่เพิ่ม tests ที่ผูกกับ CSS class

## ผลตรวจรวม UI-01–UI-03 — 1 ตุลาคม 2026

ใช้คำสั่งจาก [Frontend README](../../apps/frontend/README.md) และ [Local Development](../../infra/README.md) บน Windows/PowerShell โดยเรียก infrastructure ผ่าน Git Bash ไม่มีการ reset volumes, ข้อมูล หรือ rate-limit counters และไม่เปลี่ยน rate-limit configuration เพื่อให้ tests ผ่าน

| การตรวจ | ผลจริงและหลักฐาน |
|---|---|
| `corepack pnpm test` | **ผ่าน 234/234 tests ใน 50 files** รวมบัญชี, Auth, theme/shells/logout, Income/Expense และ route/read failures |
| `corepack pnpm lint` | **ผ่าน** |
| `corepack pnpm exec tsc --noEmit` | **ผ่าน** |
| `corepack pnpm build` | **ผ่าน** production standalone build; routes เดิมและ self-hosted font assets |
| `bash infra/app.sh preview` | **ผ่าน** Docker production Frontend build และ healthy Preview services |
| `bash infra/app.sh smoke --mode preview` | **ผ่าน** verified TLS, Web/Next.js asset, liveness/readiness 200, routing และ safe error envelope |
| `corepack pnpm test:e2e --workers=1 --output=test-results/ui-foundation-e2e` | **ผ่าน 9 scenarios / ข้าม 1** ใน 1.6 นาที โหมด enabled ตามค่าเดิม; disabled Sign Up scenario ข้ามตาม mode |
| Final Preview status/theme/CSP E2E | **ผ่าน 5/5** หลังแก้ลำดับการแสดง dock และ rebuild Preview; output `test-results/ui-foundation-final-status/` ไม่รัน Auth mutations ซ้ำเพื่อรักษา rate-limit state |
| Browser visual QA | **ผ่าน** Auth Shell/Sign Up และ Dashboard ทั้ง Light/Dark ที่ 390×844, 768×1024, 1024×768, 1440×900 ไม่มี horizontal overflow; เปิดตรวจ screenshots จริงทุกภาพใน matrix นี้ |
| Shared controls regression | **ผ่าน** Income ใช้ Input/NativeSelect/Textarea ขนาดตัวอักษร 16px และความสูงอย่างน้อย 44px (Textarea 64px); ThemeControl 44×44px; ตรวจ Income ทั้ง Light/Dark ที่ 390×844/1440×900 และเปิดตรวจภาพจริง |
| Keyboard/focus, dock และจอเตี้ย | **ผ่าน** nested active routes, focus ที่เมนู Settings ใน sidebar สูง 400px, รายการเข้าถึงได้ผ่าน scrolling; Mobile ปุ่มท้ายฟอร์มบัญชี scroll มาอยู่เหนือ dock และ main มี bottom padding อย่างน้อย 96px; hit-testing ยืนยัน dock ไม่ถูกการ์ดทับ รวม desktop reflow equivalent |
| Theme/CSP/font | **ผ่าน** Light/Dark preference อยู่หลัง reload และ initial HTML ตรง cookie; System เปลี่ยนตาม emulated color scheme; ไม่มี page errors/CSP violations ใน visual QA และไม่มี requests ไป Google Fonts runtime; E2E final headers/nonces ผ่าน |
| Long names/exact money/reload | **ผ่าน** ใช้ผู้ใช้ synthetic จาก E2E เดิม เพิ่มบัญชีชื่อไทยยาวและยอด 90,071,992,547,409.93 บาทผ่านฟอร์ม/API จริงพร้อมบัญชียอดติดลบ; exact total เทียบผล `GET /api/accounts` และยังถูกต้องหลัง reload; accessible list มีจำนวนบัญชีตรงกับ API |
| Reflow/reduced motion | **ผ่าน** ที่ความกว้าง 320 CSS px และ desktop 200% reflow equivalent (720×450 CSS px, device scale factor 2) ทั้ง Light/Dark; emulated reduced motion ลด transition ตาม CSS |
| Contrast | **ผ่านการคำนวณ** text/input/focus ratios ตาม UI-01; เปิดตรวจความอ่านง่ายของ hero/fields/focus ทั้งสองธีม ไม่ใช้สีเพียงอย่างเดียวสื่อยอดติดลบ |
| Backend checks และ Linux/race/CI | **ยังไม่ได้รันในรอบนี้** ไม่มี Backend/API/DTO/migration change; full-stack flows ผ่าน E2E แต่ไม่แทน Backend test suite หรือ CI |
| Disabled Sign Up suite | **ข้ามตาม mode**; รอบนี้ไม่เปลี่ยน availability configuration |
| Native browser menu zoom, Safari/iPad จริง และ safe area บนอุปกรณ์จริง | **ยังไม่ได้รัน**; Chromium emulation/reflow และ CSS `env(safe-area-inset-bottom)` ไม่แทนการตรวจอุปกรณ์จริง |
| เจ้าของทดลองใช้/ตรวจรับ | **ยังรอ**; UI-01–UI-03 ส่ง In Review และ parent ยัง In Progress เพื่อรอ UI-04–UI-09/การตรวจรับผลรวม |

### หลักฐาน local

รอบเปิดตรวจภาพ reflow พบ dock ถูกการ์ดคำเตือนทับบางส่วน จึงแก้ stacking layer ใน UI-02 และตรวจใหม่บน rebuilt Preview ผ่าน ทั้ง screenshots/hit-testing, focused tests, full Vitest, lint, TypeScript, production build และ status/theme/CSP E2E หลักฐานชุดสุดท้ายด้านล่างเป็นภาพหลังแก้แล้ว Full enabled E2E ผ่านก่อนการแก้เฉพาะ CSS stacking นี้

ต้นฉบับ artifacts อยู่ local และไม่ถูก commit ตาม convention ของ repository ภาพ Dashboard ครบ matrix, ภาพ foundation/focus ที่เลือก และสำเนารายงานนี้แนบใน Linear สำหรับตรวจรับ; repository ยังไม่ได้ push:

- `apps/frontend/test-results/ui-foundation-e2e/` — ผล Playwright และ screenshots จาก fixtures เดิม
- `apps/frontend/test-results/ui-foundation/visual-receipt.json` — viewport/theme, dimensions, controls และผลตรวจ 22 screenshots
- `apps/frontend/test-results/ui-foundation/zoom-receipt.json` — วิธีและผล desktop 200% reflow equivalent อีก 2 screenshots
- ชื่อภาพ `dashboard-{light|dark}-{width}x{height}.png` และ `auth-sign-up-{light|dark}-{width}x{height}.png` ครบ matrix ข้างต้น; `income-shared-controls-{light|dark}-{390x844|1440x900}.png` แสดง shared controls
- `dashboard-light-reflow-320.png`, `dashboard-short-sidebar-keyboard-focus.png` และ `dashboard-{light|dark}-zoom-equivalent-200.png` แสดง reflow/focus เพิ่มเติม

ภาพ full-page บน Mobile แสดง dock คงที่ตาม viewport ระหว่างรายการได้ จึงตรวจ clearance ด้วยการ scroll ปุ่มท้ายฟอร์มเพิ่มเติม ไม่สรุปจากภาพ full-page เพียงอย่างเดียว Session อยู่เฉพาะ browser memory ไม่บันทึก cookies/tokens ลง artifacts

### การส่งมอบ

UI-01 commit `f685bf4` และ UI-02 commit `2eb283f` ตามด้วย atomic commit UI-03 ที่รวม Dashboard/tests/README และผลตรวจเอกสารนี้ `DESIGN.md`/UI Style Guide ถูก commit บนฐาน `codex/design-guide` แล้ว และ UI-01 ปรับ contrast เพิ่มเติม; ไม่มี URL บน remote ของ implementation รอบนี้

ส่งมอบเฉพาะ local branch โดยรักษา `TDG.md` untracked เดิม ไม่รวม push, PR, merge หรือ production deployment ส่วน Dashboard เต็มยังอยู่ [FT-20 / PAR-135](https://linear.app/parinyadagon/issue/PAR-135) และ parent UI ยังต้องให้เจ้าของตรวจรับก่อนปิด

## ปรับ interaction feedback ตามผลทดลองใช้ — 1 ตุลาคม 2026

ปรับ primitives ให้ปุ่มหลักยกขึ้น 2px พร้อมสี/เงาเมื่อ hover และยุบเหลือ 98% พร้อมสี pressed เมื่อกด ใช้ transition 150ms และปิด translate/scale เมื่อ reduced motion เมนู App Shell เน้นเฉพาะ route ปัจจุบัน จึงไม่เน้น “เพิ่มรายการ” ค้างบนหน้าอื่น ส่วนหน้ารายการใช้ปุ่ม “เพิ่มรายการ” และลิงก์สลับรายรับ/รายจ่ายแสดงประเภทที่เลือกด้วยพื้น เส้นขอบ น้ำหนักข้อความ และ `aria-current` รักษา semantic links/routes เดิม

Input/NativeSelect/Textarea, Button, Toggle และ navigation ใช้ focus outline 2px เว้นระยะ 2px โดย border ยังคง 1px ไม่มี ring ซ้อน; error ใช้เส้นสี destructive พร้อมข้อความจาก flow เดิม อัปเดต DESIGN.md และ Style Guide ให้ตรงกับพฤติกรรมนี้ ไม่มี API, DTO, database, state ownership หรือ intent provider change และไม่ถือว่า UI-05/UI-06 ส่งมอบครบแล้ว

| การตรวจ | ผลจริงและหลักฐาน |
|---|---|
| Focused Vitest | **ผ่าน 41/41 ใน 6 files**: shells, theme control, logout, accounts และ Income/Expense page-content |
| Full Frontend checks | **ผ่าน 234/234 tests ใน 50 files**, lint, `tsc --noEmit` และ production build |
| HTTPS Preview | **ผ่าน** rebuild/healthy services และ verified TLS smoke; ไม่ reset ข้อมูลหรือ rate-limit counters |
| Status/theme/CSP E2E | **ผ่าน 5/5** ด้วย `corepack pnpm test:e2e test/e2e/system-status.spec.ts --workers=1 --output=test-results/ui-interaction-status` หลัง build interaction styles; rebuild สุดท้ายเพิ่มเพียง icon attribute |
| Browser interaction matrix | **ผ่าน** Chromium Light/Dark ที่ 390×844, 768×1024, 1024×768, 1440×900: active route เดียว, shortcut, keyboard สลับ Income/Expense, focus input/select border 1px/outline 2px/offset 2px, ไม่มี horizontal overflow และ Mobile actions อยู่เหนือ dock |
| Hover/pressed/reduced motion | **ผ่าน** computed styles ทั้งสองธีม: hover ยก 2px/เปลี่ยนสีและเงา, pressed scale 0.98/เลื่อน 1px/ไม่มีเงาทึบ; reduced motion ไม่เคลื่อนหรือย่อ ไม่มี page/CSP errors และไม่มี transaction mutations ใน visual QA |
| Contrast ของปุ่มหลัก | **ผ่านการคำนวณ** Light text/hover **6.29:1**, text/pressed **5.39:1**; Dark text/hover **6.03:1**, text/pressed **4.87:1** |
| Manual screenshots | เปิดตรวจภาพตัวอย่างปุ่ม hover/pressed, หน้ารายการ Light Desktop/Dark Mobile, Income focus Light Desktop/Dark Mobile และ Expense Light 768px; matrix ที่เหลือตรวจด้วย browser assertions ไม่กล่าวอ้าง manual inspection ทุกภาพ |
| Full Auth mutation E2E | **ยังไม่ได้รันซ้ำในรอบ feedback นี้**; ผล 9 ผ่าน/1 ข้ามในรอบ UI-01–UI-03 ด้านบนเป็น baseline ก่อนการปรับนี้ |
| Native Safari/iPad, zoom/safe area บนอุปกรณ์จริง และเจ้าของตรวจรับ | **ยังไม่ได้รัน/ยังรอ**; Chromium emulation ไม่แทนผลอุปกรณ์จริง |

หลักฐาน local อยู่ `apps/frontend/test-results/ui-interaction/receipt.json` และ 30 PNG: ปุ่มปกติ/hover/pressed 6 ภาพ กับหน้ารายการ, Income focus และ Expense อย่างละ 8 ภาพ ไฟล์เหล่านี้เป็น ignored artifacts; archive สำหรับ Linear รวมเฉพาะภาพและ receipt ไม่รวม scripts หรือ session data ส่งมอบเป็น atomic commit เพิ่มเติมบน branch เดิมตาม feedback โดยไม่ push/PR/merge/deploy

## เอา hover animation ออกและเปลี่ยนประเภทเป็น Tabs — 1 ตุลาคม 2026

ตาม feedback ถัดมา เอา hover translate/เงาเพิ่มและ transitions ออกจาก Button, Toggle และ App navigation แล้ว Hover เปลี่ยนสีทันที ส่วน pressed ยังมี feedback ทันทีและเคารพ reduced motion ค่า hover/pressed และ contrast เดิมยังใช้ได้

รายรับ/รายจ่ายใช้ Tabs จาก Base UI ผ่าน primitives กลางที่ปรับจาก registry `@shadcn/tabs` ของ preset เดิม แสดงเส้นใต้แท็บที่เลือกพร้อม `aria-selected`, tablist และ tabpanel ลูกศรเลื่อน focus โดยยังไม่เปลี่ยนประเภท; Enter/Space หรือ click ให้ Container เปลี่ยน URL เดิมด้วย `router.push` ฟอร์มยังแยก Container/Presentational และ intent providers อยู่ใต้ authenticated layout เช่นเดิม

เอาปุ่ม “โหลดตัวเลือกอีกครั้ง” ออกจากท้ายฟอร์มปกติ ย้ายไว้ภายใน alert เมื่อไม่มีบัญชี/หมวดที่ใช้งาน หรือบันทึกถูกปฏิเสธและไม่มี intent ที่รอยืนยัน กรณี read failure ใช้ “โหลดข้อมูลอีกครั้ง” เดิมโดยไม่แสดง reload ซ้ำ ปุ่มเหล่านี้อ่าน views จาก API เท่านั้น ไม่ส่ง transaction และไม่ล้าง draft ส่วน unknown outcome ยังมี “ตรวจผล / ลองอีกครั้ง” กับ “ตรวจรายการล่าสุด” ตามเดิม

| การตรวจ | ผลจริงและหลักฐาน |
|---|---|
| Focused tests | **ผ่าน 19/19 ใน 3 files**: Income/Expense page-content และ Tabs รวม callback ไป URL เดิม, keyboard/manual activation, selected panel association, ไม่มี reload ปกติ, empty/rejected references และ draft preservation |
| Full Frontend checks | **ผ่าน 240/240 tests ใน 51 files**, lint, `tsc --noEmit` และ production build |
| HTTPS Preview/smoke | **ผ่าน** Docker rebuild/healthy services และ verified TLS smoke โดยไม่ reset ข้อมูลหรือ rate-limit counters |
| Status/theme/CSP E2E | **ผ่าน 5/5** ด้วย `corepack pnpm test:e2e test/e2e/system-status.spec.ts --workers=1 --output=test-results/ui-tabs-status` |
| Browser assertions | **ผ่าน** Light/Dark ที่ 390×844, 768×1024, 1024×768, 1440×900: ลูกศรยังไม่เปลี่ยนประเภทก่อน Enter, selected tab/panel ถูกต้อง, click/Back/Forward/reload ตรงกับ URL, ไม่มี routine reload button, ไม่มี horizontal overflow และ Mobile submit อยู่เหนือ dock |
| Hover ใน browser | **ผ่าน** ทั้งสองธีม: translate/scale เป็น none, transition duration 0s, เงาเท่ากับก่อน hover และพื้นเปลี่ยนทันที |
| Screenshots | 18 ภาพพร้อม receipt ใน `apps/frontend/test-results/ui-tabs/`; เปิดตรวจจริงตัวอย่าง Income Light 1440px/768px และ Expense Dark 390px ส่วน matrix ที่เหลือตรวจด้วย assertions |
| Mutations/errors | Visual QA ไม่มี transaction mutations และไม่มี page/CSP errors; session อยู่เฉพาะ memory |
| Full Auth/Income/Expense mutation E2E | **ยังไม่ได้รันซ้ำรอบนี้**; ปรับ selectors ใน Expense fixture จาก link เป็น tab ให้ตรงกับ UI โดยไม่กล่าวอ้างผลเต็ม suite หลังปรับ |
| Native Safari/iPad/อุปกรณ์จริง และเจ้าของตรวจรับ | **ยังไม่ได้รัน/ยังรอ** |

ส่งมอบเป็น atomic commit เพิ่มเติมบน local branch เดิมพร้อม tests, Expense fixture selectors, DESIGN.md, Style Guide, Frontend README และผลตรวจนี้ ไม่มี API/DTO/database change และยังไม่ถือว่า UI-05/UI-06 ส่งมอบครบ Archive สำหรับ Linear รวมเฉพาะ PNG และ receipt ไม่รวม scripts/session data ไม่รวม push, PR, merge หรือ deployment

## Transaction E2E fixtures — 2 ตุลาคม 2026

แก้ Income/Expense fixtures ให้เลือก “เพิ่มรายการ” ภายใน navigation “เมนูหลัก” เพื่อไม่ชนกับ content action ที่มี accessible name เดียวกัน และกำหนดบัญชีเป็น placeholder ก่อนตรวจ empty-form validation เพื่อไม่ให้ remembered-account hints เปลี่ยน first-invalid field ไม่มีการเปลี่ยน UI, API หรือ business rules ใน logical change นี้

หลักฐานก่อนแบ่ง commits: scoped real-API Income/Expense ผ่าน 1 scenario ใน 27.9s ด้วยผู้ใช้ synthetic เดิมบน working tree ที่รวม Small แล้ว (`apps/frontend/test-results/ui-small-resume-output/`) ครอบคลุม validation, lost response/navigation/replay และยอดหลัง reload ผลนี้ไม่ใช่การรัน E2E ของ fixture-only snapshot โดยลำพัง Full E2E หลังแก้ selector มี 8 ผ่าน/1 ไม่ผ่าน/1 ข้าม เพราะ Sign Up ได้ 429 ไม่ reset counters หรือเปลี่ยน configuration เพื่อให้ผ่าน

ตรวจ snapshot ที่ stage แยกจาก Small ก่อน commit แล้ว: `corepack pnpm test` ผ่าน 240/240 ใน 51 files, `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit` และ `corepack pnpm build` ผ่านทั้งหมด ผลนี้ตรวจจากสำเนา index ที่ไม่มี Small changes ไม่รัน Full E2E ซ้ำในรอบแบ่ง commits; ข้อจำกัด 429 ด้านบนยังคงอยู่

## Small ตามอุปกรณ์ — 1–2 ตุลาคม 2026 (local commits)

ปรับ shared primitives และทุกหน้าที่มี implementation แล้วให้กระชับขึ้นบน `codex/ui-foundation-dashboard` จากฐาน `fe744b2` รอบนี้แบ่งส่งมอบเป็น local commits ตามคำขอเจ้าของ: fixture fixes อยู่ใน `9d5fbd6` (`fix(e2e): stabilize transaction navigation fixtures`) และ Small UI พร้อมเอกสารและ fixture ที่เพิ่มการเก็บ Onboarding screenshots อยู่ใน commit `feat(web): apply compact responsive UI sizing` ที่มีเอกสารส่วนนี้ รักษา `TDG.md` untracked เดิม ไม่มี push/PR/merge หรือ production deployment

ใช้ CSS tokens กลาง: controls สูง 36px/ปุ่ม lg 40px, fields 14px และ Textarea ขั้นต่ำ 56px เมื่อ viewport ตั้งแต่ 768px; Mobile และ `pointer: coarse` ใช้ 44px/48px, fields 16px และ Textarea 64px หัวข้อหน้า 20px/22px, Dashboard total 28px/32px, Card padding 12px/hero 16px, fields gap 12px และ sections gap 16px Sidebar 208px, Dashboard สูงสุด 896px, forms/รายการ/บัญชี/Settings 672px และ Auth 384px

คง radius, สี, focus 2px/offset 2px, hover ที่ไม่มี animation และ bottom dock/safe-area spacing เดิม ปรับชื่อบัญชี/ปุ่มแก้ไขที่ยาวให้ wrap ในพื้นที่แคบลง รวม skeleton และหัวข้อ error/404 ให้ตรงกับ layout ใหม่ ไม่ใช้ transform ย่อทั้งหน้า ไม่มี API/DTO/database change หรือการย้าย state/intent ownership การปรับขนาดนี้ไม่ใช่การส่งมอบ UI-04–UI-09 ครบทุกข้อ

| การตรวจ | ผลจริงและหลักฐาน |
|---|---|
| Frontend Vitest | **ผ่าน 240/240 ใน 51 files** รวม Auth, accounts, Dashboard, theme/shells และ Income/Expense; หลังปรับ semantic h1 ของ safe error ตรวจ focused error เพิ่ม **ผ่าน 1/1** |
| Lint / TypeScript / build | **ผ่าน** lint, `tsc --noEmit` และ host production build; rebuilt Preview ผ่าน production compile/TypeScript อีกครั้งหลังปรับ Tabs/หัวข้อ error |
| HTTPS Preview / TLS smoke | **ผ่าน** healthy services และ verified TLS, assets, readiness/routing; ไม่ reset ข้อมูลหรือ rate-limit counters |
| Browser matrix | **ผ่าน 94 checks / 95 screenshots** จาก `test-results/ui-small/receipt.json`: Login, Sign Up, System Status, Dashboard, บัญชี, Income/Expense, รายการล่าสุด และ Settings ทั้ง Light/Dark ที่ 390×844, 768×1024, 1024×768, 1440×900; ตรวจขนาด/ฟอนต์ controls, heading, card spacing และ overflow จริง |
| Touch / keyboard / focus / dock | **ผ่าน** coarse pointer ที่ 1024×768 ทั้งสองธีมคง fields 16px และ controls 44px; focus input border 1px/outline 2px/offset 2px, submit scroll มาอยู่เหนือ dock และ sidebar สูง 400px เข้าถึง Settings ด้วย keyboard ได้ |
| Long names / money / reflow | **ผ่าน** ชื่อบัญชียาว wrap ได้ ยอดรวมตรงกับ API แบบ exact money; ไม่มี horizontal overflow ที่ 320 CSS px และ desktop 200% reflow equivalent (720×450 CSS px, device scale factor 2) ทั้งสองธีม |
| Onboarding screenshots | 8 ภาพ Light/Dark ครบ 4 viewports อยู่ใน `test-results/ui-small-e2e/`; ได้จาก Auth scenario ก่อนล้มเหลวที่ Income selector เปิดตรวจตัวอย่าง Dark 768px แล้ว |
| Error / 404 screenshots | **ผ่าน 4/4 checks** Light/Dark ที่ 390px/1440px พร้อมขนาดหัวข้อและปุ่มกลับหน้าแรก; หลักฐาน `test-results/ui-small/error-receipt.json` และ 4 PNG |
| Final status/theme/CSP | **ผ่าน 5/5** หลัง rebuild สุดท้ายที่แก้หัวข้อ error/404; `test-results/ui-small-final-status/` และ TLS smoke สุดท้ายผ่าน |
| Full E2E รอบแรก | **8 ผ่าน / 1 ไม่ผ่าน / 1 ข้าม**: Auth scenario ไปถึง Income lost-response journey แล้ว strict selector “เพิ่มรายการ” พบทั้งเมนูและ content action จึงแก้ Income/Expense fixtures ให้ scope เมนูอย่างชัดเจน |
| Full E2E หลังแก้ selector | **8 ผ่าน / 1 ไม่ผ่าน / 1 ข้าม**: Sign Up ได้ `429` แทน `201` ตาม rate-limit state ที่สะสม ไม่แก้ configuration/reset counters เพื่อให้ผ่าน; ผลเต็ม suite หลังแก้จึงยังไม่ยืนยัน |
| Scoped Income/Expense E2E | **ผ่าน 1 scenario ใน 27.9s** ผ่าน temporary harness ที่เรียก fixtures เดิมด้วยผู้ใช้ synthetic เดิมโดยไม่ Sign Up: validation, keyboard/viewports, response loss/navigation/replay key เดิม, reload/exact balance, negative balance, pending guards และ account-edit guards; `test-results/ui-small-resume-output/` |
| Fixture prerequisites | ทำ Income empty-form check ให้เลือก placeholder บัญชีก่อน submit เพื่อไม่ให้ remembered-account hint ของผู้ใช้เดิมเปลี่ยน first-invalid field; retry harness ผ่านโดยไม่เปลี่ยน business logic |
| Manual inspection | เปิดตรวจตัวอย่างทั้ง 10 หน้าที่ปรับ รวม coarse pointer และ long-name cards; matrix ที่เหลือตรวจด้วย assertions ไม่กล่าวอ้างเปิดดูทุกภาพ |
| Native Safari/iPad, browser-menu zoom, safe area อุปกรณ์จริง และเจ้าของตรวจรับ | **ยังไม่ได้รัน/ยังรอ**; emulation ไม่แทนผลอุปกรณ์จริง |

Visual matrix ไม่มี transaction mutations และไม่มี page/CSP errors ส่วน scoped fixtures เขียนเฉพาะข้อมูลผู้ใช้ synthetic ผ่าน API จริงตาม flow เดิม Temporary harnesses เป็น ignored local files ไม่รวมใน source หรือ archive; ไม่บันทึก session/cookies ลงหลักฐาน Archive สำหรับ Linear รวมเฉพาะ PNG และ receipts ไม่รวม traces ซึ่งอาจมีข้อมูล session

ระหว่างตรวจแก้ visual harness ให้ใช้ theme cookie ผ่านหน้า Auth สำหรับ System Status ที่ไม่มี theme control และ scroll controls ไปกลาง viewport ก่อนยืนยัน dock clearance; การมองเห็นภายใน viewport เพียงอย่างเดียวไม่ยืนยันว่าปุ่มอยู่เหนือ fixed dock ความล้มเหลวจาก harness ก่อนแก้ไม่ใช่ผลตรวจผ่านของ UI ชุดสุดท้าย

### Checks รอบแบ่ง commits — 2 ตุลาคม 2026

ตรวจชุด Small จาก snapshot ของ index แยกจาก working tree แล้ว: `corepack pnpm test` ผ่าน 240/240 ใน 51 files, `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit` และ `corepack pnpm build` ผ่านทั้งหมด `corepack pnpm exec playwright test --list` อ่านได้ 10 tests ใน 2 files (เป็น discovery ไม่ใช่ผลรัน E2E) ตรวจ hash ยืนยันว่า application/fixture source ตรงกับ working tree ที่ผ่าน HTTPS Preview/browser เดิมข้างต้น ไม่มีการรัน Full E2E หรือ reset counters ซ้ำเพื่อแบ่ง commits ตรวจ relative links และ staged whitespace ผ่าน

## Select และ Calendar-only Date — 2 ตุลาคม 2026 (working tree)

ส่งมอบบน `codex/ui-foundation-dashboard` จาก `6fcaede28a97db7924c38cbd998bc67d516db6ab` เป็น working-tree changes ให้เจ้าของทดลอง **ยังไม่ stage/commit/push/เปิด PR** รักษา `TDG.md` untracked เดิม (SHA-256 `0614e00f18c6636c5579b7257017dcae5b6faf97c603ca1d6b6a05fa6d066d2d`)

เพิ่ม Select, Calendar, Popover จาก registry `@shadcn` (Base UI) โดยไม่ overwrite Button/Input/Textarea เพิ่ม dependencies `react-day-picker@10.0.2` และ `date-fns@4.4.0` บัญชี/หมวด Income/Expense ใช้ controlled Select; DatePicker กลางเลือกวันที่ผ่าน Calendar เท่านั้น พร้อมชื่อเดือน/วันไทย ปี ค.ศ. และปุ่มล้าง ใช้ใน Onboarding/บัญชีและ DateTimePicker ของ transaction forms เวลาเป็น shadcn Input `type="time" step="1"`

Controller/useController อยู่ใน Container; คง schemas, API errors, pinned references และ intent providers เดิม ค่า `YYYY-MM-DD` และ wall-time string ไม่ normalize เมื่อ mount/re-render การแก้/ล้างแต่ละส่วนรักษาอีกส่วน; Calendar ใช้ UTC เป็น civil-date representation ส่วนการแปลง Asia/Bangkok และ historical offsets ยังคงอยู่ใน transaction schema ไม่มี API/DTO/database change หรือ date limits ใหม่เกินปี 1–9999 ของ schema เดิม

Popup ปิดเมื่อ fields ล็อก Escape คืน focus และ validation focus ไป trigger/ช่องเวลา ตรวจและแก้ ref ของ Calendar day button เพื่อให้ลูกศรย้าย focus จริง Onboarding รอปลด pending ก่อน focus server date error Select ที่มีรายการยาวใช้ list เป็น scroll container ภายใน popup สูงไม่เกินพื้นที่ที่มี/20rem เพื่อไม่ให้ options ล้นจอ Mobile รักษา Small tokens, semantic themes, outline focus และปุ่มไม่มี hover animation

### ผลตรวจจริง

| Check | ผลและขอบเขต |
|---|---|
| Focused บัญชี/Income/Expense/navigation | ผ่าน 41/41 ใน 5 files หลังเปลี่ยน controls/fixtures |
| Date controls + Onboarding focused | ผ่าน 20/20; หลังเพิ่ม delayed server date error และ missing date/time ตรวจเพิ่มในชุด timezone ด้านล่าง |
| Timezone `America/Los_Angeles` | ผ่าน 42/42 ใน 5 files: controls, Income/schema, Expense/schema, Onboarding; รวม leap day, ปี 1/99/9999, seconds, partial values, reset, no mount normalization และ historical Bangkok offset |
| Full Frontend `corepack pnpm test` | ผ่าน 257/257 ใน 52 files; มี validation-focus tests ของ missing date/time และ delayed Onboarding date error |
| Final focused controls | ผ่าน 14/14 หลังปรับการเลื่อนรายการ/ใช้ Button outline เดิม |
| `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit`, `corepack pnpm build` | ผ่าน; Docker Preview production build ผ่านด้วย |
| `bash infra/app.sh preview` / `smoke --mode preview` | ผ่าน healthy HTTPS Preview และ verified TLS/web/assets/API/DB/routing/error envelope ไม่ลบ volume/reset counters |
| Final status/theme/CSP E2E | ผ่าน 5/5 (`apps/frontend/test-results/ui-controls-status-final/`) |
| Full E2E | ล่าสุด 8 ผ่าน/1 ไม่ผ่าน/1 ข้าม; ผ่าน Auth → Onboarding → เพิ่ม/แก้บัญชี/validation/conflict แล้วหยุดที่ Sign Up allowance ได้ 429 แทน 201 ตาม counters เดิม; disabled-mode case ข้ามตาม configuration ไม่กล่าวอ้างว่า full suite ผ่าน |
| Scoped real API Income/Expense | ผ่าน 1 scenario (ประมาณ 1 นาที) ด้วยผู้ใช้ synthetic เดิม ไม่ Sign Up; validation/pending, response loss/navigation/replay key+payload เดิม, exact balance/reload, guards, remembered references และ negative balance |
| Onboarding / Accounts popup matrix | ผ่านอย่างละ 1 scenario ด้วย synthetic sessions เดิม บน Preview ล่าสุด ไม่มี Sign Up เพิ่ม; Light/Dark ครบสี่ viewport |
| Popup screenshots/manual inspection | ผ่าน matrix ที่ 390×844, 768×1024, 1024×768, 1440×900; Income/Expense อย่างละ 24 PNG, Accounts/Onboarding อย่างละ 8 PNG รวม 64 PNG ตรวจ overflow, options เลื่อนถึงท้าย, Escape focus return และ touch targets ≥44px บน 390px |
| Native Safari/iPad, native time-picker UX, safe-area อุปกรณ์จริง, browser-menu zoom และเจ้าของตรวจรับ | ยังไม่ได้รัน/ยังรอ; Chromium emulation และ unit tests ไม่แทนการตรวจอุปกรณ์จริงหรือ owner acceptance |

Full unit tests รอบแรกขณะรันพร้อม Docker build timeout 14 scenarios ที่ limit 5s; จำกัด Vitest workers เป็น 4 แล้วตรวจผ่านโดยไม่เพิ่ม timeout/decrease assertions และ exclude `test-results/**` เพื่อไม่เอา temporary Playwright harness มารันเป็น unit tests

E2E รอบก่อนผลล่าสุดพบ fixture วัด touch targets ระหว่าง popup scale animation และ selector วันที่ชนปุ่มล้าง: เปลี่ยนเป็นรอ geometry และ exact labels แล้วตรวจผ่าน Scoped รอบแรกพบ long Select list ล้น viewport จึงแก้ให้ scroll ที่ List; รอบถัดมาพบ icon fallback text ทำให้ assertion เทียบทั้ง trigger ไม่ตรง จึงตรวจ SelectValue แทน แล้ว scoped scenario ผ่านครบ ผล browser ที่ผ่านอ้างอิงรอบหลังแก้ ไม่ใช้ภาพ/ผลล้มเหลวเป็นหลักฐานผ่าน

### หลักฐานและขอบเขตส่งมอบ

- `apps/frontend/test-results/ui-controls-scoped-output/`: Income/Expense flow และ 48 popup PNG ของรอบที่ผ่าน
- `apps/frontend/test-results/ui-controls-onboarding-output/`, `ui-controls-accounts-output/`: popup matrices ของ Preview ล่าสุด รวม 16 PNG
- `apps/frontend/test-results/ui-controls-full-final/`: Full E2E รวม Account/Onboarding evidence และ failure 429; `ui-controls-status-final/`: status/theme/CSP 5/5
- Archive สำหรับ Linear รวมเฉพาะ 64 popup PNG และ receipt ของผลตรวจ ไม่รวม scripts, traces, credentials, session/cookies หรือ temporary harnesses
- อัปเดต README, DESIGN.md และ UI Style Guide ให้ตรงกับ controls ที่ใช้จริง; เอกสารนี้อยู่ใน index ของ Frontend README เดิม ไม่เพิ่ม validation document ใหม่
- อัปเดต evidence/checklists เฉพาะ controls ที่ตรวจผ่านใน PAR-172/173/176/177/179/181 โดยคง status/dependencies/owner acceptance เดิม ไม่ถือว่า UI-04–UI-09 หรือ parent เสร็จครบ


## UIArc Date/Time Picker — 2 ตุลาคม 2026 (working tree)

**สถานะ: ถูกแทนด้วย shadcn Date/Time Picker ในหัวข้อถัดไป** ผลตรวจและ attachments รอบนี้เป็นหลักฐานของเวอร์ชันเดิม ไม่ใช้ยืนยันชุดปัจจุบัน.

### ขอบเขตและที่มา

เปลี่ยน DatePicker/Calendar เป็น [UIArc Date Picker](https://uiarc.dev/components/date-picker) และเวลาเป็น [UIArc Time Picker](https://uiarc.dev/components/time-picker) ตามที่เจ้าของเลือก ติดตั้ง source และ dependencies ผ่านคำสั่งจริงใน Frontend:

```powershell
corepack pnpm dlx shadcn@latest add https://uiarc.dev/r/date-picker.json https://uiarc.dev/r/time-picker.json -y
```

Source อยู่ใน `apps/frontend/components/arc/` โดยรักษา Calendar/rolling value จาก registry แล้วปรับ import aliases, Thai/Gregorian labels, civil-date helpers, scoped CSS tokens และ Base UI portal สำหรับ collision/keyboard/focus/locks Foundation ของ Arc map เข้ากับ Light/Dark/System และ Small เดิม ไม่ overwrite theme tokens ทั้งโปรเจกต์ Trigger ใช้ field radius 10px และปุ่มไม่มี hover animation; ถอด Calendar/dependencies `react-day-picker` และ `date-fns` ที่ไม่ได้ใช้แล้วออก เพิ่ม `motion` ตาม registry โดยยังใช้ `lucide-react` เดิม

วันที่ยังเลือกผ่านปฏิทินเท่านั้นและล้างได้ เวลาแสดง 24 ชั่วโมง มีรายการช่วง 15 นาทีพร้อมค่าปัจจุบันแบบ exact และ Select นาที/วินาทีเพื่อเลือกเวลาละเอียดได้ครบทุกนาที การเปลี่ยนนาทีรักษาวินาทีเดิม; วันที่/เวลาแยกกันและไม่เติมค่า partial อัตโนมัติ

ฟอร์มใหม่ใช้วันและเวลาปัจจุบันตาม Asia/Bangkok จาก server (รวมวินาที) เช่นเดียวกับ requirement TXN-06; reset หลังบันทึกสำเร็จใช้ clock ปัจจุบัน บัญชี/Onboarding ใช้วันที่วันนี้ ส่วน draft/retry intent เดิมไม่ถูกทับ ไม่มี API/DTO/database changes และไม่มีการย้าย RHF หรือ intent state ออกจาก Containers/providers เดิม

### ผลตรวจ

| การตรวจ | ผลและหลักฐาน |
|---|---|
| Frontend unit/component tests | ผ่าน 261/261, 52 files บนโค้ดรายการเวลา 15 นาทีพร้อม precision controls |
| `TZ=America/Los_Angeles` focused controls/schema/Income/Onboarding | ผ่าน 46/46, 5 files รวม Gregorian leap day, seconds, Bangkok midnight, independent clear/reset, validation focus, pending locks และ historical timezone schema |
| Frontend lint / `tsc --noEmit` | ผ่านบน source/fixtures ล่าสุด |
| Production build และ HTTPS Preview | build รอบล่าสุดผ่านใน Preview; smoke ตรวจ TLS/Web/assets/API/DB/routing/error envelope ผ่าน |
| System Status/theme/CSP E2E | ผ่าน 5/5; รอบสุดท้ายอ้างอิง `apps/frontend/test-results/uiarc-status-output/` |
| Real API Income/Expense scoped E2E | ผ่าน 1/1 บน Preview รอบสุดท้าย ใช้ synthetic user เดิม ไม่ Sign Up เพิ่ม ตรวจ default Bangkok time, เลือกเวลา/วินาทีจริง, exact UTC payload, response loss/navigation/replay, guards, preference ordering, balances และ reload |
| Calendar/Time/Select presentation | ผ่าน 80 PNG; Onboarding/Accounts อย่างละ 1/1 และ Income/Expense 1/1 ทั้ง Light/Dark ที่ 390×844, 768×1024, 1024×768, 1440×900 ตรวจ viewport overflow, touch targets, scrolling, selected-time centering และ Escape/focus return; ภาพ viewport สำหรับตรวจ controls โดยตรง |
| Full Auth/Sign Up E2E | ไม่รันซ้ำในรอบนี้; ผลเดิม 8 ผ่าน/1 ไม่ผ่าน/1 ข้าม โดย Sign Up 429 ยังคงเป็นข้อจำกัดเดิม ไม่ reset counters หรือข้อมูลเพื่อให้ผ่าน |
| อุปกรณ์จริงและเจ้าของตรวจรับ | ยังไม่ได้รัน/ยังรอ; Chromium viewport ไม่แทน native Safari/iPad, browser-menu zoom, safe-area อุปกรณ์จริง หรือ owner acceptance |

ระหว่างพัฒนาพบ caption selector ซ้ำจาก accessible/visual text ของ Arc จึงเปลี่ยน fixture ให้เลือก grid ตามชื่อเดือนจริง และพบ unit timeout เมื่อ render รายการ 1,440 นาที จึงใช้ interval 15 นาทีของ Arc พร้อม precision controls; ผลผ่านอ้างอิงรอบหลังแก้ ไม่เพิ่ม timeout หรือลด assertions เพื่อให้ผ่าน

### การส่งมอบและหลักฐาน

- `apps/frontend/test-results/uiarc-scoped-output/`: Income/Expense journey และ Calendar/Time/Select matrices
- `apps/frontend/test-results/uiarc-onboarding-output/`, `uiarc-accounts-output/`: Onboarding/บัญชี calendar matrices
- `apps/frontend/test-results/uiarc-status-output/`: theme/CSP/status E2E
- README, DESIGN.md และ UI Style Guide ปรับให้ตรงกับ controls ปัจจุบัน ส่วนผล shadcn Calendar ในหัวข้อก่อนหน้าเป็นบันทึกของ implementation รอบก่อน ซึ่งถูกแทนด้วย UIArc ในรอบนี้
- ส่งมอบเป็น working-tree changes บน `codex/ui-foundation-dashboard` จาก `6fcaede` ไม่ stage/commit/push/PR/production deployment และรักษา `TDG.md` เดิม
- แนบ `uiarc-validation.md` และ `uiarc-picker-evidence.zip` (80 PNG + receipt/report, 6,104,592 bytes) ใน PAR-172 พร้อมติ๊ก 11 ข้อที่ตรวจผ่านใน PAR-172/173/176/177/179/181 และอ่านกลับยืนยัน metadata/status/dependencies/checklists เดิม; หลักฐานไม่มี scripts/traces/session/cookies/credentials ของ temporary harnesses

## shadcn Date/Time Picker — 2 ตุลาคม 2026 (working tree)

### ขอบเขตและพฤติกรรมปัจจุบัน

แทน UIArc ด้วย [ตัวอย่าง Time Picker ของ shadcn](https://ui.shadcn.com/docs/components/base/date-picker#time-picker): วันที่ใช้ Button + Base UI Popover + Calendar จาก registry `@shadcn` เวลาใช้ Input `type="time" step="1"` รองรับวินาทีและซ่อน indicator ตามตัวอย่าง; รูปแบบการแสดง/เลือกเวลาเป็นของ browser และ locale ของอุปกรณ์ ไม่มี custom time popup

- ติดตั้งผ่าน `corepack pnpm dlx shadcn@latest add @shadcn/calendar -y` และตอบไม่ overwrite Button เดิม; `react-day-picker` 10.0.2 / `date-fns` 4.4.0 จาก registry
- ลบ source ทั้ง 9 ไฟล์ใน `components/arc`, CSS import, registry `@uiarc`, dependency `motion`/lock entries และ helpers/tests เฉพาะ Arc แล้ว
- Calendar เลือกวันที่เท่านั้น ไม่มี input date/datetime-local; ภาษาไทย ปี ค.ศ. ปุ่มเดือนก่อน/ถัดไปและ clear แยก ใช้ UTC civil dates ภายในเพื่อไม่เลื่อนวันตาม timezone ของเครื่อง
- Date trigger ใช้ field radius 10px แทน pill และ Time Input ใช้ radius เดียวกัน ตรวจ computed style จริงบน Preview ทุกธีม/viewport ขนาด Small และ focus/hover behavior เดิมยังอยู่
- ค่าเริ่มต้นฟอร์มใหม่เป็นวัน/เวลาปัจจุบันตาม Asia/Bangkok (รวมวินาที); success reset ใช้ clock ใหม่ตาม flow เดิม ส่วน draft/intent/ค่าแก้บัญชีไม่ทับหรือ normalize เมื่อ mount
- Date/time selection และ clear เป็นอิสระ; Controller bindings, validation focus, pending locks, used-account guards, conflict, session reset และ intent providers ยังคงอยู่ที่ Container/schema เดิม ไม่มี API/DTO/database changes

### ผลตรวจจริง

| การตรวจ | ผลและหลักฐาน |
|---|---|
| Focused controls/Accounts/Onboarding/Income/Expense | ผ่าน 59/59, 5 files; controls 16/16 ผ่านอีกครั้งหลังแก้มุม trigger |
| Frontend tests | ผ่าน 259/259, 52 files ด้วย `corepack pnpm test --reporter=dot --maxWorkers=2` |
| Timezone ต่างจากไทย | ผ่าน 44/44, 5 files เมื่อ `$env:TZ='America/Los_Angeles'`; controls/schema/Income/Onboarding รวม leap day, seconds, independent clear/reset, draft preservation, keyboard/focus และ historical offsets |
| Frontend lint / TypeScript | `corepack pnpm lint` และ `corepack pnpm exec tsc --noEmit` ผ่านบน source/fixtures สุดท้าย |
| Production build | `corepack pnpm build` และ Docker Preview production build ผ่านรอบสุดท้าย ไม่มี Arc import ที่เหลือ |
| HTTPS Preview / smoke | `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` ผ่าน ตรวจ TLS/Web/assets/API/DB/routing/error envelope โดยไม่ลบข้อมูลเดิม |
| Real API Income/Expense scoped E2E | ผ่าน 1/1 รอบสุดท้าย (57.1s), ใช้ synthetic user เดิม ไม่สมัครเพิ่ม ตรวจ default Bangkok date/time ใกล้เวลาปัจจุบัน <60s, เวลา/วินาที 13 ผ่าน Input, exact UTC payload, response loss/navigation/replay, guards/preferences/balances/reload |
| Onboarding / Accounts presentation | ผ่านอย่างละ 1/1 รอบสุดท้าย (6.5s / 8.5s), ใช้ session/user เดิม ตรวจ Calendar และ radius 10px |
| Status/theme/System/CSP E2E | ผ่าน 5/5; ใช้ theme cookie ใน HTML แรก, System switching และ CSP nonce |
| Light/Dark / responsive controls | 80 PNG ที่ 390×844, 768×1024, 1024×768, 1440×900; ตรวจ popup bounds/no horizontal overflow, Mobile day/option/time-input touch targets ≥44px, Select scrolling, Escape/focus return และ radius 10px; ตรวจภาพตัวอย่าง Light/Dark ด้วยตนเอง |
| Full Auth/Sign Up E2E | ไม่รันซ้ำ; ผลเดิม 8 ผ่าน/1 ไม่ผ่าน/1 ข้าม โดย Sign Up 429 แทน 201 เป็นข้อจำกัดเดิม ไม่ reset counters หรือข้อมูลเพื่อให้ผ่าน |
| Native device / owner acceptance | ยังไม่ได้รัน Safari/iPad/OS time UI จริง, browser-menu zoom และ safe-area อุปกรณ์จริง; Chromium viewport ไม่แทนการตรวจรับของเจ้าของ |

รอบ Full tests ครั้งแรกขณะมี build ร่วมกันได้ 258 ผ่าน/1 timeout (Income HTTP 5000ms); ข้อนั้นผ่านเมื่อรันแยก 1/1 และทั้งชุดผ่าน 259/259 เมื่อใช้ 2 workers ไม่เปลี่ยน timeout หรือลด assertions ผลผ่านข้างต้นอ้างอิงรอบหลังแก้ ระหว่างตรวจภาพพบ Button pill ชนะ `rounded-field` จึงใช้ `rounded-field!` เฉพาะ Date trigger และเพิ่ม computed-radius assertions ก่อน rebuild/ตรวจ browser รอบสุดท้าย

คำสั่งตรวจ focused ใช้ `corepack pnpm exec vitest run ... --reporter=dot` จาก Frontend; browser ใช้ `corepack pnpm exec playwright test --config test-results/shadcn-{scoped,onboarding,accounts}/playwright.config.ts` เป็น private temporary harnesses ที่เรียก fixtures ของ repository กับ session/user เดิม ส่วน status ใช้ `corepack pnpm exec playwright test test/e2e/system-status.spec.ts --workers=1 --output test-results/shadcn-status-output` ไม่มี harnesses/credentials ถูกส่งมอบ

### หลักฐานและการส่งมอบ

- `apps/frontend/test-results/shadcn-scoped-output/`: 64 PNG สำหรับ Select/Calendar/Time Input ของ Income/Expense
- `apps/frontend/test-results/shadcn-onboarding-output/` และ `shadcn-accounts-output/`: อย่างละ 8 PNG
- `apps/frontend/test-results/shadcn-status-output/`: Status/theme/CSP results
- `apps/frontend/test-results/shadcn-evidence/`: `shadcn-picker-validation.md`, `receipt.json` และ `shadcn-picker-evidence.zip` มีเฉพาะ 80 PNG/receipt/report ไม่มี scripts/traces/session/cookies/credentials
- ผล/attachments UIArc ในหัวข้อก่อนหน้าเป็นหลักฐานย้อนหลังของชุดที่ถูกแทนแล้ว ไม่ใช้ยืนยันชุดปัจจุบัน เอกสารปัจจุบันอยู่ที่ Frontend README, DESIGN.md และ UI Style Guide
- Working-tree changes บน `codex/ui-foundation-dashboard` จาก `6fcaede`; ไม่ stage/commit/push/PR/deploy production รักษา untracked `TDG.md` (SHA256 `0614E00F18C6636C5579B7257017DCAE5B6FAF97C603CA1D6B6A05FA6D066D2D`) และงานเดิมที่ไม่เกี่ยวข้อง
- Linear: อัปเดตเฉพาะขอบเขต controls ที่ตรวจจริง โดยคง status/parent/dependencies/owner acceptance เดิม; parent และ UI-04–UI-09 ยังไม่ใช่งานเสร็จครบ

แนบ `shadcn-picker-validation.md` และ `shadcn-picker-evidence.zip` (5,965,177 bytes) ใน PAR-172 แล้ว; ติ๊ก 11 ข้อใหม่ใน PAR-172/173/176/177/179/181 และอ่านกลับยืนยัน metadata/status/parent/dependencies กับ unchecked checklists เดิม พร้อมระบุ UIArc checks เป็นหลักฐานย้อนหลังของชุดที่ถูกแทนแล้ว

## การส่งมอบ controls เป็น local commit — 2 ตุลาคม 2026

Commit ของชุด controls: `6535304c8e185208062aaecfc25e5406be613ea3` (`feat(web): adopt shadcn select and date-time controls`)

แบ่งชุด Select/Date/Time controls เป็น `feat(web): adopt shadcn select and date-time controls` บน `codex/ui-foundation-dashboard` จาก `6fcaede`; หลักฐาน working-tree/UIArc ก่อนหน้าเป็นบันทึกตามเวลาที่ตรวจ ไม่ใช่สถานะการส่งมอบล่าสุด แยกการแก้ Calendar 320px เป็น commit ถัดไป

ตรวจ snapshot ของ index แยกจาก working tree แล้ว: Frontend tests ผ่าน 259/259 (52 files, 118.42s) ด้วย `corepack pnpm exec vitest run --reporter=dot --maxWorkers=2`; `corepack pnpm lint`, `corepack pnpm build` และ `corepack pnpm exec tsc --noEmit` ผ่าน ใช้ frozen lockfile ใน snapshot และตรวจว่ารหัส source ตรงกับ index หลัง checks ไม่มี screenshots/archives/private harnesses/credentials/TDG.md อยู่ใน commit ไม่ push/เปิด PR/production deploy

## แก้ Calendar overflow ที่ 320px — 2 ตุลาคม 2026 (working tree)

### การแก้ review finding

Reviewer พบ Calendar กว้าง 324px แต่ Popover กว้างสูงสุด 296px ที่ viewport 320px ทำให้คอลัมน์ขวาต้องเลื่อนแนวนอนก่อนเลือก แก้เฉพาะ DatePicker โดยใช้ `max-[360px]:max-w-[calc(100vw-8px)]`, Calendar padding ด้านละ 2px และปุ่มวันที่ 44px ครบเจ็ดคอลัมน์ รวมกว้าง 312px พร้อมพื้นที่ขอบจอด้านละ 4px

PopoverContent เพิ่ม optional `collisionPadding` ส่งต่อให้ Base UI Positioner; DatePicker ใช้ 4px ส่วน caller อื่นยังใช้ default ของ Base UI เดิม ปุ่มใน Calendar ใช้ focus outline offset -2px เฉพาะจอ <360px จึงเห็น outline 2px อยู่ด้านในครบแม้ padding แคบ ตั้งแต่ 360px ใช้ Calendar padding และขนาดเดิม ไม่มีการเปลี่ยน API, validation, default Bangkok date/time, Controller bindings หรือ intent ownership

### ผลตรวจจริง

| การตรวจ | ผล/หลักฐาน |
|---|---|
| Focused controls/Onboarding/Accounts | ผ่าน 40/40, 3 files ด้วย `corepack pnpm exec vitest run components/ui/date-controls.test.tsx features/onboarding/onboarding-page-content.test.tsx features/accounts/accounts-page-content.test.tsx --reporter=dot --maxWorkers=2` |
| Frontend lint / TypeScript | `corepack pnpm lint` และ `corepack pnpm exec tsc --noEmit` ผ่านหลังปรับ fixtures รอบสุดท้าย |
| Production build / HTTPS Preview | `corepack pnpm build` และ `bash infra/app.sh preview` ผ่าน; `bash infra/app.sh smoke --mode preview` ผ่าน TLS/Web/assets/API/DB/routing/error envelope |
| Onboarding presentation | ผ่าน 1/1 (10.8s), Light/Dark ที่ 320×568 และสี่ viewport เดิม ใช้ accountless session เดิม ไม่ Sign Up เพิ่ม |
| Accounts presentation | ผ่าน 1/1 (12.7s), Light/Dark ที่ห้า viewport ใช้ synthetic user เดิม |
| Income/Expense scoped E2E | ผ่าน 1/1 (1.3m), ทั้งสองฟอร์มผ่าน Light/Dark ที่ห้า viewport และ real API navigation/retry/replay/UTC payload/balance/reload เดิม |
| Calendar regression ที่ 320px | ผ่านทั้ง Onboarding/Accounts/Income/Expense × Light/Dark: popup 312px, scrollWidth ≤ clientWidth+1, ปุ่มทั้ง 7 คอลัมน์ ≥44px อยู่ภายใน popup, เลือกคอลัมน์แรก/สุดท้ายโดยไม่ pan, เดือนก่อน/ถัดไป, Home/End/Enter, focus outline อยู่ด้านใน, Escape/focus return |
| Responsive evidence | 108 PNG: 84 Income/Expense, 12 Onboarding, 12 Accounts รวม focus screenshots ที่ 320px; สี่ viewport เดิมคือ 390×844, 768×1024, 1024×768, 1440×900 ทั้ง Light/Dark พร้อม no horizontal overflow/radius 10px/scroll checks |
| Manual visual inspection | ตรวจภาพ Onboarding Dark และ Income Light ที่ 320px เห็นครบ 7 คอลัมน์และ outline ของวันที่ขวาสุดไม่ถูกตัด; vertical scrolling ภายใน popup ยังคงทำงานเมื่อต้องรองรับจอเตี้ย |
| Browser zoom 200% จริง | ยังไม่ได้รัน; Chromium headless viewport 320px ไม่แทน browser-menu zoom และไม่มีการอ้าง CSS/page scale ว่าเป็น browser zoom |
| Full Frontend / Full Auth / native devices | ไม่รันซ้ำรอบนี้เพราะเป็น layout fix; ผล 259/259 และ Full Auth ข้อจำกัด Sign Up 429 ในหัวข้อก่อนหน้าเป็นหลักฐานเดิม Safari/iPad/อุปกรณ์จริงและเจ้าของตรวจรับยังรอ |

รอบ browser แรก fixture วัด geometry ระหว่าง popup เปิด/เปลี่ยนตำแหน่ง จึงได้ day width <44px และ popup y ติดลบชั่วคราว เพิ่มการรอ `getAnimations().finished` และ polling จนปุ่มเต็ม 44px ก่อนวัดใหม่ ไม่มีการลดเกณฑ์ width/overflow/focus assertions หรือเพิ่ม test timeout ผลผ่านในตารางเป็นรอบหลังแก้ fixture

Regression เลือกวันริมซ้ายและผ่าน keyboard ไปวันริมขวา แล้วคืนวันที่เดิมก่อนทำ journey ต่อ เพื่อรักษา draft/payload ของฟอร์ม; scoped E2E ส่ง API payload เดิมและผ่านโดยไม่ reset ข้อมูลหรือ rate-limit counters

### การส่งมอบ

- Source ที่แก้รอบนี้คือ DatePicker, PopoverContent และ shared `test/e2e/control-presentation-fixture.ts` พร้อม README/Style Guide/validation ไม่มี dependency หรือ generated contract changes
- หลักฐานรอบนี้อยู่ใน `apps/frontend/test-results/calendar320-{scoped,onboarding,accounts}-output/`; harnesses เป็น temporary/ignored ไม่รวมใน commit หรือ attachments
- `calendar320-evidence/` มีรายงาน/receipt และ PNG เท่านั้น ไม่รวม scripts, traces, session, cookies หรือ credentials
- Working-tree changes บน `codex/ui-foundation-dashboard` จาก `6fcaede`; ไม่ stage/commit/push/PR/deploy production รักษา `TDG.md` เดิมและการเปลี่ยนแปลงอื่นก่อนเริ่มงาน

แนบ `calendar320-validation.md` และ `calendar320-evidence.zip` (6,490,514 bytes) ใน PAR-172 แล้ว ติ๊ก 7 ข้อใหม่ใน PAR-172/173/176/177/179/181 และอ่านกลับยืนยัน metadata/status/parent/dependencies/unchecked checklists เดิม; ไม่ติ๊ก browser zoom 200% ที่ยังไม่ได้รัน

## การส่งมอบ Calendar fix เป็น local commit — 2 ตุลาคม 2026

ส่งชุดแก้ 320px เป็น `fix(web): prevent calendar overflow on narrow screens` ต่อจาก controls commit `6535304c8e185208062aaecfc25e5406be613ea3`; working-tree notes ก่อนหน้าเป็นสถานะตามเวลาที่ตรวจ ส่งมอบ local commits เท่านั้น ไม่ push/เปิด PR/production deploy

ตรวจ snapshot ของ index ชุดสุดท้ายแยกจาก working tree แล้ว: Full Frontend tests ผ่าน 259/259 (52 files, 130.66s) ด้วย `corepack pnpm exec vitest run --reporter=dot --maxWorkers=2`; `corepack pnpm lint`, `corepack pnpm build` และ `corepack pnpm exec tsc --noEmit` ผ่าน ตรวจ source ทั้ง 461 ไฟล์ว่าตรงกับ index หลัง checks ใช้หลักฐาน HTTPS Preview/108 PNG เดิมเนื่องจาก implementation สุดท้ายไม่เปลี่ยนเพิ่ม; Full Auth E2E และ browser zoom 200% จริงไม่ได้รันซ้ำ ไม่ reset ข้อมูลหรือ rate-limit counters

Hashes ของทั้งสอง commits พร้อมผล checks สุดท้ายบันทึกใน local validation receipt `apps/frontend/test-results/commit-split-20261002/local-commits-validation.md` หลังสร้าง commits และแนบเป็นข้อความใน Linear; receipt/artifacts/private harnesses ไม่อยู่ใน Git commit

## ส่งมอบ local commit ส่วนที่ 1: Account Dialog และ shared primitives — 3 ตุลาคม 2026

| การตรวจ snapshot | ผลจริง |
|---|---|
| `corepack pnpm install --frozen-lockfile` | ผ่าน (exit 0, 57.02s) |
| `corepack pnpm exec vitest run --maxWorkers=1 --reporter=dot` | ผ่าน (exit 0, 213.56s) |
| `corepack pnpm lint` | ผ่าน (exit 0, 15.24s) |
| `corepack pnpm build` | ผ่าน (exit 0, 23.45s) |
| `corepack pnpm exec tsc --noEmit` | ผ่าน (exit 0, 8.73s) |
| `corepack pnpm exec playwright test --list` | ผ่าน (exit 0, 2.13s) |
| Full Frontend tests | 263/263 ผ่าน |

Account Dialog/shared Dialog/Alert Dialog, draft/discard/pending/conflict/status read และ Calendar ซ้อน Dialog พร้อม account tests/workflow ส่งมอบในชุดนี้ ขั้นเปิด Account Dialog ก่อนเพิ่มบัญชีใน Income/Expense รวมอยู่ด้วย ส่วนรหัสผ่านยังเป็นฟอร์มเดิม และ transaction Calendar helper ยังใช้ locator เดิมจากฐาน; บัญชีใช้ชื่อ popup เฉพาะเพื่อแยกจาก Dialog ชั้นนอก

ใช้หลักฐาน Preview เดิมเฉพาะบัญชี/shared controls ที่ implementation ไม่เปลี่ยน: draft/validation/conflict/status read, Light/Dark ห้า viewport รวม320px, Calendar Escape สองชั้น/focus return หลักฐานรวม Password/strict transaction locator ยังไม่ใช่ผลของ snapshot นี้

ตรวจ snapshot ของ index แยกจาก changes ที่ยังไม่ staged ด้วย dependencies จาก frozen lockfile ตรวจ source หลัง checks และตรวจเอกสาร/relative links/staged diff/diff check ก่อน commit Hash บันทึกหลังสร้าง commit ใน ignored local receipt และ Linear จึงไม่ใส่ self-referencing hash ในเอกสารของ commit เอง

ส่งเป็น local commit บน `codex/ui-foundation-dashboard` ไม่ push/PR/merge/production deployment ไม่มี TDG.md/screenshots/archives/private runners/session/cookies/credentials ใน commit Full Auth E2E ไม่รันซ้ำ ผลก่อนหน้ายัง8ผ่าน/1ไม่ผ่าน/1ข้าม (Sign Up429); ไม่ resetข้อมูล/counters Native devices/browser zoom200%/เจ้าของตรวจรับยังรอ ข้อความ working-tree ในรายงานเดิมเป็นประวัติหลักฐานก่อน local commits

## Dialog บัญชีและเปลี่ยนรหัสผ่าน — 3 ตุลาคม 2026 (หลักฐานก่อน local commits)

### Implementation และขอบเขต

ทำบน `codex/ui-foundation-dashboard` จาก `28cd45d2447600ab063b033344a7ff5505fda61c` เพิ่ม Dialog/Alert Dialog จาก registry `@shadcn` ด้วย CLI (Base UI เดิม) และตอบไม่ overwrite Button ไม่มี dependency/lockfile/API/DTO/database/routes change

เพิ่ม `DialogContent variant="form"` และ `closeDisabled`: ต่ำกว่า 768px เต็มจอด้วย `dvh` ตั้งแต่ 768px centered (บัญชีสูงสุด512px / รหัสผ่าน 448px) จำกัดความสูงตาม viewport Header/footer คงที่ body เลื่อน รองรับ safe-area padding, Title/Description/focus trap และ overlay เหนือ dock ปุ่มยังใช้ Small และไม่มี hover animation Calendar เดิมซ้อน Dialog โดย Escape ปิด Calendar ก่อน แล้วคืน focus ไป date trigger

Accounts Container ยังคง RHF, bindings, draft/editing/version, reads, submit, API errors และ conflict; Account Form Dialog เป็น Presentational ฟอร์มสี่ fields ปิดผ่าน X/Escape/ปุ่มปิดแล้วเก็บ draft/errors/conflict ใน memory เปิดงานเดิมต่อได้ หากเปลี่ยนงานที่ draft เปลี่ยนแล้วใช้ Alert Dialog ยืนยัน เริ่ม focus “กรอกต่อ” ไม่กู้หลังออกจากหน้าหรือ reload Pending ล็อก fields/close/submit; unknown outcome คงสถานะและบังคับ status read ก่อน mutation ใหม่ Success อัปเดตรายการจาก API response ปิด Dialog และแจ้งผลบนรายการ

Change Password Container ยัง mounted เมื่อปิด ส่วน Dialog เป็น Presentational ปิดแล้วล้าง password เปิดใหม่ว่าง Field errors ล้างเมื่อเริ่มพิมพ์ ส่วนคำเตือนผลไม่แน่ชัดคงอยู่ทั้งบน Settings และเมื่อเปิดใหม่ Pending ล็อก field/close/submit Failure คงฟอร์ม Success reset browser session state ก่อนกลับ Login ตาม flow เดิม Backdrop ไม่ปิดทั้งสองฟอร์ม และคืน focus ไป trigger ที่เปิด

อัปเดต Frontend README, DESIGN, Style Guide, Password Change workflow/Mermaid/HTML และ Account Lifecycle UI notes โดยไม่เปลี่ยน database transaction boundaries หรือเพิ่ม lifecycle features ที่ยังไม่มี implementation

### ผลตรวจจริง

| การตรวจ | ผลและหลักฐาน |
|---|---|
| Focused Accounts/Settings/Password | ผ่าน 31/31 ใน 3 files: `corepack pnpm exec vitest run features/accounts/accounts-page-content.test.tsx features/auth/settings/change-password-form.test.tsx features/auth/settings/settings-page-content.test.tsx` ครอบคลุม draft/errors เมื่อปิด/เปิด, ยืนยันทิ้งข้อมูล, pending locks, validation focus, conflict/status read, Calendar Escape สองชั้น, password clearing/unknown warning และ reset-before-navigation |
| Full Frontend | ผ่าน 266/266 ใน 52 files รอบสุดท้ายหลังแก้ข้อความ status read (219.65s) ด้วย `corepack pnpm exec vitest run --maxWorkers=1 --reporter=dot` รวมบัญชี/Income/Expense regression ไม่เพิ่ม timeout หรือลด assertions |
| lint / TypeScript / build | `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit`, `corepack pnpm build` ผ่าน Production routes เดิมครบ; source ไม่มี generated DTO change |
| HTTPS Preview / TLS smoke | `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` ผ่าน TLS/Web/assets/API/DB/routing/error envelope ใช้ database/counters เดิม |
| Dialog/Calendar browser regression | ผ่าน 1/1 (29.3s) บน Preview ล่าสุด: Accounts/Password Light/Dark ที่320×568,390×844,768×1024,1024×768,1440×900; viewport bounds/no horizontal overflow, centered widths/fullscreen, body scroll โดย header/footer ไม่ขยับ, Tab/Shift+Tab focus trap, backdrop, X/Escape/close/focus return และ Mobile field/close targets≥44px |
| Calendar ซ้อน Dialog | ผ่านทั้งสองธีม/ห้า viewport: popup อยู่เหนือ form (ตรวจ elementFromPoint), เลือกวัน/เปลี่ยนเดือน/Home/End/Enter, Escape คืน focus และ outer Dialog ยังเปิดอยู่; ที่320px popup312px ครบ7คอลัมน์≥44px focus outline อยู่ด้านใน |
| Account guards/draft | Scoped browser ใช้ synthetic session เดิม: ปิด/เปิด draft พร้อม errors, cancel/discard confirmation, initial Continue focus และ used-account balance/date locks ผ่าน; component success focus return/validation/conflict/unknown-outcome ผ่าน |
| Real account API steps | `account-management-fixture`/`account-validation-fixture` ภายใน Full Auth รอบหลังผ่านก่อนถึง Sign Up rate-limit step: create/edit exact payloads, reload/balance/version, stale-device409/current snapshot, duplicate/invalid guards, lost-responseหลังreal commitและ status read, read failureแล้ว retryเฉพาะread, confirmed-unsent retry ไม่อ้างว่า Full Auth ทั้งscenarioผ่าน |
| Password failure / success | Dialog case ล่าสุดผ่าน 1/1 รวม status read ที่แสดงใน Dialog; Password real API ผ่าน 1/1 (3.5s) ก่อนแก้เฉพาะข้อความบัญชี ไม่มี code รหัสผ่านเปลี่ยนภายหลัง: failureจำลอง network boundaryโดยไม่ส่งmutation, warningคงบนSettings/เปิดใหม่และpasswordว่าง; real API204 ล้างprimary cookie กลับ Login, sessionsสองชุดเดิมได้401/กลับLogin และ loginด้วยpasswordใหม่ได้ ใช้ผู้ใช้syntheticที่Full Authรอบแรกสร้างไว้ ไม่มี Sign Up เพิ่มในscoped runner |
| Full E2E ล่าสุด | 8ผ่าน/1ไม่ผ่าน/1ข้าม: Sign Up allowanceได้429แทน201ที่ `sign-up.spec.ts:420` หลังaccount flowsและLogin/session checks; ยังไม่ถือว่าทั้งsuiteผ่าน ไม่ resetข้อมูล/counters/เปลี่ยนallowance |
| Status/theme/CSP | System Status5/5ผ่านใน Full E2E รวม server theme cookie/System switching/CSP nonce และ response headers |
| Screenshots / visual inspection | 34 PNG จาก Preview ล่าสุด: Dialogบัญชี 10/รหัสผ่าน 10, Calendar 12 (รวม320pxfocus 2), discard confirmation 1 และ status-read notice 1 ตรวจภาพCalendarDark320px/PasswordLight390px/AccountLight1440pxด้วยสายตาเห็น Calendarเหนือform, fields/footer และมุมโค้งตามขนาด |
| ยังไม่ได้รัน/ยังรอ | Safari/iPad/อุปกรณ์จริง, virtual keyboardจริง, OS safe-areaจริง และ browser-menu zoom200% ยังไม่ได้รัน; viewport emulation/`dvh`/safe-areaCSSไม่แทนผลบนอุปกรณ์จริง เจ้าของตรวจรับยังรอ |

### รอบที่ไม่ผ่านก่อนผลสุดท้าย

- Browser harness รอบแรก/สอง query ปุ่มหรือ alert กว้างเกินไปขณะ Dialog กำลัง unmount และ Next route announcer มี role alert เพิ่ม แก้ให้รอ popup unmount/เลือก scope ที่เกี่ยวข้อง ผลในตารางเป็นรอบหลังแก้ fixtures
- Full Auth รอบแรก 8ผ่าน/1ไม่ผ่าน/1ข้าม เพราะ fixture คลิก typeเดิมจน toggleออก เมื่อเปิด create draftที่รักษาไว้ เปลี่ยน `chooseAccountType` ให้เลือกเฉพาะเมื่อยังไม่selected รอบหลัง account API stepsผ่าน แล้วติด Sign Up 429ตามจริง
- Full Frontend รอบแรกผ่าน266/266; รอบที่รันพร้อม build/Preview rebuild มี Income timeout5s และpointer-interaction failureถัดมา ผ่านทั้งชุดเมื่อแยกรัน (266/266) รอบสุดท้ายใช้ 1 worker โดยไม่เปลี่ยน timeout/assertions; ระหว่างตรวจข้อความ status read เกิด timeout/cascade ซ้ำขณะ rebuild แล้วผ่านเมื่อรันแยก

### การส่งมอบและหลักฐาน

ส่งเป็น working-tree changes ยังไม่ stage/commit/push/PR/production deployment; HEAD ยัง `28cd45d` และ TDG.md ยัง untracked hashเดิม `0614E00F18C6636C5579B7257017DCAE5B6FAF97C603CA1D6B6A05FA6D066D2D`

หลักฐาน scoped: `apps/frontend/test-results/dialogs-20261003-output/`; Full E2Eล่าสุด: `apps/frontend/test-results/dialogs-full-auth-final-output/`; รายงาน/receipt/33PNGที่แบ่งปันได้อยู่ `apps/frontend/test-results/dialogs-evidence/` Private harnesses, traces, cookies/session และ credentialsเป็นignored local artifactsและไม่อยู่ในevidence archive

อัปเดต Linear เฉพาะ PAR-172/173/176/180/181 พร้อมติ๊กเฉพาะผลที่ตรวจผ่าน คงmetadata/status/parent/dependenciesและข้อเดิมที่ยังรอ ไม่ปิดparentก่อนเจ้าของตรวจรับ

### ตรวจรอบสุดท้ายหลังทำให้ status read มองเห็นใน Dialog

ข้อความ “รายการบัญชีเป็นข้อมูลล่าสุดแล้ว ตรวจสอบก่อนส่งอีกครั้ง” แสดงภายใน Account Dialog เมื่อยังเปิด และแสดงบนหน้ารายการเมื่อปิด ให้ผู้ใช้เห็นผลของการตรวจสถานะก่อน retry เพิ่ม assertion ใน account component/E2E fixtures และตรวจ Preview โดยจำลอง POST ไม่ถึง API แล้วอ่านรายการจาก API จริง: คง draft, ข้อความ status มองเห็น และ submit กลับมา enabled ผ่าน พร้อมภาพ `dialog-account-status-read.png`

Full Frontend รอบสุดท้ายผ่าน 266/266 ใน 52 files (219.65s, 1 worker) ไม่มี build/browser jobs รันพร้อม; lint/TypeScript/build ผ่านหลังแก้ source นี้ และ Preview ล่าสุดผ่าน Dialog/Calendar case 1/1 (29.3s) ตรวจ Markdown links/code fences และ SVG XML ของเอกสารที่แก้แล้ว ไม่มี broken target

แนบรายงาน final และภาพ status read เพิ่มใน PAR-172; archive เดิมมี 33 PNG ส่วนภาพเพิ่มเติมเป็นภาพที่34 ไม่รวม scripts/traces/cookies/credentials อัปเดต PAR-172/173/176/180/181 โดยอ่านกลับยืนยัน metadata/status/parent/dependencies และ checklist เดิมทั้งหมด ยกเว้น password acceptance checkbox ที่มีหลักฐานผ่านใหม่ Parent ยัง In Progress/รอเจ้าของตรวจรับ


## ส่งมอบ local commit ส่วนที่ 2: Password Dialog — 3 ตุลาคม 2026

| การตรวจ snapshot | ผลจริง |
|---|---|
| `corepack pnpm install --frozen-lockfile` | ผ่าน (exit 0, 53.15s) |
| `corepack pnpm exec vitest run --maxWorkers=1 --reporter=dot` | ผ่าน (exit 0, 216.04s) |
| `corepack pnpm lint` | ผ่าน (exit 0, 15.61s) |
| `corepack pnpm build` | ผ่าน (exit 0, 22.93s) |
| `corepack pnpm exec tsc --noEmit` | ผ่าน (exit 0, 8.66s) |
| `corepack pnpm exec playwright test --list` | ผ่าน (exit 0, 2.18s) |
| Full Frontend tests | 266/266 ผ่าน |

Password Dialog/Container/tests/workflow ส่งมอบต่อจากบัญชี: ปิดแล้วล้าง password, unknown warning คงอยู่, pending locks และ reset-before-navigation ใช้หลักฐาน Password Preview/real API เดิมและ Dialog/screenshots 34 PNG เพราะ production implementation ไม่เปลี่ยนเพิ่ม Transaction Calendar named locator ส่งในส่วนที่3

ตรวจ snapshot ของ index แยกจาก changes ที่ยังไม่ staged ด้วย dependencies จาก frozen lockfile ตรวจ source หลัง checks และตรวจเอกสาร/relative links/staged diff/diff check ก่อน commit Hash บันทึกหลังสร้าง commit ใน ignored local receipt และ Linear จึงไม่ใส่ self-referencing hash ในเอกสารของ commit เอง

ส่งเป็น local commit บน `codex/ui-foundation-dashboard` ไม่ push/PR/merge/production deployment ไม่มี TDG.md/screenshots/archives/private runners/session/cookies/credentials ใน commit Full Auth E2E ไม่รันซ้ำ ผลก่อนหน้ายัง8ผ่าน/1ไม่ผ่าน/1ข้าม (Sign Up429); ไม่ resetข้อมูล/counters Native devices/browser zoom200%/เจ้าของตรวจรับยังรอ ข้อความ working-tree ในรายงานเดิมเป็นประวัติหลักฐานก่อน local commits

## แก้ Calendar locator ใน Income/Expense E2E — 3 ตุลาคม 2026 (หลักฐานก่อน local commits)

### ขอบเขตและสาเหตุ

`verifyControlPresentation` เคยใช้ชื่อ field สร้างชื่อ popup ทำให้ Income/Expense ค้นหา `เลือกวันที่ (Asia/Bangkok)` แต่ DateTimePicker แสดง Calendar dialog ชื่อ `เลือกวันที่ธุรกรรม` เพิ่ม optional `calendarDialogName` โดยค่าเริ่มต้นยังเป็น `เลือก${dateLabel}` และให้ Income/Expense ส่งชื่อ popup จริงแยกจากชื่อ field บัญชี/Onboarding ใช้ค่าเริ่มต้นเดิม

ขั้นเปิด Dialog ส่งมอบใน local commit ส่วนที่1แล้ว: ปรับขั้นเตรียมบัญชีใน Income ทั้งบัญชีหลักและบัญชีตัวอย่างตรวจรับ รวม Expense ให้กด “เพิ่มบัญชีใหม่” เปิด Dialog ก่อนกรอก แก้เฉพาะ E2E helper/fixtures ไม่มี production UI/API/DTO/database/dependency change และคง assertions, timeout ของ fixtures, draft และ retry providers เดิม

### ผลตรวจจริง

| การตรวจ | ผลและหลักฐาน |
|---|---|
| lint | ผ่าน `corepack pnpm lint` |
| TypeScript | ผ่าน `corepack pnpm exec tsc --noEmit` |
| Playwright discovery | ผ่าน `corepack pnpm exec playwright test --list`: 10 tests ใน 2 files |
| Scoped HTTPS Preview | ผ่าน 3/3 (1.2 นาที, 1 worker) ด้วย `corepack pnpm exec playwright test --config test-results/calendar-locator-20261003/playwright.config.ts --reporter=list` ใช้ cookies ของผู้ใช้ synthetic เดิม ไม่ Sign Up เพิ่ม |
| Income/Expense fixtures เดิม | ผ่านทั้งสองฟอร์มใน scenario เดียว (53.1s): เพิ่มบัญชีผ่าน Dialog/real API, validation, Calendar/Select/เวลา, response สูญหายหลัง real commit, เปลี่ยนหน้า/กลับมา, replay key/payload/transaction เดิม, conflict, balances/reload และ used-account guards ตาม assertions ใน fixtures รวมบัญชีตัวอย่างตรวจรับของ Income |
| Default popup name | Onboarding ผ่าน (6.5s), บัญชีผ่าน (9.6s) โดยไม่ส่ง parameter ใหม่: เปิด Calendar, Escape/focus return และ Calendar ภายใน Account Dialog ยังไม่ปิด Dialog ชั้นนอก |
| Themes/viewports | ทั้งสี่ฟอร์มผ่าน Light/Dark ที่ 320×568, 390×844, 768×1024, 1024×768, 1440×900; popup bounds/no horizontal overflow, touch targets ≥44px บน Mobile, เลือกคอลัมน์แรก/สุดท้ายและเปลี่ยนเดือน ที่ 320px popup 312px ครบ 7 คอลัมน์พร้อม focus outline ด้านใน |
| Screenshots | 108 PNG ใน `apps/frontend/test-results/calendar-locator-20261003-output/`: Income 42, Expense 42, บัญชี 12, Onboarding 12 |
| Diff/working tree | `git diff --check` ผ่าน ไม่ stage; HEAD ยัง `28cd45d2447600ab063b033344a7ff5505fda61c` และ TDG.md ยัง untracked/hash เดิม |
| ไม่ได้รันซ้ำ | Full Frontend tests/production build/Full Auth E2E ไม่ได้รันซ้ำในงานที่แก้เฉพาะ fixtures นี้; Full E2E ก่อนหน้ายังเป็น 8 ผ่าน/1 ไม่ผ่าน/1 ข้าม (Sign Up 429) ไม่ reset ข้อมูล/counters ไม่กล่าวอ้างว่า full suite ผ่าน Native devices/browser zoom 200% และเจ้าของตรวจรับยังรอ |

Scoped runner รอบแรกเพิ่ม precondition ที่อ้างชื่อ Dashboard heading ผิด ทำให้หยุดก่อนเข้า fixtures แก้เฉพาะ ignored runner ให้ตรวจ authenticated navigation ที่มีอยู่จริง แล้วรอบสุดท้ายผ่านทั้งหมด ไม่มีการลด assertions หรือเพิ่ม timeout ของ fixtures

### การส่งมอบ

ส่งเป็น working-tree changes บน `codex/ui-foundation-dashboard` ยังไม่ stage/commit/push/PR หลักฐานที่แบ่งปันได้ประกอบด้วยรายงานและ PNG เท่านั้น ไม่รวม private runner/session/cookies/credentials/traces เพิ่มผลและ checked items เฉพาะ scoped checks รอบนี้ใน PAR-172/177/181 โดยคง metadata/status/dependencies และ checklist เดิม ไม่ปิด parent ก่อนเจ้าของตรวจรับ

## ส่งมอบ local commit ส่วนที่ 3: Calendar locator ใน E2E — 3 ตุลาคม 2026

| การตรวจ snapshot | ผลจริง |
|---|---|
| `corepack pnpm install --frozen-lockfile` | ผ่าน (exit 0, 55.15s) |
| `corepack pnpm exec vitest run --maxWorkers=1 --reporter=dot` | ผ่าน (exit 0, 216.37s) |
| `corepack pnpm lint` | ผ่าน (exit 0, 16.08s) |
| `corepack pnpm build` | ผ่าน (exit 0, 23.45s) |
| `corepack pnpm exec tsc --noEmit` | ผ่าน (exit 0, 8.86s) |
| `corepack pnpm exec playwright test --list` | ผ่าน (exit 0, 2.09s) |
| Full Frontend tests | 266/266 ผ่าน |

เพิ่ม calendarDialogName และชื่อ popup จริงใน Income/Expense; ขั้นเปิด Account Dialog เป็นของ commitแรก ใช้ scoped HTTPS Preview เดิม3/3 พร้อม108 PNG ที่ตรงกับ implementation สุดท้าย: Income/Expense ถึง retry/replay/conflict/reload และบัญชี/Onboarding ใช้ชื่อ defaultครบ Light/Dark ห้า viewport

ตรวจ snapshot ของ index แยกจาก changes ที่ยังไม่ staged ด้วย dependencies จาก frozen lockfile ตรวจ source หลัง checks และตรวจเอกสาร/relative links/staged diff/diff check ก่อน commit Hash บันทึกหลังสร้าง commit ใน ignored local receipt และ Linear จึงไม่ใส่ self-referencing hash ในเอกสารของ commit เอง

ส่งเป็น local commit บน `codex/ui-foundation-dashboard` ไม่ push/PR/merge/production deployment ไม่มี TDG.md/screenshots/archives/private runners/session/cookies/credentials ใน commit Full Auth E2E ไม่รันซ้ำ ผลก่อนหน้ายัง8ผ่าน/1ไม่ผ่าน/1ข้าม (Sign Up429); ไม่ resetข้อมูล/counters Native devices/browser zoom200%/เจ้าของตรวจรับยังรอ ข้อความ working-tree ในรายงานเดิมเป็นประวัติหลักฐานก่อน local commits

## UI-04 — ตรวจ ownership ของบัญชี — 3 ตุลาคม 2026 (working tree)

### การเปลี่ยนแปลงและขอบเขต

เพิ่ม `verifyEstablishedAccountOwnership(firstPage, secondPage)` ใน `account-validation-fixture.ts` รับ Pages ใน browser contexts แยกกันของผู้ใช้ที่ผ่าน Onboarding แล้ว ตรวจ API IDs ไม่ปะปนกัน และ Dashboard/รายการบัญชีกับ snapshot ของผู้ใช้แต่ละคนรวม reload เปรียบเทียบชื่อ/ยอดแบบ multiset เพื่อรองรับชื่อเหมือนกันข้ามเจ้าของ ใช้ exact BigInt money formatting เดิม

ส่ง PATCH ข้ามผู้ใช้ทั้งสองทิศทางสำหรับทุกบัญชีด้วย field values/version ปัจจุบัน ต้องได้ `404 NOT_FOUND` โดยไม่มี currentAccount/currentVersion/ownerId/userId/user_id หรือ ID ของบัญชีเป้าหมายใน error จากนั้นตรวจ full account snapshots (รวมชื่อ ยอด version) และ UI หลัง reload ว่าไม่เปลี่ยน Helper เดิมสำหรับผู้ใช้ที่ยังไม่มีบัญชียังคงอยู่ และเพิ่มเรียก helper ใหม่ท้าย Auth scenario ก่อน Expense isolation โดยใช้ sessions ที่ fixture สร้างไว้แล้ว

ไม่พบ production defect รอบนี้ เปลี่ยนเฉพาะ E2E fixtures กับ README/validation ไม่มี UI/API/DTO/database changes; scoped runner ใช้ session เดิมของผู้ใช้ A และ Login ผู้ใช้ทดสอบ B เดิมหนึ่งครั้ง ไม่มี Sign Up ใหม่หรือ successful finance mutations และไม่ reset ข้อมูล/counters

### ผลตรวจจริง

| การตรวจ | ผล/หลักฐาน |
|---|---|
| Accounts component regression | ผ่าน 21/21 ใน 1 file, 40.47s ด้วย `corepack pnpm exec vitest run features/accounts/accounts-page-content.test.tsx --maxWorkers=1 --reporter=dot`; validation focus/draft, pending locks, used-account guards, conflict/version, unknown outcome/status read และ Dialog/Calendar |
| Scoped HTTPS Preview ownership | ผ่าน 1/1, 22.4s (test 18.9s) ด้วย `corepack pnpm exec playwright test --config test-results/ownership-20261003/playwright.config.ts` |
| ผู้ใช้/บัญชี/คำขอ | 2 ผู้ใช้เดิมใน contexts แยกกัน มี active accounts 42 และ 3; PATCH ข้ามเจ้าของครบ 45 ครั้งได้ 404 ทั้งหมด snapshot ของทั้งสองคนเหมือนเดิมก่อน/หลัง ไม่มี Sign Up ใหม่ |
| Dashboard/Accounts และ reload | ตรวจจำนวน/ชื่อ/ยอดรายบัญชีกับ API แบบ multiset และยอดรวม exact; ก่อน/หลังคำขอที่ถูกปฏิเสธ รวม reload ของทั้งสองหน้าและทั้งสองผู้ใช้ผ่าน |
| Browser evidence | 8 PNG เฉพาะ main content: Dashboard/Accounts × 2 ผู้ใช้ × Light/Dark; ผู้ใช้ A ที่390×844 และ B ที่1440×900 เปิดตรวจภาพบัญชีของ B ใน Light ด้วยตนเอง; matrix ห้า viewport/Calendar/Dialog เดิมเป็นหลักฐานแยกก่อนหน้า |
| Frontend lint | `corepack pnpm lint` ผ่าน |
| TypeScript | `corepack pnpm exec tsc --noEmit` ผ่านหลังเก็บ partial source backups เก่าออกจาก compiler scan โดยไม่แก้ tsconfig |
| Playwright discovery | `corepack pnpm exec playwright test --list` ผ่าน 10 tests ใน 2 files; helper ใหม่อยู่ใน Auth scenario เดิม |
| Full Frontend | ผ่าน 266/266 ใน 52 files, 385.50s ด้วย `corepack pnpm test --maxWorkers=1 --reporter=dot` |
| Production build/Preview rebuild | ไม่รันรอบนี้: ไม่มี production source/dependency/config เปลี่ยน ใช้ HTTPS Preview implementation เดิม |
| Full Auth suite/Expense isolation | ไม่รันซ้ำและไม่ถือว่า ownership scoped แทนทั้ง suite; ผล Full E2E เดิมยัง8ผ่าน/1ไม่ผ่าน/1ข้ามจาก Sign Up429 |
| Native devices/zoom/owner acceptance | ยังไม่ได้รัน/ยังรอเหมือนเดิม รอบนี้ปิดเฉพาะหลักฐาน ownership ของบัญชี |

TypeScript รอบแรกไม่ผ่านเพราะ `test-results/commit-split-20261003/original/` เป็นสำเนา source บางไฟล์จากรอบแบ่ง commits ซึ่งมี imports ไปไฟล์ที่ไม่ได้สำรองไว้ ย้ายสำเนาเดิมทั้งโฟลเดอร์ไป task archive ใน Windows Temp และรักษาเนื้อหาเดิมไว้ ตำแหน่งบันทึกใน ignored `test-results/ownership-20261003/artifact-location.json`; ไม่ลบ artifacts หรือแก้ compiler config การรัน Full Frontend ครั้งแรกส่ง argument separator ผิด จึงหยุดก่อนจบแล้วเรียกคำสั่ง 1 worker ที่ถูกต้องข้างต้น ไม่เพิ่ม timeout/ลด assertions

### การส่งมอบ

Working-tree changes บน `codex/ui-foundation-dashboard` จาก `a560b77`; ไม่ stage/commit/push/PR/merge/production deploy รักษา `TDG.md` untracked SHA256 เดิม `0614E00F18C6636C5579B7257017DCAE5B6FAF97C603CA1D6B6A05FA6D066D2D`

หลักฐานที่แชร์ได้อยู่ใน `apps/frontend/test-results/ownership-evidence/`: รายงาน/receipt/8 PNG เท่านั้น ไม่รวม private runner, session, cookies, credentials, traces หรือ snapshots ที่มี account IDs ของผู้ใช้ หลักฐานนี้ใช้ติ๊ก ownership และเกณฑ์รวม PAR-176 กับ checklist UI-04 ใน PAR-172 เมื่อ checks ผ่านครบ; parent ยังรอเจ้าของตรวจรับและงาน UI-06/UI-07/UI-09

แนบ `ownership-evidence.zip` (1,832,878 bytes: 8 PNG/receipt/report เท่านั้น) ใน PAR-172 แล้ว ติ๊ก3ข้อเดิมและผลตรวจใหม่ใน PAR-176 พร้อม checklist UI-04 และ scoped ownership ของบัญชีใน PAR-172; อ่านกลับยืนยันเนื้อหาเดิม/status/metadata/dependencies โดยไม่ติ๊ก archived references/transaction isolation/Full Auth/เจ้าของตรวจรับรวม ParentยังIn Progress ส่วนสถานะPAR-176คงเดิมตามขอบเขตงานนี้ ไม่ปิดissueหรือparent

## ส่งมอบ ownership เป็น local commit — 3 ตุลาคม 2026

รวม ownership helper, การเรียกใน Auth fixture, Frontend README และผล validation เป็นหนึ่ง logical change ด้วย `test(e2e): verify account ownership across existing users` บน `codex/ui-foundation-dashboard` จาก `a560b77` ข้อความ working-tree และสถานะก่อนหน้าเป็นบันทึกตามเวลาที่ตรวจ ก่อนรอบ local commit นี้

เจ้าของสั่งปรับสถานะงานที่ checks ครบเป็น Done แล้ว: PAR-176 เป็น Done ส่วน parent PAR-172 และ UI-06/UI-07/UI-09 เป็น In Progress ตามข้อที่ยังค้าง Parentยังรอการตรวจรับผลรวม

ใช้ผล Full Frontend266/266 และ scoped ownership1/1 (45 cross-owner PATCH404/snapshotsเดิม) ของ source เดิม พร้อมตรวจ staged diff/whitespace/Markdown links และ checks ที่เกี่ยวข้องก่อนcommit รอบนี้ไม่มี production source/dependency/configเปลี่ยน จึงไม่รัน production build/Preview rebuild และไม่รัน Full Authซ้ำ คงข้อจำกัด Sign Up429ตามจริง ไม่ resetข้อมูล/counters

Hash และผล checks ของรอบส่งมอบบันทึกใน ignored local receipt และ Linear หลังสร้าง commit ไม่ใส่ self-referencing hash ใน source ของ commit ไม่รวม TDG.md/screenshots/archives/private runners/session/cookies/credentials และไม่ push/PR/merge/production deployment

## UI-06 — รายการธุรกรรมล่าสุด — 3 ตุลาคม 2026 (working tree)

ทำบน `codex/ui-foundation-dashboard` จาก `feb3b6b` ปิดช่องว่าง regression ของหน้า `/transactions` ที่มี implementation แล้ว ไม่เพิ่ม Transaction list เต็มของ FT-12 หรือแก้ API/DTO/database

### การปรับและขอบเขตหลักฐาน

- เพิ่ม component/presentation/server-reader/Server Page tests รวม28ข้อ ครอบคลุม Income/Expense/Transfer/Adjustment, exact money รวมค่าที่เกิน JavaScript safe integer, nullable references, archived labels, empty state, API limit20, Bangkok/Gregorian date, session401, safe read failure และ keyboard explicit retry
- พบ Adjustment ยอดบวกไม่มีเครื่องหมาย `+` ตาม PRD/workflow จึงแก้เฉพาะ sign ใน `RecentTransactions`; ยอดลบยังใช้ `−` เดิม ไม่เพิ่ม reconciliation/Transfer form หรือ actions ใหม่
- ชื่อบัญชี80/หมวด50/หมายเหตุ500ตัวอักษรแบบ unbroken รวมหมายเหตุหลายบรรทัดและยอดสูงสุดตาม VAL-02 ผ่าน component/browser layout checks จึงไม่เปลี่ยน CSS หรือ Small layout เพิ่ม รักษา semantic list เดียวและ Container/Presentational เดิม
- Browser helper ตรวจลำดับ/ชื่อ/ยอด/เวลาเทียบ API ของ session ปัจจุบันทั้งก่อนและหลัง reload, keyboard เพิ่มรายการ, focus outline, พื้นที่เหนือ bottom dock และไม่มี horizontal overflow ทั้งห้า viewport/สองธีม เรียกท้าย Income/Expense ใน Auth fixture เดิม
- Presentation fixture render component จริงด้วย renderer จาก dependencies ของ Vitest ใน middleware mode (ไม่มี listening server) แล้วใช้ CSS/fonts ของ Preview ผ่าน URL ที่ intercept เฉพาะ test ไม่เพิ่ม production route หรือ mock server API ชุดนี้เป็น controlled fixture ไม่ใช่หลักฐานว่า archive/mutation บน Preview สำเร็จ

### ผลตรวจจริง

| การตรวจ | ผล |
|---|---|
| Focused component/presentation/server-reader/route tests | ผ่าน28/28 ใน4files,19.59s; Full Frontend รอบสุดท้ายตรวจ source หลังปรับ fixture boundaries อีกครั้ง |
| PostgreSQL archived history | `go test -count=1 -run '^TestTransactionReadViewsFilterOwnersArchivesDeletesAndOrder$' -v ./internal/ledger/adapter/postgres` ผ่าน1/1 (2.771s) โดยใช้ Dev PostgreSQL/isolated schema ผ่าน environment ตาม infra README: archived account/category names ยังอ่านได้, deleted rows ไม่แสดง, latest limit/order20 และ owner isolation ผ่าน ไม่แก้/เก็บถาวรข้อมูล Preview |
| ESLint / TypeScript / discovery / production build | `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit`, `corepack pnpm exec playwright test --list` และ `corepack pnpm build` ผ่าน; discovery10tests/2filesไม่ใช่ผล Full E2E |
| HTTPS Preview rebuild/smoke | `bash infra/app.sh preview` และ `bash infra/app.sh smoke --mode preview` ผ่าน verified TLS/Web/assets/API/readiness/routing/error envelope; ไม่มี migration ใหม่ ไม่ reset data/counters |
| Scoped browser หลัง rebuild | ผ่าน3/3 (40.3s): APIจริง20รายการ/reload/keyboard, APIจริงของผู้ใช้เดิมอีกคนที่ว่าง0รายการ และ controlled component stress matrix ทั้งสามชุดผ่าน Light/Dark ที่320×568,390×844,768×1024,1024×768,1440×900 |
| Screenshots/manual inspection | 30 PNG: real list10, real empty10, fixture10; ตรวจภาพ320pxLight/390pxDarkของfixtureและ390pxLight emptyด้วยตา ข้อความ/ยอดครบ ไม่ล้นหรือซ้อน ใช้ DOM geometry assertions ครบmatrix ไม่ใช้ screenshotsแทน functional tests |
| Full Frontend รอบสุดท้าย | `corepack pnpm test --maxWorkers=1 --reporter=dot` ผ่าน294/294 ใน56files,440.92s โดยรันลำพังและคง timeout/assertions เดิม รวมบัญชี/Onboarding/Income/Expense ที่ใช้ presentation/primitives ร่วมกัน |
| Full Auth E2E / native accessibility | ไม่รัน Full Authซ้ำ รอบก่อนยัง8ผ่าน/1ไม่ผ่าน/1ข้ามจาก Sign Up429; ไม่ถือ scoped3/3แทนFull Auth ยังไม่ได้รัน NVDA/VoiceOverจริง, Safari/อุปกรณ์จริง หรือ browser-menu zoom200% |

รอบ Full Frontend แรกได้290ผ่าน/4ไม่ผ่านใน56files (527.76s) โดย4ข้อเป็น Income navigation/replay/validation เดิมที่เกิน timeout5000msขณะมี build/browser jobs ร่วมกัน จากนั้นแยกรัน suite ลำพังผ่าน294/294โดยไม่เพิ่ม timeout/ลด assertions รอบเตรียม browser fixture พบปัญหาของ runner ในการ render JSX, UTF-8 และการรอ redirectก่อนอ่านข้อมูล แก้เฉพาะ test infrastructure ไม่ reset session/rate-limit counters หรือเพิ่ม Sign Up

### การส่งมอบ

เป็น working-tree changes ยังไม่ stage/commit/push/PR/merge/deploy; `TDG.md` untracked/hashเดิม `0614E00F18C6636C5579B7257017DCAE5B6FAF97C603CA1D6B6A05FA6D066D2D` Screenshots/receipts/report ที่แชร์ได้อยู่ใน ignored `apps/frontend/test-results/ui06-evidence/` แยกจาก private sessions/credentials/runners/trace/API snapshots

ติ๊ก PAR-178 และ checklist UI-06 ใน PAR-172 เฉพาะ checks ที่มีหลักฐานชุดนี้ เมื่อ checksครบจึงตั้งPAR-178เป็นDoneและอ่านกลับ ParentยังIn ProgressรอUI-07/UI-09และเจ้าของตรวจรับผลรวม ไม่ติ๊ก transaction/category isolation ทั้งชุดหรือFull Authจากการอ่านบัญชีของผู้ใช้สองคนรอบนี้

ส่งหลักฐาน `ui06-evidence.zip` (2,863,496 bytes:30PNG/receipts/reportเท่านั้น) แนบใน PAR-178 แล้ว ติ๊ก5ข้อที่เหลือและตั้งDone พร้อมติ๊กUI-06ในPAR-172 อ่านกลับยืนยันparentยังIn Progress และteam/project/milestone/priority/assignee/due date/estimate/parent/dependenciesเดิม ชุด lint/TypeScript/discovery/production buildสุดท้ายผ่านหลังตรวจ source รอบสุดท้าย ตรวจrelative links127จุด/code fencesและgit diff --checkผ่าน ไม่มีstaged changesหรือcommitใหม่

### ส่งมอบ UI-06 เป็น local commit

เจ้าของสั่ง commit หลัง read-only review แล้ว ส่งโค้ด Regression/Browser fixtures และเอกสาร UI-06 เป็นหนึ่ง logical change บน local branch ข้อความ working-tree ข้างต้นเป็นสถานะตามเวลาที่ตรวจ เก็บ hashes และผลตรวจ snapshot ของ index ใน ignored local receipt ไม่รวม TDG.md/screenshots/private artifacts และไม่ push/PR/merge/deploy การแก้ Calendar test helpers ส่งเป็น commit ถัดไป

ตรวจ snapshot ของ index แยกจาก working tree: focused tests ผ่าน28/28 (4files,20.77s), lint, production build, TypeScript และ Playwright discovery10tests/2filesผ่าน ตรวจrelative links127จุด/code fencesและstaged whitespaceผ่าน ใช้หลักฐานFull Frontend294/294, PostgreSQL1/1 และHTTPS Preview3/3ของimplementationเดิม ไม่รันFull Authซ้ำ

การเตรียม snapshot ครั้งแรกใช้ junction ของ dependencies จึง build ไม่ผ่านเพราะ Turbopack ไม่อนุญาต symlink ออกนอก filesystem root และ tsc ก่อนbuildยังไม่มี LayoutProps ที่ Next.js สร้าง จากนั้น export index ใหม่และติดตั้งตาม frozen lockfileแบบoffline ผ่าน แล้วbuild/tsc/discoveryผ่านโดยไม่แก้ source/configuration; artifactsทั้งหมดอยู่นอก repository

## แก้ review finding — Calendar helpers ข้ามเดือน — 3 ตุลาคม 2026 (working tree)

Review พบว่า component/E2E helpers ใช้วันแรกใน grid เป็นเดือนที่แสดง ซึ่งอาจเป็น outside day เช่น grid ตุลาคม2026เริ่ม27กันยายน เมื่อเลือก30กันยายน helperจึงสลับเดือนวนและติด timeout แก้เฉพาะ test infrastructure ให้หา civil date ที่ตรงกับชื่อเดือนใน `aria-label` ของ grid แล้วเปรียบเทียบ UTC year/month ผ่าน `test/calendar-navigation.ts` ร่วมกัน จำกัด locator อยู่ภายใน Calendar popup/grid และ E2E รอ caption เปลี่ยนหลังคลิก navigation ไม่เปลี่ยน DatePicker, ค่าเริ่มต้น, timezone/business rules หรือ API/DTO/database และไม่เพิ่ม timeout/ลด assertions

เพิ่ม regression ถาวร6ข้อใน `components/ui/date-controls.test.tsx`: ตุลาคม→กันยายนและย้อนกลับ, มกราคม→ธันวาคมและย้อนกลับ, มีนาคม→29กุมภาพันธ์2024 และปุ่มวันที่ที่อยู่ภายนอก popup ตรวจค่าที่เลือก วินาทีเดิม การปิด popup และ focus return กรณีข้ามหลายปีใน browser อยู่ใน private scoped runner เพื่อไม่เพิ่มเวลาให้ Auth scenario เดิม

| การตรวจ | ผล |
|---|---|
| Red reproduction | helperเดิมไม่ผ่านกรณี3ตุลาคม→30กันยายน ที่ timeoutเดิม5000ms (1ไม่ผ่าน/21ข้าม); ไม่มีปุ่ม distractor ใน reproduction นี้ |
| Date controls หลังแก้ | ผ่าน22/22 ใน1file,29.39s รวม6regressionsใหม่ |
| Focused รอบสุดท้าย | date controls และ account component tests ซึ่งใช้ `selectDate` ผ่าน43/43 ใน2files,69.94s ด้วย `corepack pnpm exec vitest run components/ui/date-controls.test.tsx features/accounts/accounts-page-content.test.tsx --maxWorkers=1 --reporter=dot` |
| HTTPS Preview รอบสุดท้าย | scoped runnerผ่าน2/2 (2.5นาที) ด้วยsessionเดิม: บัญชี/Income/Expense และ Onboarding ทั้งLight/Dark; เลือกข้ามเดือนสองทิศทาง ข้ามปี และ leap day ก่อนตรวจ presentation matrixเดิม |
| Presentation / screenshots | 68PNG ครบ320×568,390×844,768×1024,1024×768,1440×900 ทั้งสองธีม ในทั้งสี่ฟอร์ม; ที่320px popup312px ไม่มี horizontal overflow ครบ7คอลัมน์ขนาดอย่างน้อย44px รวม keyboard/Escape/focus return ของ fixtureเดิม |
| Draft / mutations | คืนวันที่เดิม30กันยายนหลังตรวจและรักษาเวลา/วินาทีของIncome/Expense ไม่กดบันทึกข้อมูล; runnerบัญชี/ธุรกรรมนับ API writesได้0 ไม่มีSign Upใหม่หรือresetข้อมูล/counters |
| Lint / TypeScript / discovery | `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit`, `corepack pnpm exec playwright test --list` ผ่าน; discovery10tests/2filesเป็นการค้นพบtests ไม่ใช่ผลFull E2E |
| Full Frontend / build / Full Auth | ไม่รันซ้ำในรอบtest-helperนี้ ไม่มี production source/dependency/configเปลี่ยนจากUI-06; ผล294/294และbuildของUI-06ข้างต้นเป็นหลักฐานก่อนแก้helper ไม่กล่าวอ้างว่าFull suite300ข้อผ่าน Full Authเดิมยัง8ผ่าน/1ไม่ผ่าน/1ข้ามจากSign Up429 |
| Browser zoom / native devices / owner acceptance | ยังไม่ได้รัน browser-menu zoom200%, NVDA/VoiceOver หรืออุปกรณ์จริง; เจ้าของยังรอตรวจรับผลรวม |

ส่งเป็น working-tree changes ไม่ stage/commit/push/PR รักษา changes ของUI-06และ `TDG.md` เดิม หลักฐาน68PNGและreceipts/reportที่แชร์ได้แยกอยู่ใน ignored `apps/frontend/test-results/calendar-month-evidence/` ไม่รวมprivate runners/session/cookies/credentials/traces

รอบนี้ยังอัปเดตหรือแนบหลักฐานในLinearไม่ได้: อ่านPAR-172และPAR-178แล้วconnectorตอบ `UNAUTHORIZED` / `Reauthentication required` จึงไม่เปลี่ยนchecklist/status/metadata/dependencies และไม่กล่าวอ้างว่าอ่านกลับหลังอัปเดตสำเร็จ ต้องเชื่อมLinearใหม่ก่อนส่งหลักฐานชุดนี้; parentยังรอเจ้าของตรวจรับตามเดิม

## ส่งมอบ Calendar helpers เป็น local commit — 3 ตุลาคม 2026

ส่งต่อจาก UI-06 ใน commit แยก: helperร่วมของ component/E2E เปรียบเทียบ displayed month, popup/grid scoping และ6regressions พร้อม README/validation ข้อความ working-tree ในรายงานก่อนหน้าเป็นประวัติตามเวลาที่ตรวจ ปัจจุบันส่งเป็น local commits เท่านั้น ไม่ push/PR/merge/deploy และไม่รวม TDG.md/screenshots/private artifacts

ตรวจ snapshot ของ index: focused43/43ใน2files (71.49s), lint, TypeScript และ Playwright discovery10tests/2filesผ่าน ตรวจrelative links128จุด/code fences/staged whitespaceและไฟล์ทั้ง6ตรงกับsnapshot ใช้production buildที่ผ่านในUI-06 commitก่อนหน้าเพราะไม่มีproduction source/dependency/configเปลี่ยนในชุดhelper และใช้scoped Preview2/2กับ68PNGเดิมที่ตรงกับโค้ด ไม่รันFull FrontendหรือFull Authซ้ำในรอบcommitนี้ ไม่ถือdiscoveryเป็นผลE2E

บันทึกทั้งสองcommit hashes/checksในignored local receiptเพื่ออัปเดตLinearหลังเชื่อมต่อใหม่ อ่านPAR-172/178/179/181ในรอบcommitแล้วconnectorยังตอบUNAUTHORIZED จึงไม่เปลี่ยนchecklist/status/metadata/dependencies ParentยังรอUI-07/UI-09และเจ้าของตรวจรับตามหลักฐานอ่านกลับครั้งก่อน

## UI-07 — Auth และ Onboarding — 3 ตุลาคม 2026 (working tree)

ทำบน `codex/ui-foundation-dashboard` จาก `242e2f8` หน้า Login/Sign Up/Onboarding และ Modern Minimal/Small implementation มีอยู่แล้ว รอบนี้เพิ่ม regression และ browser evidence โดยไม่เปลี่ยน production source, API, DTO, database, theme cookie หรือ state ownership อ้างอิง [PRD](prd-thai.md), [Authentication/Session](workflows/02-authentication-session/README.md) และ [Onboarding](workflows/04-onboarding/README.md)

### การปรับ

- เพิ่ม20regressions: Public Server Pages12ข้อสำหรับsession/account gate, explicit401, safe error/request ID, explicit retry, availabilityอ่านไม่ได้/ปิดรับสมัครและunexpected error; Login1ข้อสำหรับsafe503/ล้างpasswordแล้วretry; Sign Up4ข้อสำหรับduplicate email/รักษาทุกfield, disabledระหว่างกรอก,429และpassword confirmation; Onboarding3ข้อสำหรับprepare retry, status readล้มเหลวและread-before-mutationเมื่อผลยังไม่แน่ชัด
- เพิ่มAuth presentation helperใช้ฟอร์มจริงและclient validationเป็นreadiness signal ตรวจkeyboardตามลำดับ, focus, password fields, touch targetsและoverflowทั้งLight/Darkที่320×568,390×844,768×1024,1024×768,1440×900 ใช้ข้อมูลdummyที่ไม่ส่งไปAuth API ไม่มีAuth POSTในmatrix แยกเป็น5testsตามviewportเพื่อคงtimeoutเดิม
- เพิ่มOnboarding lost-response helperในAuth scenarioเดิม ไม่เพิ่มSign Upสำหรับhelper: APIสร้างบัญชีจริงได้201แล้วตัดเฉพาะresponse draftยังอยู่ กดretryผ่านkeyboardแล้วอ่านบัญชีก่อนเปิดDashboard ตรวจบัญชี1รายการ/mutation1ครั้ง/ยอดตั้งต้นexactและhistory replace เพิ่มOnboarding form screenshotsที่320pxด้วย
- Disabled fixtureตรวจทั้งหน้า/API403/keyboardไปLoginและ10screenshots ใช้Previewconfigurationจริง พร้อมscoped Loginของผู้ใช้ทดสอบเดิม ไม่มีการเปลี่ยนpolicy/HMAC/data/countersเพื่อให้testsผ่าน

### ผลตรวจจริง

| การตรวจ | ผล |
|---|---|
| Focused Auth/Onboarding/route tests | รอบแรก101ผ่าน/1ไม่ผ่านใน17files,63.23s: testใหม่ค้นrole=statusชนSpinnerภายในparagraph แก้locatorให้ชี้ข้อความสถานะโดยคงassertionเดิม แล้วOnboardingผ่าน10/10,9.64s Full Frontendรอบสุดท้ายตรวจทุกข้ออีกครั้ง |
| Full Frontend | `corepack pnpm test --maxWorkers=1 --reporter=dot` ผ่าน320/320ใน57files,259.68s แบบ1workerและไม่มีbuild/browser jobsพร้อมกัน รวม20regressionsใหม่และบัญชี/Income/Expenseที่ใช้primitivesร่วมกัน |
| Lint / TypeScript / discovery / build | `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit --incremental false`, `corepack pnpm exec playwright test --list` และ `corepack pnpm build` ผ่าน Discovery14tests/2filesไม่ใช่ผลFull E2E; buildสร้างstandalone outputได้ ไม่มีproduction source/dependency/configเปลี่ยนจึงไม่rebuildPreview |
| HTTPS Preview smoke | `bash infra/app.sh smoke --mode preview` ผ่าน TLS/Web/assets/API/liveness/readiness/routing/error envelopeก่อนเริ่ม ไม่rebuildPreviewในรอบtest-onlyนี้ |
| Full enabled browser รอบสุดท้าย | `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1 --output=test-results/ui07-enabled-reviewed-output` ได้12ผ่าน/1ไม่ผ่าน/1ข้าม (1.5นาที); Auth lifecycleหยุดเมื่อSign Up allowanceคาด201แต่ได้429 ไม่เพิ่มtimeout/ลดassertions/resetcounters จึงยังไม่ถือว่าFull Authผ่าน |
| ขั้นที่ผ่านก่อน429 | Sign Up201→prepare204/concurrent prepareสองครั้ง/invalid account422→Onboarding; unknown completion201/อ่านสถานะ/บัญชี1รายการ/mutation1ครั้ง→Dashboardและreload; account gate, session rotation/stale401, Logout, genericcredential failures, Login429/Retry-After, email/usernameLogin200และduplicate username/email422 ผ่าน หลัง429ยังไม่ได้รันส่วนaccountless Login/password/Income/Expense/isolationท้ายAuth scenarioในรอบนี้ |
| Accountless session scoped | ผู้ใช้ทดสอบเดิมไม่เพิ่มSign Up/Login: `/login`และ`/`ไปOnboarding, preparationครั้งแรกจำลองrequestไม่ถึงAPIแล้วkeyboard retryได้204 Category IDs/countsเดิม7income/11expenseและaccountsยังว่าง ผ่าน1/1 (2.3s),อีก1testข้ามตามmode |
| Disabled browser | ตั้งเฉพาะAUTH_SIGNUP_ENABLED=falseบนapi-previewโดยคงenvironmentอื่นตรงกับก่อนตรวจ `SIGNUP_E2E_MODE=disabled corepack pnpm test:e2e --workers=1 --output=test-results/ui07-disabled-output` ผ่าน6/6 (6.1s),ข้าม8enabled testsตามmode รวมAPI403และSSR/CSP/theme tests |
| Existing Login while disabled | scopedใช้credentialsทดสอบเดิม Login200→Dashboard, authenticated Sign Up/OnboardingไปDashboard ผ่าน1/1 (2.7s),อีก1testข้ามตามmode ไม่มีการสมัครเพิ่มและไม่แนบcredentials/sessionในหลักฐาน |
| Onboarding recovery scoped หลังแก้type check | ใช้sessionผู้ใช้ทดสอบที่สมัครไว้ในรอบแรกและยังไม่มีบัญชี ไม่สมัคร/Loginเพิ่ม ส่งcompleteจริง201แล้วตัดresponse กดretryอ่านผล→Dashboard/reload ยอดexact−125075 บัญชี1รายการ/mutation1ครั้ง ผ่าน1/1 (3.3s) ด้วยhelperที่ส่งมอบ |
| Restore Preview config | คืนenvironmentของapi-previewตรงกับก่อนตรวจทุกkey ตรวจเทียบruntimeconfigurationทั้งก่อน/ระหว่าง/หลังแล้ว ต่างเฉพาะSign Up flagระหว่างตรวจ ไม่มีการเปลี่ยนHMAC/limits/windows/delays/databaseหรือresetcounters |
| Browser screenshots | 56PNGที่แชร์ได้: Auth20,Onboarding23 (form10/Calendar10/focus2/unknown1),disabled10,prepare failure1และscoped recovery2 มีDOMgeometry/functionalassertionsร่วมกับภาพ ตรวจภาพSign Up320pxLight,Login390pxDarkและOnboarding unknown outcome1440pxDarkด้วยตา ข้อความ/fields/focusไม่ล้นหรือซ้อน ไม่ใช้ภาพแทนผลAPI/tests |
| Native accessibility / zoom / owner acceptance | ยังไม่ได้รันNVDA/VoiceOver, Safari/อุปกรณ์จริง หรือbrowser-menu zoom200% และยังรอเจ้าของตรวจรับผลรวมอยู่ในUI-09 |

รอบbrowserแรกของhelperใหม่ใช้`route.fetch()`ตรงกับ`.localhost`จึงติดNodeDNS ENOTFOUND จากนั้นใช้`resolveAPIRequestTarget`/Host headerแบบfixturesเดิม รอบต่อมาพบlocatorrole=alertชนNext.js route announcerจึงscopeภายในmain รอบสุดท้ายhelperผ่านและsuiteไปถึง429จริง การตรวจfixtureช่วงแรกมีSign Upจริงในbucketเดิม จึงไม่อ้างว่าallowanceของsuiteเริ่มจากbucketว่าง ไม่เปลี่ยนsecret/window/countersหรือค่าexpectedเพื่อให้ผ่าน

TypeScriptรอบหลังFull Frontendพบ`fullPage`ที่ใช้กับLocator.screenshotในhelperและprivate runner ซึ่งเป็นoptionของPage.screenshotเท่านั้น ถอดoptionที่ไม่รองรับโดยคงการถ่ายmain content แล้วlint/TypeScript/discovery/buildผ่าน พร้อมscoped recovery1/1ด้วยhelperหลังแก้ Full Frontendไม่ต้องรันซ้ำจากการแก้optionเฉพาะE2E/runnerที่ไม่ถูกcollectในVitest

### การส่งมอบและข้อค้าง

ส่งเป็นworking-tree changes ยังไม่stage/commit/push/PR/merge/deploy รักษา `TDG.md` untracked/hashเดิม `0614E00F18C6636C5579B7257017DCAE5B6FAF97C603CA1D6B6A05FA6D066D2D` หลักฐานภาพ/receipts/reportที่แชร์ได้อยู่ในignored `apps/frontend/test-results/ui07-evidence/` ไม่รวมprivate runners, real credentials, cookies/session, traces, API IDsหรือconfiguration secrets

Full enabled Authยังต้องรันหลังrate-limit windowอนุญาตโดยไม่resetcounters และUI-09ยังรอการตรวจรวมกับเจ้าของ รอบนี้LinearตอบUNAUTHORIZED/ต้องเชื่อมต่อใหม่ตั้งแต่อ่านPAR-179 จึงยังไม่ติ๊กchecklist/แนบหลักฐาน/เปลี่ยนstatusและไม่กล่าวอ้างว่าอ่านกลับสำเร็จ คงparentรอการตรวจรับตามเดิม

รอบส่งมอบสุดท้ายlint/TypeScript/discoveryผ่านหลังสร้างprivate scoped recovery runner ตรวจrelative links135จุด/code fencesและgit diff --checkผ่าน ไม่มีstaged changes HEADยัง242e2f8และTDG.md/hashเดิม อ่านPAR-179/172ซ้ำแล้วLinearยังUNAUTHORIZED เก็บreceipt/report/56PNGใน`ui07-evidence.zip`ภายในignored artifactsพร้อมส่งหลังเชื่อมต่อใหม่ ไม่แนบtracesหรือข้อมูลrequest headers

### ส่งมอบ UI-07 เป็น local commit

เจ้าของสั่ง commit หลัง read-only review ซึ่งไม่พบ actionable issue รวม20regressions, Auth presentation/Onboarding recovery fixtures และเอกสารเป็นหนึ่ง logical change ข้อความ working-tree ข้างต้นเป็นประวัติตามเวลาที่ตรวจ ปัจจุบันส่งเป็น local commit บน branchเดิม ไม่ push/PR/merge/deploy และไม่รวม TDG.md/screenshots/private artifacts

ใช้ผล Full Frontend320/320, production build และ HTTPS Preview เดิมที่ตรงกับ source ซึ่งไม่มีการเปลี่ยนเพิ่มเติมหลังตรวจ รัน lint/TypeScript/Playwright discovery และตรวจ staged diff/whitespace/relative links/code fencesก่อน commit เก็บ hash และผลตรวจใน ignored local receipt Full enabled E2E ยังคง12ผ่าน/1ไม่ผ่าน/1ข้ามจาก Sign Up429; UI-09และเจ้าของตรวจรับยังค้าง อ่าน PAR-179 ในรอบ commit แล้ว Linear ยังตอบ UNAUTHORIZED จึงยังอัปเดต checklist/status หรือแนบหลักฐานไม่ได้

## UI-07 / UI-09 — ตรวจรวมและแก้ปี System Status — 4 ตุลาคม 2026 (working tree)

ทำบน `codex/ui-foundation-dashboard` จาก `454af58` ตรวจทุกหน้าที่ implementแล้ว ไม่เพิ่ม feature/API/DTO/database หรือเปลี่ยน state ownership แก้ production เฉพาะวันที่ “ตรวจล่าสุด” ของ System Status ซึ่งเดิม Intl localeภาษาไทยใช้ปี พ.ศ. ให้ใช้ Gregorian/Latin digits และ Asia/Bangkokตาม [PRD §10.3](prd-thai.md#103-ภาษาและรูปแบบข้อมูล) เพิ่ม2component regressions ข้ามวัน/ปีและbrowser assertionจากISO datetimeเดิม ไม่มีการเปลี่ยนhealth readsหรือworkflow

### การปรับและหลักฐาน

- เพิ่มpresentation helperกลางสำหรับหน้าที่โหลดแล้ว: Light/Dark,หนึ่งmain/h1, field labels, keyboard/focus, controls44pxบนmobile, navigationเพียงชุดเดียวและactive route, main paddingเหนือdockและhorizontal overflow ไม่submitและassertว่าไม่มีAPI mutationภายในhelper
- System Statusไม่มีtheme control จึงตรวจผ่านcookie/SSRจริง ข้ามinputที่Base UI Selectซ่อนด้วยaria-hidden ไม่บังคับlabelให้native backing inputที่ไม่อยู่ในaccessibility tree เพิ่ม6browser testsถาวร: presentationห้าviewportและcontrast
- Dashboard stress fixture rendercomponentจริงด้วยVite/React SSRและCSS/fontsจากPreview แสดง12บัญชี/ชื่อไทยและLatin60ตัวอักษร/ยอดสูงสุดและยอดติดลบ รวมยอดexact฿9,999,999,999,999.90 ข้อมูลควบคุมนี้ไม่ใช่หลักฐานmutationหรือAPI ownership
- ปิดบังaside profileและreadonly username/emailในscreenshotsของhelpers การวัดgeometry/keyboard/API assertionsยังใช้DOMจริง ไม่แนบprivate sessions/credentials/tracesหรือAPI IDs เพิ่มdiagnostic429เฉพาะendpointและRetry-Afterโดยไม่พิมพ์payload/headersอื่น

### ผลตรวจจริง

| การตรวจ | ผล |
|---|---|
| Previewก่อนตรวจ | HTTPS smokeผ่าน TLS/Web/assets/API/readiness/routing/error envelope Configurationเดิม: Sign Up5ครั้ง/1h, Login IP20ครั้ง/15mและaccount5ครั้ง/15m |
| Rate-limit readiness | อ่านเฉพาะaggregate count/expiryจากPreviewก่อนรัน ไม่แก้ตาราง;5signup attemptsเดิมหมดอายุตามปกติ23:56–00:03น. ยืนยันไม่มีactive attemptsก่อนFull enabled run ไม่เปลี่ยนHMAC/policy/counters |
| Full enabled E2E | `SIGNUP_E2E_MODE=enabled corepack pnpm test:e2e --workers=1 --output=test-results/ui09-enabled-output` ได้18ผ่าน/1ไม่ผ่าน/1ข้าม (4.1นาที) Auth scenarioหมดเวลา180000msระหว่างExpenseและfinally unrouteหลังcontextปิด ไม่เพิ่มtimeout/ลดassertions จึงยังไม่ถือว่าFull suiteผ่าน |
| Authที่ผ่านก่อนtimeout | Sign Up/Onboarding recovery/account gates, accountless Login, generic failures/duplicate validation, expectedLogin429 Retry-After889/Sign Up429 Retry-After3490, session rotation/logout/email+username Login, password change204/stale sessions401/รหัสผ่านเดิม401+ใหม่200 และIncome navigation/replay/reloadผ่าน ส่วนExpenseท้ายscenario/รายการ/isolationไม่ได้ครบในFull runนี้ |
| Scopedส่วนที่เหลือ | ใช้sessionowner/foreignที่สร้างจากFull runเดิม เก็บเฉพาะprivate artifacts ไม่มีSign Up/Loginเพิ่ม Expense helperเดิมผ่าน21.5s และrecent history/reload/account ownership+Expense isolationเดิมผ่าน10.6s รวม2/2 (33.4s) ทั้งสองทิศทางไม่ปะปนและคำขอforeign referencesไม่เปลี่ยนsnapshot ไม่ถือscopedผลนี้แทนFull suite |
| UI presentationก่อนแก้ปี | private scoped runnerผ่าน61/61 (2.5นาที):10หน้าคูณ5viewport, contrast/System/reduced motion,Dialog2แบบ, reflow equivalent5หน้า,draftยาว2แบบและcontrolled stress รวม170PNG |
| Viewports / themes | 320×568,390×844,768×1024,1024×768,1440×900 Light/Dark ครบLogin/Sign Up/Onboarding/Dashboard/บัญชี/Income/Expense/รายการ/Settings/System Status ใช้sessionเดิม;การprepareของOnboardingเป็นinitial flowเดิม ส่วนpresentation helperไม่สร้างAPI mutationเพิ่ม |
| Dialog / Calendar | บัญชีและpasswordทั้งสองธีม/ห้าviewport:bounds,header/footerคงที่,body scroll,keyboard/focus return/backdrop;Calendarซ้อนaccountDialog,Escapeปิดชั้นในก่อนชั้นนอกและคืนfocus ที่320pxครบ7คอลัมน์44px/popup312px ไม่มีoverflow |
| Contrast | 15คู่ต่อธีมจากcomputed tokensด้วยCanvas sRGB/luminanceตาม [W3C](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) ข้อความรองLightบนbackground4.5804:1;input boundaryLightบนcard3.4627:1;ข้อความprimaryDarkบนpressed4.8728:1;inputDarkบนcard4.8085:1 ทุกคู่ผ่านthresholdที่กำหนด ไม่ใช่การรับรองcontrastทุกองค์ประกอบ/กราฟของMVP |
| Long content / exact money | Actual Dashboard12บัญชี,RecentTransactionsชื่อ80/หมวด50/หมายเหตุ500และยอดสูงสุดผ่านLight/Darkห้าviewport;Income/Expense draftยอด999,999,999,999.99/หมายเหตุ500ตัวอักษรยังครบโดยไม่submit |
| Empty/loading/error/pending/conflict | ใช้component/Server Page regressionsจริงสำหรับsafe reads,validation/pending locks,account guards/conflict/draft,password unknown outcome/session reset ไม่อ้างbrowser interceptionของserver readsเป็นหลักฐาน หน้าempty historyมีหลักฐานPreviewเดิมUI-06และcomponent regression |
| Focusedก่อนแก้ปี | date controls/accounts/password form/public routesผ่าน63/63ใน4files,91.52s;ผลตรวจหลังแก้ปีและchecksสุดท้ายบันทึกต่อด้านล่าง |
| Zoom / native accessibility | reflow equivalent720×450CSS px/deviceScaleFactor2ผ่าน5หน้า/สองธีม ไม่ใช่browser-menu zoom200%จริง ซึ่งยังไม่ได้รัน เช่นเดียวกับNVDA/VoiceOver/Safari/iPad/virtual keyboardและsafe areaบนอุปกรณ์จริง |

รอบแรกhelperใหม่ได้37ผ่าน/16ไม่ผ่าน:รวมnative backing inputsของSelect,หาtheme controlที่ไม่มีบนSystem Statusและตรวจคู่สีmuted/primaryที่UIไม่ได้ใช้จริง แก้helperให้ตรงกับaccessibility tree/SSR/พื้นheroจริง รอบถัดมา54ผ่าน/6ไม่ผ่านจากการนับTab cycleที่หน้าSystem Statusมีปุ่มเดียวและมีbody/chrome stop เพิ่มการเดินครบcycleโดยคงfocus assertions รอบสุดท้าย61/61ผ่าน ไม่มีการแก้สี/layoutหรือเพิ่มtimeoutเพื่อผ่านcasesเหล่านี้

### การส่งมอบและข้อค้าง

ส่งเป็นworking-tree changes ยังไม่stage/commit/push/PR/merge/deploy รักษาTDG.md/hashเดิม และใช้ignored evidenceที่ไม่มีprivate auth artifacts Full Authยังไม่ผ่านเพราะscenario180s timeout แม้scopedส่วนที่เหลือผ่าน ไม่ปิดparentหรือแทนowner acceptance;browser zoomจริง/native checksยังไม่ได้รัน

LinearตอบUNAUTHORIZEDตั้งแต่เริ่มอ่านPAR-181 จึงยังเปลี่ยนchecklist/statusหรือแนบหลักฐานไม่ได้ เก็บlocal receiptกับรายการchecksที่มีหลักฐานเพื่ออัปเดตหลังreconnect และต้องอ่านกลับPAR-179/181/172ก่อนรักษาmetadata/dependenciesและติ๊กเฉพาะข้อที่ครบ

### ตรวจ build สุดท้ายหลังแก้ปี

- Full Frontendผ่าน322/322ใน57files (268.66s) รวม2date regressionsใหม่; focused System Statusผ่าน3/3ใน1file (2.95s) และfocused controls/accounts/password/Auth routes63/63ข้างต้น
- `corepack pnpm lint`, `corepack pnpm exec tsc --noEmit --incremental false`, `corepack pnpm build` ผ่าน Playwright discovery20tests/2filesเป็นการค้นพบcases ไม่ใช่ผลFull E2E
- `bash infra/app.sh preview` rebuildผ่านหลังproduction fix แล้วsmoke HTTPSผ่าน เปรียบเทียบAUTH environmentทุกkeyรวมHMAC/policiesก่อนและหลังตรงกัน ไม่แก้ไฟล์env/resetข้อมูล/counters รันbrowserเมื่อlifecycleเสร็จแล้ว
- System Statusบนbuildใหม่ผ่าน11/11 (18.4s) รวมGregorian yearจากISO datetime, read failures/safe error, retry, theme SSR/CSPและpresentationห้าviewport/สองธีม; scoped System/reduced motion/reflow statusผ่าน2/2 (3.5s) ใช้ภาพชุดใหม่แทนภาพSystem Statusที่ยังเป็นพ.ศ.ในbaseline61cases ส่วนหน้าที่ไม่เปลี่ยนใช้หลักฐานbaselineตรงกับsourceเดิม
- อ่านภาพSettings Light320px,Account Dialog Dark320pxและIncome draftDark320px:labels/focus/scroll/footerสอดคล้องกับDOM checks รูปIncomeแบบfull-pageยาวมากเพราะบัญชีทดสอบหลายรายการ จึงใช้ภาพcontrols/Calendarประกอบ ไม่ถือว่าภาพที่ถูกย่อแทนการตรวจข้อความทุกบรรทัด
- อ่านPAR-179/181/172ซ้ำแล้วLinearยังUNAUTHORIZED จึงไม่เปลี่ยนstatus/checklistหรือกล่าวอ้างว่าอ่านกลับหลังอัปเดตสำเร็จ ไม่มีstaged changes/commitใหม่ เก็บshareable evidenceและpending Linear receiptในignored `apps/frontend/test-results/ui09-evidence/` แยกจากprivate sessions/tracesและraw Full E2E logs

### สิ่งที่เจ้าของต้องทดลองใช้

- อ่านลำดับข้อมูล/ขนาดSmallและลองเส้นทางLogin→Onboarding→บัญชี→Income/Expense→รายการ→Settingsทั้งสองธีม
- ลองDialogเต็มจอ/กลางจอ,การเลื่อนฟอร์มและCalendarซ้อน รวมปิด/เปิดdraftเดิมและdiscard confirmation;passwordปิดแล้วล้างค่าและแจ้งผลไม่แน่ชัดตามเดิม
- ตรวจzoom200%จริงและอุปกรณ์ที่ใช้งาน รวมtouch/keyboard/safe area แล้วบันทึกผลก่อนติ๊กเกณฑ์ที่ยังค้าง ไม่มีการติ๊กowner acceptanceแทนเจ้าของ

Full enabled suiteยังต้องปิดfailure180sของAuth scenarioก่อนอ้างว่าชุดรวมผ่าน แม้Auth assertionsก่อนExpenseและscopedส่วนที่เหลือผ่านแล้ว ไม่ปรับtimeoutหรือใช้scopedผลแทนFull suite

### แก้ review finding: contrast test ใช้ origin จริง — 4 ตุลาคม 2026

แก้เฉพาะ contrast test ใน [System Status E2E](../../apps/frontend/test/e2e/system-status.spec.ts): เดิม cookie `finance_theme` ผูกกับ Preview แบบตายตัว ทำให้เมื่อใช้ `E2E_BASE_URL` เป็น Dev อาจวัดธีมเดิมสองรอบ ปัจจุบันเปิด `/system-status` ก่อน อ่าน origin จาก `page.url()` แล้วตั้ง cookie ของแต่ละธีมบน origin นั้น reload และยืนยัน `html[data-theme]` ว่าเป็น Light/Dark ตามรอบก่อนวัด contrast รักษาคู่สี/threshold/assertions เดิม ไม่เพิ่ม timeout และไม่เปลี่ยน production UI/API

| การตรวจ | ผล |
|---|---|
| `corepack pnpm lint` | ผ่าน |
| `corepack pnpm exec tsc --noEmit --incremental false` | ผ่าน |
| `corepack pnpm exec playwright test --list` | ค้นพบ 20 tests ใน 2 files ไม่ใช่ผล Full E2E |
| HTTPS Preview | `E2E_BASE_URL=https://preview.finance-tracker.localhost corepack pnpm test:e2e system-status.spec.ts --grep 'ตรวจ contrast' --workers=1 --output=test-results/contrast-origin-preview` ผ่าน 1/1 (2.0s) ตรวจทั้ง Light/Dark และทุกคู่สีเดิม |
| HTTPS Dev | คำสั่งเดียวกันโดยใช้ `E2E_BASE_URL=https://dev.finance-tracker.localhost` และ output `test-results/contrast-origin-dev` ผ่าน 1/1 (4.2s) ตรวจทั้ง Light/Dark และทุกคู่สีเดิม |

คำสั่งในตารางใช้รูปแบบ environment assignment ของ shell; รอบนี้ตั้ง `$env:E2E_BASE_URL` ใน PowerShell เฉพาะ process ก่อนเรียกแต่ละคำสั่ง ไม่แก้ configuration/services/data/rate-limit counters ไม่รัน Auth suite เพิ่ม และผล scoped contrast นี้ไม่แทนข้อค้าง Full Auth/zoom/native accessibility/owner acceptance ข้างต้น

ส่งเป็น working-tree changes บน `codex/ui-foundation-dashboard` จาก `454af58` รักษา changes เดิมและ `TDG.md` untracked/hashเดิม ยังไม่ stage/commit/push/เปิด PR รอบนี้ไม่เปลี่ยน Linear

### ส่งมอบการแก้ปี System Status — 4 ตุลาคม 2026

ปรับวันที่ “ตรวจล่าสุด” ให้ใช้ Gregorian calendar และ Latin digits ตาม PRD §10.3 โดยคงภาษาไทยและ Asia/Bangkok รวม component regressions ข้ามวัน/ปีและ E2E assertion ที่เทียบปีจาก ISO datetime เดิม ไม่มีการเปลี่ยน health reads, API หรือ workflow ส่งเป็น commit เฉพาะ defect นี้แยกจาก UI-09 presentation helpers และผลตรวจรวม

ผลตรวจ source ล่าสุดก่อนแบ่ง commits: focused System Status 3/3 และ Full Frontend 322/322, lint/TypeScript/production build ผ่าน; HTTPS Preview หลัง rebuild ผ่าน System Status 11/11 รวม Gregorian assertion ผลตรวจ snapshot ของแต่ละ commit และ hashes บันทึกใน ignored local receipt โดย Full Auth 180s timeout, browser zoom/native accessibility และ owner acceptance ยังคงค้าง ไม่อ้างว่า merge เท่ากับผลตรวจเหล่านี้ผ่าน

### ส่งมอบ commits และ PR ตามคำสั่งเจ้าของ — 4 ตุลาคม 2026

เจ้าของมอบหมายให้ commit, เปิด PR, rebase และ merge รอบนี้ ข้อความ working-tree/ยังไม่ commit ในผลตรวจข้างต้นเป็นประวัติก่อนการส่งมอบ ปัจจุบันแยก defect วันที่เป็น `dee3a52` (`fix(web): use Gregorian years in system status`) และชุด UI-09 presentation/contrast/privacy/diagnostics เป็นอีก logical commit พร้อม README/index/ผลตรวจ โดยไม่รวม TDG.md, screenshots, archives, private sessions หรือ temporary runners

ตรวจ snapshot ของ index แยกจาก working tree: ชุดวันที่ผ่าน Full Frontend 322/322 (57 files, 143.27s), lint, production build, TypeScript และ Playwright discovery รวม relative links/code fences; ปรับเพียง newline ท้าย validation ก่อน commit ไม่เปลี่ยน code ที่ตรวจแล้ว Snapshot ใหม่ต้อง build เพื่อสร้าง Next global route types ก่อน TypeScript และต้องติดตั้ง dependencies ภายใน snapshot ด้วย frozen lockfile เพราะ Turbopack ไม่รับ junction ที่ชี้ออกจาก root ข้อผิดพลาดของ harness สองกรณีนี้ไม่ใช่ production defect และไม่ได้แก้ next.config.ts เพื่อข้าม checks

ผลตรวจ snapshot ของชุด UI-09, hashes, PR/CI/rebase/merge receipts บันทึกใน ignored `apps/frontend/test-results/commit-ui09/` และ Linear ตามสถานะที่ตรวจยืนยันได้ ข้อค้าง Full Auth 180s, browser zoom/native accessibility และ owner acceptance ยังแยกจากการอนุญาต merge; หาก CI ใหม่ผ่านให้เพิ่มหลักฐานตาม SHA/URL ที่ตรวจจริง ไม่เปลี่ยนประวัติผล Preview เดิม

### จำกัด component test concurrency หลัง CI — 4 ตุลาคม 2026

[PR #26 CI รอบแรก](https://github.com/parinyadagon/finance-tracker/actions/runs/37144329594) บน `e2537ec` ใช้ Vitest default 4 workers: Ubuntu ได้321/322และExpense navigationหมดเวลา5000ms; Windowsได้319/322และExpense navigation/Expense HTTP/Sign Up validationหมดเวลา5000ms ขณะที่ snapshotสองชุดบนเครื่อง localที่ใช้2workersผ่าน322/322ทั้งสองรอบ ปรับ Vitest defaultเป็น2workersเพื่อจำกัดงาน jsdom/portalled controls ที่ใช้CPUพร้อมกันบนrunnerขนาดเล็ก รักษาcases/assertionsและtimeoutเดิม ไม่ลดchecksหรืออ้างผลที่ยังไม่รัน ผลตรวจและCIหลังแก้บันทึกในlocal receipt/PR/LinearตามSHAจริง

หลังปรับ default2workers รัน `corepack pnpm test` โดยไม่มี CLI override ผ่าน322/322ใน57files (140.24s) พร้อมlint/TypeScript/diff checkผ่าน Production sourceไม่เปลี่ยนจึงใช้buildที่ผ่านบนsnapshotก่อนหน้า ซึ่งไม่อ่านVitest concurrency config

CI integrationของรอบแรกบน `e2537ec` ผ่านจริง: Full enabled E2E19ผ่าน/1ข้าม (2.7นาที) และSystem Status/disabled mode/DB recovery rounds11ผ่าน/9ข้ามตามmode ครบPostgreSQL integration, HTTPS, isolation, persistenceและgraceful shutdown ดู [integration job](https://github.com/parinyadagon/finance-tracker/actions/runs/37144329594/job/111265061930) จึงมีหลักฐานFull Authครบในisolated CI โดยไม่เปลี่ยน180s timeoutหรือresetlocal Preview counters ผลนี้แยกจากlocal Preview18ผ่าน/1ไม่ผ่าน/1ข้ามเดิม ทั้งrunยังไม่ผ่านเพราะcomponent jobsสองOSข้างต้น ต้องตรวจCIที่headใหม่ก่อนmerge ส่วนbrowser zoom/native devicesและowner acceptanceยังไม่ถูกยืนยันจากCI
