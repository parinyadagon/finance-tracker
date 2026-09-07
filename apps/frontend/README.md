# Frontend

ปัจจุบันเป็น Next.js starter ที่ใช้ App Router, TypeScript, ESLint และ Tailwind CSS โดยเก็บหน้าเว็บใน `app/` ยังไม่ได้ติดตั้ง shadcn/ui, เชื่อม Go API, จัด shared pnpm workspace ที่ root หรือเพิ่ม Docker Preview ดูเวอร์ชันที่ใช้ใน [package.json](package.json)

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

## คำแนะนำสำหรับ agents

ใช้ [AGENTS.md ที่ root](../../AGENTS.md) สำหรับทั้ง repository และกำหนด `agentRules: false` ใน [next.config.ts](next.config.ts) เพื่อป้องกัน `next dev` สร้าง AGENTS.md/CLAUDE.md เพิ่มในโฟลเดอร์นี้ คำแนะนำให้อ่านเอกสาร Next.js ตามเวอร์ชันที่ติดตั้งอยู่ใน AGENTS.md ที่ root แล้ว

ดู [Documentation Index](../../docs/README.md) สำหรับข้อกำหนดผลิตภัณฑ์และ architecture และ [Backend Development](../../infra/README.md) สำหรับการรัน Go API/PostgreSQL
