# Frontend

Next.js Web ใช้ App Router, TypeScript, ESLint, Tailwind CSS และ shadcn/ui ปัจจุบันมี vertical slice แรกที่หน้า `/system-status` สำหรับตรวจเส้นทาง `Browser → Next.js → Go API → PostgreSQL` หน้า `/` ยังคงเป็น starter เดิม

Frontend Authentication, business screens และ shared pnpm workspace ที่ root ยังไม่ได้ implement ส่วน health transport ใช้ TypeScript DTO ที่ tygo สร้างจาก Go แล้ว Backend มี current-session DTO สำหรับงานถัดไปแต่ยังไม่มี Frontend consumer ดูขอบเขตเป้าหมายใน [Frontend Architecture](../../docs/architecture/frontend-architecture.md) และ requirements ใน [PRD](../../docs/product/prd-thai.md)

## เริ่ม Full Stack

เปิด Git Bash ที่ repository root แล้วใช้ entrypoint กลาง:

```bash
bash infra/app.sh dev
```

เปิด [http://127.0.0.1:3000/system-status](http://127.0.0.1:3000/system-status) สำหรับ Dev คำสั่งนี้ติดตั้ง dependencies จาก lockfile เมื่อจำเป็น แล้วเริ่ม PostgreSQL, Caddy, Air และ Next.js ดู Preview, HTTPS, certificate และ lifecycle ทั้งหมดใน [Local Development](../../infra/README.md)

หากต้องการรันเฉพาะ Next.js ให้เริ่ม Go API ที่ `127.0.0.1:8080` ก่อน แล้วเรียกจากโฟลเดอร์นี้:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

เฉพาะ `NODE_ENV=development` เท่านั้นที่ [next.config.ts](next.config.ts) rewrite `/api/:path*` ไปยัง Go API เพื่อให้ browser เรียก relative URL และไม่ต้องเปิด CORS

## System Status และ API transport

[หน้า System Status](app/system-status/page.tsx) เป็น dynamic Server Component ซึ่งอ่านสถานะครั้งแรกผ่าน server transport แล้วส่งค่าเริ่มต้นให้ [Client Component](components/system-status/system-status-panel.tsx) สำหรับปุ่ม “ตรวจอีกครั้ง”

| ส่วน | พฤติกรรม |
|---|---|
| Server transport | อ่าน `API_INTERNAL_URL`, ใช้ timeout 2 วินาทีและ `cache: "no-store"` |
| Browser transport | เรียก `/api/health/live` และ `/api/health/ready` แบบ relative URL |
| Error display | แสดงข้อความทั่วไปและ `requestId` เมื่อมี โดยไม่แสดง raw response |

[health.ts](lib/api/health.ts) import `HealthResponse` และ `ErrorResponse` จาก [generated/platform.ts](lib/api/generated/platform.ts) พร้อมตรวจ shape ของ payload ตอน runtime ส่วน [generated/auth.ts](lib/api/generated/auth.ts) มี `CurrentSessionResponse` ที่ยังไม่มี consumer Generated files เป็นผลลัพธ์จาก Go DTO ใน Backend และห้ามแก้ด้วยมือ ใช้คำสั่งนี้เมื่อ contract เปลี่ยน:

```bash
bash infra/app.sh generate-contracts
```

คำสั่ง `check` generate ซ้ำและตรวจ contract drift ก่อนรัน Frontend lint/build

`API_INTERNAL_URL` เป็น server-only environment และห้ามใช้ prefix `NEXT_PUBLIC_` ค่า Dev เริ่มต้นคือ `http://127.0.0.1:8080` ส่วน Preview กำหนด `http://api-preview:8080` ใน Compose

## ตรวจโค้ด

เรียก checks ทั้งโปรเจกต์จาก repository root:

```bash
bash infra/app.sh check
```

หรือเรียกเฉพาะ Frontend จากโฟลเดอร์นี้:

```bash
pnpm lint
pnpm build
pnpm exec playwright test --list
```

`build` ต้องสร้าง `.next/standalone/server.js` สำหรับ production image ส่วน E2E จริงต้องมี Preview ทำงานและ Chromium ที่ติดตั้งด้วย `pnpm exec playwright install chromium` ก่อน:

```bash
pnpm test:e2e
```

Playwright ใช้ browser context ที่ยอมรับ local CA เฉพาะ test นี้ Go smoke client ยังคงตรวจ certificate chain และ hostname จริง

## shadcn/ui และโครงสร้าง

โปรเจกต์ใช้ preset `base-nova`, Base UI, Neutral theme และ Lucide icons ไม่ต้องรัน `init` ซ้ำเมื่อ checkout

| ตำแหน่ง | หน้าที่ |
|---|---|
| [components.json](components.json) | Configuration ของ shadcn CLI และ import aliases |
| [components/ui/](components/ui/) | UI primitives ปัจจุบันมี Button, Card, Badge และ Spinner |
| [components/system-status/](components/system-status/) | UI interaction ของ vertical slice แรก |
| [lib/api/](lib/api/) | Health transport แยก server-only/browser runtime และ generated Go contracts |
| [app/globals.css](app/globals.css) | Semantic theme tokens และ animations |
| [Dockerfile](Dockerfile) | Multi-stage standalone build และ runtime แบบ non-root |

เมื่อต้องการเพิ่ม component ให้ใช้ registry ทางการจากโฟลเดอร์ Frontend เช่น:

```bash
pnpm dlx shadcn@latest add @shadcn/card
```

ใช้ [AGENTS.md ที่ root](../../AGENTS.md) กับทั้ง repository และรักษา `agentRules: false` ใน [next.config.ts](next.config.ts) เพื่อไม่ให้ Next.js สร้างไฟล์คำแนะนำซ้ำในโฟลเดอร์นี้
