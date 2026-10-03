# Finance Tracker Design

คู่มือ UX/UI สำหรับนักพัฒนาและ coding agents อ่านไฟล์นี้เพื่อเลือกสี ฟอนต์ ระยะ มุม เงา layout และรูปแบบ component ได้ทันที แนวทางที่เจ้าของยืนยันคือ **Modern Minimal** ดูสะอาด เป็นมิตร ข้อมูลสำคัญครบ ใช้น้ำเงินอ่อนและเงาบางให้การ์ดดูลอย

ค่าต่อไปนี้ตรงกับ preview ที่ยืนยันและ [UI Style Guide](docs/product/ui-style-guide.md) ซึ่งเก็บรายละเอียดเพิ่มเติม เมื่อเปลี่ยนค่าร่วม ให้ปรับเอกสารทั้งสองให้สอดคล้อง เอกสารนี้เป็นข้อกำหนดการออกแบบ; ตรวจสถานะ implementation จริงจาก [Frontend README](apps/frontend/README.md)

## 1. ทิศทางและลำดับความสำคัญ

- พื้นหลังโทนกลาง การ์ดเรียบโค้งมน ใช้ accent บน action, active navigation และจุดเน้นที่ช่วยอ่านข้อมูล
- Dashboard ให้ยอดเงินรวมเด่นที่สุด ตามด้วยรายรับ รายจ่าย และเงินเหลือสุทธิของเดือนที่เลือก
- ถัดมาเป็นรายจ่ายตามหมวด บัญชี และรายการล่าสุด ให้ข้อมูลครบตาม PRD รวมกลุ่มบัญชี archived และป้ายวันที่ของยอดย้อนหลัง
- Section โปร่ง แถวบัญชี/รายการกระชับปานกลาง ใช้เส้นแบ่งบางภายใน list/table
- Dashboard มีกราฟรายจ่ายตามหมวดหนึ่งชุด ส่วนแนวโน้มอยู่ใน Reports และรายการล่าสุดใช้ list/table
- UI ใช้ภาษาไทย วันที่ไทยใช้ปี ค.ศ. และเวลา Asia/Bangkok; ไม่ใส่ gamification หรือภาพตกแต่งจำนวนมาก

## 2. สีและ Theme

ใช้ semantic tokens ตามหน้าที่ ชื่อ `--ft-*` เป็นชื่ออ้างอิงจาก preview ให้ map เข้ากับ CSS variables/shadcn tokens ของ Frontend เดิม รองรับ `light`, `dark`, `system` ด้วยกลไก theme เดิม

| Token | Light | Dark | ใช้กับ |
|---|---|---|---|
| `--ft-bg` | `#f0f4fa` | `#14171c` | พื้นหลังหน้า |
| `--ft-surface` | `#ffffff` | `#20252d` | Card, sidebar และ dock |
| `--ft-text` | `#202b3c` | `#edf2fa` | ข้อความหลัก |
| `--ft-sub` | `#607085` | `#a6b2c4` | ข้อความรองและ metadata |
| `--ft-line` | `#e9edf3` | `#303640` | เส้นแบ่งและ chart grid |
| `--ft-blue` | `#dceeff` | `#263f58` | Primary button และ active navigation |
| `--ft-blue-text` | `#244f7b` | `#c6e4ff` | ข้อความ/ไอคอนบน accent และ text action |
| `--ft-bar` | `#98c8f2` | `#8dbce8` | แท่งกราฟที่เน้น |
| `--ft-bar-soft` | `#c4ddf5` | `#52799c` | แท่งกราฟทั่วไป |
| `--ft-soft` | `#eff4fa` | `#242c37` | พื้นหลังไอคอนและพื้นที่รอง |
| `--ft-green` | `#267754` | `#8bd0af` | ค่าบวก/สำเร็จพร้อม label หรือเครื่องหมาย |
| `--ft-edge` | `#ffffff` | `#353d49` | ขอบ floating surfaces |
| `--ft-shadow-color` | `#37577d29` | `#00000066` | เงาชั้นกว้าง |
| `--ft-contact-shadow` | `#37577d0b` | `#00000033` | เงาใกล้พื้นผิว |
| `--ft-hero-end` | `#edf6ff` | `#223142` | ปลาย gradient ของยอดรวม |
| `--ft-button-shadow-color` | `#528cc322` | `#00000044` | เงาปุ่ม primary |

Dark ใช้พื้น charcoal และ accent น้ำเงิน สีเขียวเป็น semantic positive/success ส่วน Warning/Error ใช้ semantic roles ของ UI system เดิมร่วมกับข้อความและ icon/marker สถานะต้องอ่านได้โดยไม่พึ่งสี

Palette นี้เก็บค่าดีไซน์ที่ยืนยัน การนำไปใช้ต้องตรวจ contrast ตาม WCAG 2.2 AA ในพื้นผิวจริง โดยเฉพาะขอบ control, focus และข้อมูลบนกราฟ

ค่า text รอง Light ปรับเป็น `#607085` เพื่อให้ contrast บนพื้น `#f0f4fa` ได้ 4.58:1; implementation ใช้ input border `#7c8ba1` (Light) / `#8391a5` (Dark) และ focus `#244f7b` / `#8dbce8` แยกจากเส้นตกแต่งบาง สี text action ใช้ accent text แยกจากพื้น primary น้ำเงินอ่อน

## 3. Typography

ใช้ `Noto Sans Thai, sans-serif` สำหรับภาษาไทยและ `Inter, sans-serif` สำหรับตัวเลข/Latin ยอดเงินใช้ `font-variant-numeric: tabular-nums`; จำนวนเงินในแถวจัดชิดขวา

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
| Metadata และข้อความรอง | 11–12px | 11–12px | 400 / 1.6 |
| Primary button | 14px | 14px | 600 / 1.6 |
| Input/select | 14px | 16px | 400 / 20px หรือ 24px |

ขนาด Small นี้ใช้กับ implementation ที่มีแล้ว; จอสัมผัสคงฟอนต์ fields 16px แม้ viewport กว้าง ใช้ไอคอน controls 16px/navigation 18px, helper/error 12px ส่วนสัญลักษณ์/aggregates/กราฟที่ยังไม่ implement ในตารางเป็นแนวทาง preview เดิม ไม่ใช่สถานะส่งมอบ

ชื่อยาวและข้อความสำคัญต้อง wrap ได้ ยอดใหญ่และการ zoom ต้องไม่ทำให้ข้อมูลหายหรือหน้า scroll แนวนอน

## 4. Spacing, Radius และ Shadow

| ตำแหน่ง | iPad/Desktop | Mobile |
|---|---|---|
| Main padding | 20px | 16px; ด้านล่างเผื่อ dock/safe area |
| ระยะระหว่าง section | 16px | 16px |
| Detail grid gap | 12px | 12px |
| Card padding | 12px | 12px |
| Hero padding | 16px | 16px |
| แถวบัญชี Dashboard | 8px แนวตั้ง | 8px แนวตั้ง |
| ระยะไอคอนกับข้อความ | 6–8px | 6–8px |

| บทบาท | Radius |
|---|---|
| Card | เริ่มต้น 14px; ช่วงที่เลือกไว้ 12–16px |
| Sidebar / mobile dock | 16px |
| ปุ่มที่มีพื้นผิว/กรอบ | 9999px แบบ pill |
| ปุ่มไอคอน | 9999px และกว้างเท่ากับสูง |
| Field, icon tile, active navigation | 10px |
| แท่งกราฟแนวตั้ง | 6px เฉพาะมุมด้านบน |
| แท่งกราฟแนวนอน | 4px |

Small layout: sidebar กว้าง 208px, Dashboard สูงสุด 896px, forms/รายการ/Settings/บัญชีสูงสุด 672px และ Auth 384px; gap ระหว่าง fields 12px คง safe-area spacing ของ dock เดิม ไม่เพิ่มสวิตช์ density และไม่ใช้ transform ย่อทั้งหน้า

ค่าเริ่มต้น elevation คือ `0.2` ใช้เงากับ card, sidebar และ dock ส่วน hero/primary button ใช้สูตรเฉพาะ ตัวอย่าง declarations ด้านล่างใช้ร่วมกับสีในตาราง โดยยังต้อง map เข้ากับ UI system ก่อนนำไปใช้:

```css
:root {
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
}
```

Hero ใช้ `linear-gradient(115deg, var(--ft-surface) 66%, var(--ft-hero-end))` แบบบาง เงาไม่แทน focus หรือสถานะการทำงาน

## 5. Layout และ Responsive

Breakpoint อยู่ที่ **768px ของ layout container ทั้งหน้า** รวม sidebar เมื่อแสดง ไม่วัดจาก card ของกราฟ ชื่ออุปกรณ์ไม่บังคับ layout: iPad ใน split view ที่แคบกว่า 768px ใช้ presentation ของ Mobile ได้

| พื้นที่ | น้อยกว่า 768px | ตั้งแต่ 768px |
|---|---|---|
| Navigation | Floating bottom dock | Floating sidebar |
| เนื้อหาหลัก | หนึ่งคอลัมน์ | Hero เต็มความกว้าง และ grid กราฟ/บัญชี |
| Category chart | แท่งแนวนอน | แท่งแนวตั้ง |
| รายการล่าสุด | List/card | List/table |
| Form เพิ่ม/แก้รายการ | Dedicated route เต็มจอ | Dedicated route เป็น centered panel |

โครงสร้าง Dashboard สำหรับจัด layout:

```text
iPad/Desktop                           Mobile
┌─────────┬──────────────────────┐     ┌────────────────────────┐
│ Sidebar │ Heading + Actions    │     │ Heading + Actions      │
│         ├──────────────────────┤     ├────────────────────────┤
│         │ ยอดเงินรวม           │     │ ยอดเงินรวม             │
│         │ Income / Expense/Net │     │ Income / Expense / Net │
│         ├────────────┬─────────┤     ├────────────────────────┤
│         │ กราฟหมวด   │ บัญชี   │     │ กราฟหมวดแนวนอน         │
│         │ แนวตั้ง    │         │     ├────────────────────────┤
│         ├────────────┴─────────┤     │ บัญชี                  │
│         │ รายการล่าสุด         │     ├────────────────────────┤
└─────────┴──────────────────────┘     │ รายการล่าสุด            │
                                      ├────────────────────────┤
                                      │ Bottom navigation      │
                                      └────────────────────────┘
```

Desktop grid กราฟ/บัญชีอ้างอิง `1.45fr` กับ `minmax(220px, 1fr)` ให้ stack เมื่อพื้นที่ไม่พอ โดยยังคงทิศทางกราฟตาม breakpoint ของทั้งหน้า Bottom navigation ต้องไม่บังเนื้อหาหรือ control

กราฟทั้งสองทิศทางใช้ read model และ filter state เดียวกัน แสดงชื่อหมวด จำนวนและเปอร์เซ็นต์ครบ พร้อม heading, legend, text summary และตารางค่าที่อ่านได้โดยไม่พึ่ง hover Reports ใช้ grouped bars สำหรับ Income/Expense และ line สำหรับ net ตาม PRD

## 6. ตัวอย่าง Components

ตัวอย่างนี้ระบุหน้าตาและการแสดงผล ส่วนข้อมูล สถานะจริง และ event handlers รับจาก Container ผ่าน props

| Component / ตัวอย่าง | รูปแบบที่ใช้ |
|---|---|
| Primary: `+ เพิ่มรายการ` | พื้น blue, ข้อความ blue-text, pill, weight 600, เงาปุ่ม; padding อ้างอิง 8px 14px |
| Secondary: `ยกเลิก` | พื้น surface, ข้อความหลัก, ขอบที่มองเห็นชัด, pill |
| Text action: `ดูทั้งหมด` | ข้อความ blue-text และพื้นที่กดที่เหมาะสม |
| Icon button: เปลี่ยนธีม | วงกลม มี accessible name และ visible focus |
| Hero card: `ยอดเงินรวม` + จำนวนเงิน | Surface พร้อม gradient บาง, radius 14px, hero shadow; label รองและยอดเด่น |
| Section card: `รายจ่ายตามหมวด` | Surface, radius 14px, shadow ปกติ, heading และข้อมูลครบ |
| Account/transaction row | เส้นแบ่งบาง ไอคอนพื้น soft ชื่อและ metadata ทางซ้าย ยอดชิดขวา |
| Field: `จำนวนเงิน (บาท)` | Label แยกจาก input, font 16px บน Mobile/จอสัมผัส และ 14px บน Desktop, radius 10px, helper/error ที่เชื่อมกับ field |

ใช้ Small เป็นค่าเริ่มต้น: controls สูง 36px บน Desktop ตั้งแต่ 768px และ 44px บน Mobile/จอสัมผัส (`pointer: coarse`); ปุ่ม lg สูง 40px/48px ตามลำดับ และ Textarea ขั้นต่ำ 56px/64px ปุ่มที่เป็นไอคอนอย่างเดียวต้องมี accessible name

ตัวอย่างโครงสร้างฟอร์ม ไม่ได้กำหนด business validation เพิ่ม:

```text
เพิ่มรายการ
จำนวนเงิน (บาท)    [ กรอกจำนวนเงิน                 ]
บัญชี             [ เลือกบัญชี                    ]
หมวดหมู่          [ เลือกหมวดหมู่                 ]
วันที่             [ เปิด Calendar ] [ ล้างวันที่ ]
เวลา (Asia/Bangkok) [ HH:mm:ss ]
หมายเหตุ          [ ไม่บังคับ                      ]

[ ยกเลิก ]                         [ บันทึก ]
```

ใช้ label จริง ไม่ใช้ placeholder แทน label ฟอร์มมี full-page route ตาม architecture และ validation ตาม PRD ข้อมูล/interaction ใน mockup เป็นตัวอย่าง ไม่แทน routing, submit หรือ retry behavior

วันที่ใน Onboarding/บัญชีและ transaction forms เลือกผ่าน shadcn Popover + Calendar เท่านั้น; เวลาใช้ shadcn Input `type="time" step="1"` รองรับวินาทีตามตัวอย่าง Time Picker และ UI ของ browser/อุปกรณ์; ฟอร์มใหม่เริ่มวันและเวลาปัจจุบันตาม Asia/Bangkok รายละเอียด Select, DatePicker, เวลาและการรักษา draft อยู่ใน [UI Style Guide](docs/product/ui-style-guide.md#select-และ-datetime-controls)

## 7. States และ Accessibility

| State | ตัวอย่างและกติกา |
|---|---|
| Loading | `กำลังโหลดข้อมูล…` พร้อม skeleton รักษาขนาด section; ไม่แทนยอดที่ยังไม่มาด้วย 0 |
| Empty | `ยังไม่มีรายการในเดือนนี้` พร้อม action ตาม PRD; ไม่ทิ้งกราฟว่าง |
| Read error | `โหลดข้อมูลไม่สำเร็จ` พร้อม retry และ request ID เมื่อมี ตาม state ของ Container |
| Field error | ข้อความภาษาไทยใต้ field ที่เกี่ยวข้อง ผูกด้วย semantics และจัด focus ตาม validation เดิม |
| Submitting / disabled | `กำลังบันทึก…` และป้องกัน action ซ้ำตาม orchestration เดิม |
| ยังยืนยันผลไม่ได้ | แสดงข้อความ/การ retry ตาม intent เดิม รักษา draft และ state ownership ตาม architecture |
| Success / warning / negative | มี label, icon หรือเครื่องหมายร่วมกับสี เช่นเครื่องหมาย `+`/`−` ตามค่าที่แสดง |
| Hover / pressed | Primary hover เปลี่ยนพื้นทันทีเป็น `#c5e1ff` / `#325471` โดยไม่ขยับ ไม่เปลี่ยนเงา และไม่มี animation; pressed ยุบ 1px/scale 0.98, ลดเงาและใช้ `#afd2f6` / `#3b6285` (Light/Dark) ทันที ไม่เปลี่ยน layout; reduced motion ปิด translate/scale |
| Active navigation | เน้นเฉพาะ route ปัจจุบัน ไม่ไฮไลต์ “เพิ่มรายการ” ถาวร; Income/Expense ใช้ Tabs กับ icon, เส้นใต้แท็บที่เลือก, aria-selected และ tabpanel; ลูกศรเลื่อน focus แล้ว Enter/Space เปลี่ยน route เดิม แถวข้อมูล read-only ไม่แสดง interaction เสมือนปุ่ม |
| Focus | Outline 2px, offset 2px ทั้งสองธีม คง field border 1px ไม่เพิ่ม ring ทับขอบ; สีต้องผ่าน contrast และไม่ถูก clipping |
| Field error focus | Border แดง 1px กับข้อความเดิม; outline error 2px เมื่อ focus ไม่มีวงแดงหนาค้าง |

ตรวจ WCAG 2.2 AA ตาม PRD ทั้งข้อความ control และกราฟ พร้อม keyboard navigation, accessible names, zoom และ reduced motion สีใน preview และ checklist ที่เขียนไว้ไม่ใช่หลักฐานว่า implementation ผ่าน accessibility แล้ว

## 8. การนำไปใช้และตรวจรับ

ใช้ shadcn/ui primitives, Tailwind และ CSS variables ตาม Frontend Architecture โดย Container/custom hook เป็นเจ้าของข้อมูล submit, retry และ conflict ส่วน Presentational แสดง props และ callbacks รักษา state owner และ lifetime เดิม รวม `IncomeIntentProvider` และใช้ semantic component tree/read model เดียวก่อนแยก presentation

รายการต่อไปนี้เป็นเกณฑ์ตรวจ implementation ในอนาคต:

- [ ] สี ฟอนต์ ระยะ radius และเงาตรงกับค่าร่วมในเอกสารนี้และ Style Guide
- [ ] ยอดรวมเด่น ข้อมูล Dashboard ครบตาม PRD และรายการล่าสุดใช้ list/table
- [ ] กราฟเปลี่ยนทิศทางที่ 768px โดยชื่อ จำนวน เปอร์เซ็นต์ และ filter state ไม่เปลี่ยน
- [ ] Mobile/iPad/Desktop, split view, ชื่อยาว ยอดใหญ่และ zoom ใช้งานได้โดยหน้าไม่ล้นแนวนอน
- [ ] Loading, empty, error, submit, disabled และ focus แสดงตาม state จริง
- [ ] Light/Dark ผ่านการตรวจ contrast, keyboard, accessible names และข้อมูลข้อความ/ตารางของกราฟ
- [ ] Form routing, Container/Presentational boundaries และ retry/conflict lifetime ไม่เปลี่ยนจากการปรับภาพ

### Dialog สำหรับบัญชีและรหัสผ่าน

เพิ่ม/แก้บัญชีและเปลี่ยนรหัสผ่านใช้ shadcn Dialog (Base UI); การเพิ่มรายการ Income/Expense ยังใช้ dedicated route ตามเดิม ตั้งแต่ 768px อยู่กลางจอ กว้างสูงสุดบัญชี 512px/รหัสผ่าน 448px และสูงไม่เกิน viewport ลบขอบ 32px ต่ำกว่า 768px เต็มจอด้วย dynamic viewport height Header/footer คงที่ body เลื่อนภายในและรองรับ safe area; overlay อยู่เหนือ bottom navigation

ปิดผ่าน X, Escape หรือปุ่มปิดเมื่อไม่ pending; backdrop ไม่ปิดและคืน focus ไป trigger เดิม บัญชีเก็บ draft/errors/conflict ใน memory ของ Container เมื่อเปิดงานเดิมกลับมา หากเปลี่ยนไปสร้างหรือแก้บัญชีอื่นขณะ draft เปลี่ยนแล้วใช้ Alert Dialog “ทิ้งข้อมูลที่กรอกไว้?” เริ่ม focus ที่ “กรอกต่อ” ระหว่าง mutation ล็อกการปิด/ส่งซ้ำ และ unknown outcome ต้องตรวจรายการก่อน mutation ใหม่ สำเร็จปิดฟอร์มและแจ้งผลบนรายการ

รหัสผ่านปิดแล้วล้างค่า เปิดใหม่ว่าง และล้าง field error เมื่อเริ่มพิมพ์ใหม่ คำเตือนผลไม่แน่ชัดคงอยู่บน Settings/เมื่อเปิดใหม่ Container ยัง mounted; สำเร็จ reset session แล้วกลับ Login Calendar ในบัญชีใช้ Base UI Popover ซ้อน Dialog, Escape ปิด Calendar ก่อนคืน focus ไป date trigger โดย Dialog ยังเปิดอยู่ รูปแบบใช้ Small, semantic Light/Dark tokens, field radius 10px และปุ่มไม่มี hover animation

## แหล่งอ้างอิง

| เอกสาร | หน้าที่ |
|---|---|
| [PRD](docs/product/prd-thai.md) | Source of truth ของ requirements, business rules, acceptance criteria และขอบเขต MVP |
| [UI Style Guide](docs/product/ui-style-guide.md) | รายละเอียดดีไซน์เพิ่มเติมและที่มาของค่าจาก preview |
| [Frontend Architecture](docs/architecture/frontend-architecture.md) | Rendering, navigation, feature boundaries และ data/state ownership |
| [Frontend README](apps/frontend/README.md) | สถานะ implementation และคำสั่งตรวจที่มีอยู่จริง |
| [AGENTS.md](AGENTS.md) | กติกาการทำงานภายใน repository |

ข้อกำหนด presentation ในเอกสารนี้ขยายจาก PRD หากเอกสารขัดกัน ให้ยึด PRD และปรับเอกสารสนับสนุนให้สอดคล้อง การบันทึกคู่มือนี้ไม่ได้เปลี่ยน API หรือรับรองว่า UI ปรับครบแล้ว
