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

[Dashboard](../../apps/frontend/features/onboarding/dashboard.tsx) ยังคงเป็น presentation จาก props แสดงยอดรวมผ่าน Card hero ที่ 36px บน Mobile/44px ตั้งแต่ 768px ใช้ `BigInt` และ formatter เดิมโดยไม่แปลงยอดเป็น floating point บัญชีอยู่ใน accessible list เดียว มีชื่อ ประเภท ยอดชิดขวา และข้อความ/ไอคอนยอดติดลบ ชื่อและยอดหลายหลัก wrap ได้โดยไม่ตัดข้อมูล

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
