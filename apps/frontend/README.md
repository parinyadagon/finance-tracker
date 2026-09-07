# Frontend

ปัจจุบันเป็น Next.js starter ที่ใช้ App Router, TypeScript, ESLint, Tailwind CSS และตั้งค่า shadcn/ui แล้ว โดยเก็บหน้าเว็บใน `app/` ยังไม่ได้เชื่อม Go API, จัด shared pnpm workspace ที่ root หรือเพิ่ม Docker Preview ดูเวอร์ชันที่ใช้ใน [package.json](package.json)

Target structure, rendering model, API transport, state ownership, security boundaries และ testing strategy สำหรับ MVP อยู่ใน [Frontend Architecture](../../docs/architecture/frontend-architecture.md) เอกสารนั้นเป็นเป้าหมายสำหรับการพัฒนาต่อ ไม่ได้หมายความว่า feature หรือ dependencies ทั้งหมดมี implementation แล้ว

## เริ่มใช้งาน

เปิด terminal ที่ repository root แล้วเข้าโฟลเดอร์ Frontend หากเป็น checkout ใหม่ให้ติดตั้ง dependencies จาก lockfile ก่อน:

```bash
cd apps/frontend
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` เริ่ม server ที่ [http://127.0.0.1:3000](http://127.0.0.1:3000) โดย bind เฉพาะ loopback ตาม script ใน package.json ใช้ `Ctrl+C` เพื่อหยุด server

## ตรวจโค้ด

เรียกจากโฟลเดอร์ Frontend:

```bash
pnpm lint
pnpm build
```

`lint` ตรวจ ESLint ส่วน `build` ตรวจ TypeScript และสร้าง production build การผ่านสองคำสั่งนี้ยังไม่ยืนยันการเชื่อม Backend

## shadcn/ui

ตั้งค่าด้วย preset `base-nova` ซึ่งใช้ Base UI, สีพื้นฐาน Neutral และไอคอน Lucide โดยใช้ฟอนต์ Geist ที่โหลดใน layout เดิม ไม่ต้องรัน `init` ซ้ำเมื่อ checkout โปรเจกต์

| ตำแหน่ง | หน้าที่ |
|---|---|
| [components.json](components.json) | Configuration ของ shadcn CLI รวมถึง style และ import aliases |
| [components/ui/](components/ui/) | Source code ของ UI components ปัจจุบันมี [Button](components/ui/button.tsx) ที่ CLI เพิ่มระหว่าง init |
| [lib/utils.ts](lib/utils.ts) | Export ฟังก์ชัน `cn` สำหรับรวม CSS classes |
| [app/globals.css](app/globals.css) | Theme tokens, animations และสีสำหรับ `.dark` โดยยังไม่มีตัวสลับธีม |

เรียกใช้ Button ผ่าน `import { Button } from "@/components/ui/button"` ได้ หน้าแรกเป็น Next.js starter พร้อมปุ่ม `Click Me` สำหรับทดลอง component โดยยังไม่ได้ผูก action

หากต้องการเพิ่ม component ภายหลัง ให้รันจากโฟลเดอร์ Frontend เช่นเพิ่ม Card จาก registry ทางการ:

```bash
pnpm dlx shadcn@latest add @shadcn/card
```

CLI เพิ่ม source code และ dependencies ที่จำเป็นลงในโปรเจกต์ หลังเพิ่มหรือปรับ component ให้ตรวจ diff และรัน checks ด้านบน ดูรายละเอียดเพิ่มเติมใน [คู่มือ shadcn CLI](https://ui.shadcn.com/docs/cli)

## คำแนะนำสำหรับ agents

ใช้ [AGENTS.md ที่ root](../../AGENTS.md) สำหรับทั้ง repository และกำหนด `agentRules: false` ใน [next.config.ts](next.config.ts) เพื่อป้องกัน `next dev` สร้าง AGENTS.md/CLAUDE.md เพิ่มในโฟลเดอร์นี้ คำแนะนำให้อ่านเอกสาร Next.js ตามเวอร์ชันที่ติดตั้งอยู่ใน AGENTS.md ที่ root แล้ว

ดู [Documentation Index](../../docs/README.md) สำหรับข้อกำหนดผลิตภัณฑ์และ architecture และ [Backend Development](../../infra/README.md) สำหรับการรัน Go API/PostgreSQL
