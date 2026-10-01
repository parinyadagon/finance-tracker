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

Focused Vitest ของ shells/theme/logout/route boundary/account gate **ผ่าน 21/21 tests ใน 6 files** เพิ่ม regression ของ active menu `/transactions/new`, `/settings/accounts` และ `/` โดยยืนยันว่ามี active link เพียงรายการเดียว Browser/focus/viewport evidence ยังรอตรวจรวมเมื่อ UI-03 พร้อม
