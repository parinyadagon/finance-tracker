# UI Style Guide — Finance Tracker

## สถานะและแหล่งอ้างอิง

แนวทาง **Modern Minimal** ที่เจ้าของยืนยันและให้บันทึกเมื่อ 1 ตุลาคม 2026: ดูสะอาดแต่ข้อมูลสำคัญครบ โทนเป็นมิตร ใช้น้ำเงินอ่อนเดิม ปุ่ม rounded แบบ pill และเงาบางให้การ์ดดูลอย

ค่าด้านภาพด้านล่างถอดจาก `finance-dashboard-preview.html` เวอร์ชันล่าสุดที่ยืนยัน โดยค่าเริ่มต้น radius คือ 14px และ elevation คือ 0.2 ข้อมูลการเงินใน mockup เป็นข้อมูลสมมติ การมี preview หรือเอกสารนี้ไม่ได้แปลว่า Dashboard, charts หรือฟีเจอร์อื่น implement ครบแล้ว ดูสถานะจริงจาก [Frontend README](../../apps/frontend/README.md)

- [PRD](prd-thai.md) เป็น source of truth ของ requirements, business rules และ acceptance criteria
- [Frontend Architecture](../architecture/frontend-architecture.md) กำหนด runtime, navigation, feature boundaries และ data/state ownership
- [Dashboard/Reports Workflow](workflows/14-dashboard-reports/README.md) อธิบาย filter state, การคำนวณ และ drill-down
- [DESIGN.md](../../DESIGN.md) เป็นคู่มือสำหรับนักพัฒนาและ coding agents ที่รวมค่าดีไซน์หลักและตัวอย่าง components ให้อ่านใช้งานได้ในไฟล์เดียว เมื่อเปลี่ยนค่าร่วมให้ปรับเอกสารทั้งสองให้สอดคล้อง

เอกสารนี้กำหนด presentation ตาม PRD ไม่เปลี่ยนสูตรยอดเงิน การรวมบัญชี archived การกรองข้อมูล หรือ API contract

## หลักการและลำดับข้อมูล

- พื้นหลังโทนกลาง การ์ดเรียบ ใช้ accent เฉพาะ action, active navigation และจุดเน้นที่ช่วยอ่านข้อมูล
- ยอดเงินรวมเป็นจุดเด่นที่สุด ตามด้วยรายรับ รายจ่าย และเงินเหลือสุทธิของเดือนที่เลือก
- แสดงบัญชี รายจ่ายตามหมวด และรายการล่าสุดอย่างครบถ้วนตาม PRD; จัด active/archived และป้ายวันที่ของยอดย้อนหลังตาม `DASH-04–05`
- Dashboard มีกราฟรายจ่ายตามหมวดหนึ่งชุด ส่วนรายการล่าสุดใช้ list/table และการวิเคราะห์แนวโน้มอยู่ใน Reports
- แยก section ด้วยพื้นที่ว่าง ใช้เส้นแบ่งบางภายใน list/table และไม่ใส่กรอบย่อยหรือเงาให้ทุกแถว
- ใช้ภาษาไทย รูปแบบวันที่ เวลา และจำนวนเงินตาม PRD; ไม่ใช้ gamification หรือภาพตกแต่งจำนวนมาก

## Color tokens และ Theme

ใช้ semantic tokens แทนการใส่ hex ซ้ำในแต่ละ component ชื่อ `--ft-*` ในตารางเป็นชื่ออ้างอิงจาก preview; ตอนนำไปใช้ให้ map เข้ากับ CSS variables/shadcn tokens ของ Frontend เดิมตามหน้าที่ ไม่สร้างระบบ theme แยก

| Token | Light | Dark | หน้าที่ |
|---|---|---|---|
| `--ft-bg` | `#f0f4fa` | `#14171c` | พื้นหลังหลัก |
| `--ft-surface` | `#ffffff` | `#20252d` | Card, sidebar และพื้นผิวหลัก |
| `--ft-text` | `#202b3c` | `#edf2fa` | ข้อความหลัก |
| `--ft-sub` | `#607085` | `#a6b2c4` | ข้อความรองและ metadata |
| `--ft-line` | `#e9edf3` | `#303640` | เส้นแบ่งข้อมูลและ grid ของกราฟ |
| `--ft-blue` | `#dceeff` | `#263f58` | Primary button และ active navigation |
| `--ft-blue-text` | `#244f7b` | `#c6e4ff` | ข้อความ/ไอคอนบน accent และ text action |
| `--ft-bar` | `#98c8f2` | `#8dbce8` | แท่งกราฟที่เน้น |
| `--ft-bar-soft` | `#c4ddf5` | `#52799c` | แท่งกราฟทั่วไป |
| `--ft-soft` | `#eff4fa` | `#242c37` | พื้นหลังไอคอนและพื้นที่รอง |
| `--ft-green` | `#267754` | `#8bd0af` | ค่าบวก/สถานะสำเร็จ พร้อมข้อความหรือเครื่องหมาย |
| `--ft-edge` | `#ffffff` | `#353d49` | ขอบช่วยแยก floating surfaces |
| `--ft-shadow-color` | `#37577d29` | `#00000066` | เงาชั้นกว้าง |
| `--ft-contact-shadow` | `#37577d0b` | `#00000033` | เงาชั้นใกล้พื้นผิว |
| Hero gradient end | `#edf6ff` | `#223142` | ปลาย gradient บางของการ์ดยอดรวม |
| Button shadow | `#528cc322` | `#00000044` | เงาปุ่ม primary |

Theme มี `light`, `dark`, `system` ตามกลไกเดิมใน Frontend Architecture โดย Dark ใช้พื้น charcoal และ accent น้ำเงิน สีเขียวใช้เฉพาะ semantic positive/success ตามตาราง

Success/Warning/Error ใช้ semantic roles ของ UI system เดิมร่วมกับ label และ icon/marker สีแดงหรือสีเตือนไม่แทนชื่อประเภท transaction หรือข้อความข้อผิดพลาด Palette จาก preview ไม่ใช่หลักฐานว่า contrast ผ่านแล้ว โดยเฉพาะสีเส้นบางและแท่งกราฟ ต้องตรวจ contrast กับพื้นหลังจริงก่อนใช้สื่อข้อมูลหรือขอบ control ที่จำเป็นต่อการใช้งาน

ค่า text รอง Light ปรับเป็น `#607085` เพื่อให้ contrast บนพื้น `#f0f4fa` ได้ 4.58:1; implementation ใช้ input border `#7c8ba1` (Light) / `#8391a5` (Dark) และ focus `#244f7b` / `#8dbce8` แยกจากเส้นตกแต่งบาง สี text action ใช้ accent text แยกจากพื้น primary น้ำเงินอ่อน

## Typography

ใช้ `Noto Sans Thai, sans-serif` สำหรับ UI ภาษาไทย และ `Inter, sans-serif` สำหรับตัวเลข/Latin พร้อม `font-variant-numeric: tabular-nums` ในยอดเงิน จำนวนเงินในแถวจัดชิดขวา

| บทบาท | Desktop ≥768px | Mobile | Weight / line-height |
|---|---|---|---|
| ข้อความ UI ฐาน | 14px | 14px | 400 / 1.6 |
| Heading ของหน้า | 22px | 20px | 600 / 1.4 |
| Heading ของ section / Card | 14–16px | 14–16px | 600 / 1.5 |
| ยอดเงินรวม | 32px | 28px | 500 / 1.25 |
| สัญลักษณ์สกุลเงินข้างยอดรวม | 26px | 23px | 400 / ตามยอดรวม |
| ยอดรายรับ/รายจ่าย/เงินเหลือสุทธิ | 21px | 16px | 500 / 1.4 |
| ยอดรายบัญชี | 14px | 14px | 500 / 1.5 |
| Label และชื่อรายการ | 14px | 14px | 400–500 / 1.6 |
| Metadata, chart label และข้อความรอง | 11–12px | 11–12px | 400 / 1.6 |
| ข้อความ primary button | 14px | 14px | 600 / 1.6 |
| Input/select สำหรับการกรอกข้อมูล | 14px | 16px | 400 / 20px หรือ 24px |

ขนาด Small นี้ใช้กับ implementation ที่มีแล้ว; จอสัมผัสคงฟอนต์ fields 16px แม้ viewport กว้าง ใช้ไอคอน controls 16px/navigation 18px, helper/error 12px ส่วนสัญลักษณ์/aggregates/กราฟที่ยังไม่ implement ในตารางเป็นแนวทาง preview เดิม ไม่ใช่สถานะส่งมอบ

ค่าตารางเก็บลำดับภาพจาก preview ไม่บังคับให้ชื่อยาวหรือข้อความสำคัญถูกย่อจนอ่านไม่ได้ อนุญาต wrap และขยาย layout เมื่อผู้ใช้ zoom/เพิ่มขนาดข้อความ ไม่ซ่อนยอดเงินจริงเพื่อรักษารูปแบบตัวอย่าง

## Spacing, Radius และ Elevation

### Spacing และความหนาแน่น

| ตำแหน่ง | Desktop ≥768px | Mobile |
|---|---|---|
| Main content padding | 20px | 16px; ด้านล่างเผื่อ dock/safe area |
| ระยะระหว่าง section | 16px | 16px |
| Detail grid gap | 12px | 12px |
| Card padding | 12px | 12px |
| Hero padding | 16px | 16px |
| แถวบัญชี Dashboard | 8px แนวตั้ง | 8px แนวตั้ง |
| ระยะไอคอนกับข้อความ | 6–8px | 6–8px |

ใช้ spacing ตามบทบาทนี้ให้สม่ำเสมอ: section โปร่ง แถวข้อมูลกระชับปานกลาง หากพื้นที่ไม่พอให้เปลี่ยน layout แทนการลดทุกระยะจนแน่น

### Radius

| บทบาท | ค่า |
|---|---|
| Card | เริ่มต้น 14px; ช่วงที่เลือกไว้ 12–16px |
| Floating sidebar / mobile dock | 16px |
| ปุ่มที่มีพื้นผิว/กรอบ | 9999px เพื่อเป็น pill |
| ปุ่มไอคอน | 9999px และกว้างเท่ากับสูงเพื่อเป็นวงกลม |
| Field, icon tile และ active navigation item | 10px |
| แท่งกราฟแนวตั้ง | 6px ที่มุมด้านบน |
| แท่งกราฟแนวนอน | 4px |

Text action ใช้ข้อความสี accent พร้อมพื้นที่กดที่เหมาะสม โดยไม่จำเป็นต้องเพิ่มพื้นหลัง pill ให้ลิงก์ทุกตัว

### สูตรเงาจาก preview

ค่าต่อไปนี้เป็นตัวอย่าง tokens สำหรับการนำไป map กับ UI system ไม่ใช่ CSS ที่ติดตั้งใน Frontend แล้ว:

```css
--ft-radius: 14px;
--ft-elevation: 0.2;

--ft-shadow:
  0 calc(12px * var(--ft-elevation))
    calc(28px * var(--ft-elevation))
    calc(-8px * var(--ft-elevation)) var(--ft-shadow-color),
  0 calc(2px * var(--ft-elevation))
    calc(5px * var(--ft-elevation)) var(--ft-contact-shadow);

--ft-hero-shadow:
  0 calc(16px * var(--ft-elevation))
    calc(36px * var(--ft-elevation))
    calc(-10px * var(--ft-elevation)) var(--ft-shadow-color),
  0 calc(2px * var(--ft-elevation))
    calc(5px * var(--ft-elevation)) var(--ft-contact-shadow);

--ft-button-shadow:
  0 calc(4px * var(--ft-elevation))
    calc(10px * var(--ft-elevation)) var(--ft-button-shadow-color);
```

`--ft-button-shadow-color` ใช้คู่สี Button shadow ในตาราง ค่าเงาการ์ดเมื่อ elevation เป็น 0.2 เท่ากับ `0 2.4px 5.6px -1.6px` และ `0 0.4px 1px` สำหรับแต่ละชั้น ใช้กับ card, sidebar และ mobile dock; hero ใช้เงาของตัวเอง และ primary button ใช้เงาปุ่ม

Hero ใช้ `linear-gradient(115deg, var(--ft-surface) 66%, <Hero gradient end>)` แบบบาง เงาและ gradient เป็นรายละเอียดตกแต่ง ไม่ใช้แทน focus หรือป้ายสถานะ

## Components และ Responsive Layout

| พื้นที่ | Mobile: กว้างน้อยกว่า 768px | iPad/Desktop: กว้างตั้งแต่ 768px |
|---|---|---|
| Navigation | Bottom navigation แบบ floating dock | Floating sidebar |
| เนื้อหาหลัก | หนึ่งคอลัมน์ | Hero เต็มความกว้าง ตามด้วย grid ของกราฟ/บัญชี และรายการล่าสุด |
| Category chart | แท่งแนวนอน พร้อมชื่อ จำนวน และเปอร์เซ็นต์ | แท่งแนวตั้ง พร้อมชื่อ จำนวน และเปอร์เซ็นต์ |
| บัญชี | List อ่านยอดได้ต่อเนื่อง | Card/list ใน section บัญชี |
| รายการล่าสุด | List/card พร้อมชื่อ ประเภท/บัญชี วันที่และยอดตาม PRD | List/table พร้อมคอลัมน์ที่อ่านเทียบได้ |

Breakpoint วัดจากความกว้าง layout container ของหน้า (พื้นที่แอปทั้งหมด รวม sidebar เมื่อแสดง) ไม่ใช้ความกว้าง card ของกราฟหรือชื่ออุปกรณ์อย่างเดียว iPad ใน split view จึงใช้ presentation ของพื้นที่แคบได้ Grid กราฟ/บัญชีใน preview ใช้สัดส่วน `1.45fr` กับ `minmax(220px, 1fr)`; ให้ stack เมื่อเนื้อหาไม่พอ และไม่ทำให้หน้า scroll แนวนอน

Small layout: sidebar กว้าง 208px, Dashboard สูงสุด 896px, forms/รายการ/Settings/บัญชีสูงสุด 672px และ Auth 384px; gap ระหว่าง fields 12px คง safe-area spacing ของ dock เดิม ไม่เพิ่มสวิตช์ density และไม่ใช้ transform ย่อทั้งหน้า

### Buttons และ Fields

- Primary button ใช้พื้น `--ft-blue` ข้อความ/ไอคอน `--ft-blue-text` และเงาปุ่ม; secondary ใช้ surface กับขอบ และ text action ใช้สี accent text
- Interaction ที่ปรับตาม feedback: primary hover ใช้ `#c5e1ff` / `#325471` (Light/Dark), เปลี่ยนพื้นทันทีโดยไม่ขยับ/เปลี่ยนเงาและไม่มี animation; pressed ใช้ `#afd2f6` / `#3b6285`, ยุบ 1px/scale 0.98 และลดเงา เปลี่ยนสถานะทันทีโดยไม่เปลี่ยนขนาด layout; reduced motion ปิด translate/scale
- เมนูหลักเน้นเฉพาะ route ปัจจุบันด้วยพื้น accent/น้ำหนักตัวอักษร ไม่ทำ “เพิ่มรายการ” เป็นไฮไลต์ถาวร ปุ่มเพิ่มรายการในเนื้อหายังคงเป็น primary action
- ตัวเลือก Income/Expense เป็น Tabs พร้อม icon และเส้นใต้แท็บที่เลือก ใช้ `aria-selected`/tabpanel กับลูกศรเลื่อน focus และ Enter/Space เปลี่ยน route เดิม Container เป็นผู้จัดการ navigation และรักษา state ownership แถวข้อมูลที่อ่านอย่างเดียวไม่แสดง feedback เสมือนกดได้
- Small เป็นค่าเริ่มต้น: Button/Input/Select/Tabs/Toggle สูง 36px บน Desktop ตั้งแต่ 768px และ 44px บน Mobile หรือ `pointer: coarse`; ปุ่ม lg สูง 40px/48px และ Textarea ขั้นต่ำ 56px/64px รักษารูปทรง pill/วงกลม
- Icon-only button ต้องมี accessible name; action สำคัญต้องเข้าถึงได้ด้วย keyboard และไม่พึ่ง tooltip
- ฟอร์ม Income/Expense แสดง “โหลดตัวเลือกอีกครั้ง” ภายใน alert เฉพาะเมื่อไม่มีบัญชี/หมวดที่ใช้งาน หรือบันทึกถูกปฏิเสธและไม่มี pending intent; กรณีอ่านข้อมูลล้มเหลวใช้ read-retry alert เดิม ไม่แสดงปุ่ม reload ต่อท้ายฟอร์มในสถานะปกติ
- Fields มี label ชัดเจน ไม่ใช้ placeholder แทน label; เชื่อม helper/error กับ field และใช้ input จำนวนเงินตาม PRD
- Form เพิ่ม/แก้ Transaction ใช้ dedicated routes ตาม Frontend Architecture: Mobile เต็มจอ, iPad/Desktop เป็น centered panel Modal ที่ทดลองใน mockup ไม่ได้กำหนด routing หรือ submit behavior ของแอปจริง

### Select และ Date/Time controls

- ข้อความ/จำนวนเงิน/รหัสผ่านใช้ shadcn Input และหมายเหตุใช้ Textarea เดิม บัญชี/หมวด Income/Expense ใช้ Select (Base UI) ที่มี labels จริง, placeholder และรายการเลื่อนภายใน popup; รักษาลำดับ references จาก Container
- วันที่ประกอบจาก shadcn Button + Popover + Calendar (`@shadcn`) เลือกผ่านปฏิทินเท่านั้น ไม่มีช่องพิมพ์วันที่ แสดงชื่อเดือน/วันภาษาไทย ปี ค.ศ. พร้อมเดือนก่อน/ถัดไปและปุ่มล้างแยก การกดวันเดิมไม่ล้างค่า
- เวลาใช้ shadcn Input `type="time" step="1"` ตาม [ตัวอย่าง Time Picker](https://ui.shadcn.com/docs/components/base/date-picker#time-picker) รองรับวินาที โดย UI การเลือก/รูปแบบการแสดงเวลาขึ้นกับ browser และ locale ของอุปกรณ์; ไม่มี custom time popup การเลือก/ล้างวันที่ไม่เปลี่ยนเวลา และการแก้/ล้างเวลาไม่เปลี่ยนวันที่
- DatePicker เมื่อ viewport <360px ให้ Popover เว้นขอบจอ 4px และ Calendar padding ด้านละ 2px: ปุ่มวัน 44px × 7 รวมกว้าง 312px ที่จอ 320px; focus outline ของปุ่มอยู่ด้านในเพื่อไม่ถูกตัด ตั้งแต่ 360px ใช้ padding/ขนาดเดิม โดย Popover อื่นไม่รับการปรับนี้
- ฟอร์มใหม่เริ่มจากวัน/เวลาปัจจุบันตาม Asia/Bangkok; draft เดิมและค่า partial ไม่ถูกเติมหรือทับจากค่าเริ่มต้น มุม Date trigger/Time input ใช้ field radius 10px
- Popup ใช้ semantic surfaces และ Small controls เดิม Escape คืน focus และปิดเมื่อ fields ถูกล็อก ไม่เพิ่ม animation ให้ปุ่ม; ไม่เพิ่มช่วงวันที่หรือ business validation จากดีไซน์
- ฟอร์มเก็บ civil date/wall-time string เดิม ไม่มี timezone conversion หรือการ normalize draft เมื่อ mount; Container/schema และ intent providers ยังคงรับผิดชอบ validation/API/retry ตามเดิม

### Dialog สำหรับบัญชีและรหัสผ่าน

เพิ่ม/แก้บัญชีและเปลี่ยนรหัสผ่านใช้ shadcn Dialog (Base UI); การเพิ่มรายการ Income/Expense ยังใช้ dedicated route ตามเดิม ตั้งแต่ 768px อยู่กลางจอ กว้างสูงสุดบัญชี 512px/รหัสผ่าน 448px และสูงไม่เกิน viewport ลบขอบ 32px ต่ำกว่า 768px เต็มจอด้วย dynamic viewport height Header/footer คงที่ body เลื่อนภายในและรองรับ safe area; overlay อยู่เหนือ bottom navigation

ปิดผ่าน X, Escape หรือปุ่มปิดเมื่อไม่ pending; backdrop ไม่ปิดและคืน focus ไป trigger เดิม บัญชีเก็บ draft/errors/conflict ใน memory ของ Container เมื่อเปิดงานเดิมกลับมา หากเปลี่ยนไปสร้างหรือแก้บัญชีอื่นขณะ draft เปลี่ยนแล้วใช้ Alert Dialog “ทิ้งข้อมูลที่กรอกไว้?” เริ่ม focus ที่ “กรอกต่อ” ระหว่าง mutation ล็อกการปิด/ส่งซ้ำ และ unknown outcome ต้องตรวจรายการก่อน mutation ใหม่ สำเร็จปิดฟอร์มและแจ้งผลบนรายการ

รหัสผ่านปิดแล้วล้างค่า เปิดใหม่ว่าง และล้าง field error เมื่อเริ่มพิมพ์ใหม่ คำเตือนผลไม่แน่ชัดคงอยู่บน Settings/เมื่อเปิดใหม่ Container ยัง mounted; สำเร็จ reset session แล้วกลับ Login Calendar ในบัญชีใช้ Base UI Popover ซ้อน Dialog, Escape ปิด Calendar ก่อนคืน focus ไป date trigger โดย Dialog ยังเปิดอยู่ รูปแบบใช้ Small, semantic Light/Dark tokens, field radius 10px และปุ่มไม่มี hover animation

### Charts

Dashboard มี Expense by category หนึ่งชุด ทั้งสองทิศทางใช้ read model, filter state, จำนวนเงิน และเปอร์เซ็นต์เดียวกัน ไม่โหลดข้อมูลอีกชุดเมื่อเปลี่ยน orientation

แต่ละกราฟมี heading, legend, text summary และตารางค่าที่เข้าถึงได้โดยไม่พึ่ง hover สีแท่งต่างกันอาจช่วยเน้น แต่การเข้าใจค่าต้องไม่พึ่งสีอย่างเดียว เมื่อหมวดมากหรือชื่อยาว ให้รักษาข้อมูลที่เข้าถึงได้ครบ ไม่ตัดหมวดออกโดยสร้างกฎ top-N ใหม่

Reports ใช้ grouped bars สำหรับ Income/Expense และ line สำหรับ net ตาม PRD การเปลี่ยน orientation ของ category chart ไม่เปลี่ยนช่วงเวลา สูตรค่าเฉลี่ย หรือ drill-down ไป Transaction List

## States และ Accessibility

| State | การแสดงผลและ interaction |
|---|---|
| Loading | Skeleton รักษาพื้นที่ของ section และข้อความแจ้งกำลังโหลด; ไม่แสดงยอด 0 แทนข้อมูลที่ยังไม่มา |
| Empty | ข้อความระบุว่าไม่มีข้อมูล พร้อม action ตาม PRD; ไม่ทิ้งกราฟเปล่าที่ตีความไม่ได้ |
| Error | ข้อความภาษาไทยและ retry ตาม state ของ Container พร้อม request ID เมื่อมี; ไม่เผย finance payload |
| Disabled / submitting | แสดงเหตุผลหรือสถานะเมื่อจำเป็น ป้องกัน action ซ้ำตาม orchestration เดิม และมี semantics ที่เหมาะสม |
| Success / warning / negative | Label, icon หรือเครื่องหมายประกอบสี; ไม่ใช้ accent เป็นตัวแทนประเภท transaction |
| Hover / pressed | Hover เปลี่ยนสีทันทีไม่มี animation/translate; pressed ใช้พื้น/เงาและ translate/scale ตาม interaction ด้านบน โดยไม่ทำให้ layout กระโดด; เมนู/ตัวเลือกมี pressed feedback และยังอ่าน label ได้ชัด |
| Focus | Outline 2px, offset 2px ทั้งสองธีม โดยคง border field 1px เดิม ไม่ใช้ ring 3px ทับขอบ; สีต้องผ่าน contrast และไม่ถูก clipping |
| Field error | Border แดง 1px พร้อมข้อความจาก Container; เมื่อ focus ใช้ outline สี error 2px ไม่มีวงแดงหนาค้างเมื่อไม่ได้ focus |

การนำไปใช้ต้องตรวจ WCAG 2.2 AA ตาม PRD ทั้ง Light/Dark รวมข้อความ, control boundaries, chart information และ keyboard/focus ไม่ถือว่าเส้นตกแต่งหรือสีใน preview ผ่านเกณฑ์โดยอัตโนมัติ รองรับ zoom และ reduced motion; bottom navigation ไม่บังเนื้อหาหรือ control

ใช้ semantic component tree และ read model เดียวตาม Frontend Architecture หลีกเลี่ยงการ render เนื้อหาซ้ำสองชุดเพื่อซ่อนตาม viewport และให้ Presentational แสดงสถานะจาก props โดยไม่ย้าย mutation, retry หรือ conflict ownership เข้ามาในส่วนแสดงผล

## Checklist สำหรับการนำดีไซน์ไปใช้

รายการนี้เป็นเกณฑ์ของงาน implementation ในอนาคต ยังไม่ใช่ผลตรวจผ่าน:

- [ ] สี Light/Dark, radius, pill buttons และ elevation ตรงกับ tokens ที่ยืนยัน
- [ ] Dashboard มีข้อมูลและลำดับความสำคัญครบตาม PRD รวมบัญชี archived และป้ายยอดย้อนหลัง
- [ ] Category chart เปลี่ยน orientation ที่ 768px โดยข้อมูล จำนวนและเปอร์เซ็นต์ไม่เปลี่ยน
- [ ] Mobile/iPad/Desktop, split view, ชื่อยาวและยอดใหญ่ไม่ทำให้หน้าล้นแนวนอน
- [ ] Loading, empty, error, disabled, success และ focus states แสดงและใช้งานได้ตามสถานะจริง
- [ ] Keyboard, accessible names, text/table alternatives, contrast และ zoom ผ่านการตรวจทั้งสองธีม
- [ ] Container/Presentational boundaries, state lifetime, submit/retry และ conflict behavior เดิมไม่เปลี่ยนจากการปรับภาพ
