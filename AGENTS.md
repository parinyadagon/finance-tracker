# แนวทางสำหรับ Coding Agents

## ขอบเขต

ไฟล์นี้ใช้กับ repository ทั้งหมด หากในอนาคตมี `AGENTS.md` อยู่ในโฟลเดอร์ย่อย ให้ใช้คำแนะนำของไฟล์ที่อยู่ใกล้งานนั้นมากกว่าเมื่อรายละเอียดแตกต่างกัน

## สถานะปัจจุบัน

ตรวจขอบเขตที่ implement แล้วจาก [README ของ Backend](apps/backend/README.md) และ [README ของ Frontend](apps/frontend/README.md) ส่วนคำสั่งรัน infrastructure และผล validation อยู่ใน [Backend Development](infra/README.md)

- อย่าเขียนว่า feature ใดพัฒนาเสร็จแล้ว เพียงเพราะมี requirement หรือ diagram รองรับ
- อย่าเพิ่มหรือกล่าวอ้างคำสั่งติดตั้ง รัน ทดสอบ หรือ deploy ที่ยังตรวจสอบจาก repository ไม่ได้
- แยกสถานะของสิ่งที่ “กำหนดไว้ในเอกสาร” ออกจากสิ่งที่ “มี implementation แล้ว” ให้ชัดเจน

## โครงสร้างเอกสาร

| ตำแหน่ง | หน้าที่ |
|---|---|
| `docs/product/` | PRD, product requirements และ business rules |
| `docs/product/workflows/` | User flows, Mermaid diagrams, styled HTML และ acceptance checklists |
| `docs/decisions/` | Decision records สำหรับเหตุผลและ trade-off ของการตัดสินใจสำคัญ |
| `docs/architecture/` | Technical architecture, concurrency, failure handling และ operations |
| `docs/database/` | Data model, schema, constraints, migrations และ ERD |
| `apps/backend/README.md` | โครงสร้าง Backend, dependencies และ API/configuration ที่มี implementation แล้ว |
| `apps/frontend/README.md` | สถานะ Frontend, คำสั่งรันและตรวจ Next.js |
| `infra/README.md` | Prerequisites, คำสั่ง Dev/Preview/checks, HTTPS, lifecycle และผล validation |

ใช้ชื่อไฟล์และโฟลเดอร์เอกสารแบบ lowercase kebab-case โดยยกเว้น `README.md` และ `AGENTS.md` ซึ่งเป็นชื่อมาตรฐานของ tooling

เริ่มสำรวจเอกสารจาก `docs/README.md` และอัปเดต index ที่ใกล้ที่สุดเมื่อเพิ่ม ย้าย หรือลบเอกสาร

## Source of Truth

1. `docs/product/prd-thai.md` เป็น source of truth ของ product requirements, business rules, acceptance criteria และขอบเขต MVP
2. Product workflows และ architecture diagrams เป็นเอกสารสนับสนุน ต้องอธิบายพฤติกรรมให้สอดคล้องกับ PRD
3. เอกสารใน `docs/database/` เป็นจุดรวมข้อมูลด้านฐานข้อมูล ปัจจุบันรายละเอียดหลักยังอ้างอิงจาก PRD
4. Decision records อธิบายเหตุผลของการตัดสินใจ แต่ไม่แทน PRD, database migrations หรือ implementation source of truth
5. หากเอกสารขัดกัน ให้ยึด PRD และแก้เอกสารสนับสนุนที่เกี่ยวข้องตามขอบเขตของงาน อย่าสร้างกฎใหม่จากการคาดเดา

## การบันทึก Decision

- ใช้เกณฑ์และรูปแบบใน `docs/decisions/README.md` และบันทึกเฉพาะเรื่องที่ย้อนกลับยาก, คนภายหลังอาจสงสัยเหตุผล และมี trade-off จริงครบทั้งสามข้อ
- Agent ต้องสร้าง decision ใหม่เป็น `proposed`; เปลี่ยนเป็น `accepted` เมื่อเจ้าของยืนยันเท่านั้น
- ห้ามแก้สาระของ decision ที่ accepted แล้วย้อนหลัง หากแนวทางเปลี่ยนให้สร้าง record ใหม่และ mark ของเดิมว่า superseded
- เมื่อเพิ่มหรือเปลี่ยน decision ให้อัปเดต decision index และ source documents หรือ diagrams ที่ได้รับผลใน atomic commit เดียวกัน

## แนวทางการทำงาน

- ตรวจ `git status` ก่อนแก้ไข และรักษาการเปลี่ยนแปลงเดิมของผู้ใช้ที่ไม่เกี่ยวข้องกับงาน
- จำกัดการแก้ไขให้อยู่ในขอบเขตที่ได้รับมอบหมาย ห้ามย้อนการย้ายไฟล์ ลบไฟล์ หรือจัดรูปแบบไฟล์อื่นโดยไม่จำเป็น
- เขียนเนื้อหาหลักเป็นภาษาไทย และใช้ศัพท์เทคนิคภาษาอังกฤษเมื่อช่วยให้ตรงกับ code, protocol หรือชื่อเครื่องมือ
- ใช้ชื่อ requirement, entity, actor, error code และ field ให้สอดคล้องกับ PRD
- ใช้ relative links สำหรับการเชื่อมเอกสารภายใน repository และตรวจว่า target มีอยู่จริง
- หลีกเลี่ยงการคัดลอกกฎรายละเอียดเดียวกันไปหลายแห่ง ให้ลิงก์ไปยัง source of truth เมื่อทำได้
- เมื่อเพิ่มหรือย้ายเอกสาร ให้อัปเดต `docs/README.md` หรือ README ของหมวดที่เกี่ยวข้องด้วย

## การแก้ Backend

- อ่าน [README ของ Backend](apps/backend/README.md) ก่อนแก้ชื่อ module/import paths, dependencies หรือ API contract โดยรักษาชื่อปัจจุบันตามเอกสาร ไม่เปลี่ยนเพียงเพื่อให้ตรงกับชื่อโฟลเดอร์
- ใช้ [Backend Architecture](docs/architecture/backend-architecture.md) สำหรับ composition root, ขอบเขต Platform และทิศทาง dependencies สร้างเฉพาะส่วนที่งานต้องใช้จริง
- เลือก checks จาก [คู่มือ infrastructure](infra/README.md) ให้ตรงกับส่วนที่แก้ และปรับ tests กับเอกสารเมื่อพฤติกรรมเปลี่ยน แยกการตรวจที่ผ่านจริงออกจาก tests ที่ถูกข้ามหรือยังไม่ได้รัน

## การแก้ Frontend

- อ่าน [README ของ Frontend](apps/frontend/README.md) และเอกสารที่เกี่ยวข้องใน `apps/frontend/node_modules/next/dist/docs/` ก่อนแก้โค้ด Next.js เพื่อใช้ API และ conventions ที่ตรงกับเวอร์ชันที่ติดตั้ง หากยังไม่มี dependencies ให้ติดตั้งตาม README ก่อน
- ใช้กติกา agent ที่ root แห่งนี้ และรักษาการปิด auto-generation ใน [next.config.ts](apps/frontend/next.config.ts) เพื่อไม่ให้เกิดไฟล์คำแนะนำอีกชุดใน Frontend

## การแก้ Workflow และ Diagram

เมื่อเปลี่ยนพฤติกรรมของ workflow ให้ตรวจและปรับสิ่งต่อไปนี้พร้อมกันตามความเกี่ยวข้อง:

- คำอธิบายและ Mermaid source ใน README ของ workflow
- Styled HTML ที่ลิงก์จาก README
- Requirement IDs, preconditions, error paths, postconditions และ acceptance checklist
- สารบัญใน `docs/product/workflows/README.md` หรือ `docs/architecture/README.md`

ใช้ actor และคำศัพท์ตาม workflow index เดิม รักษา database transaction boundaries ให้ชัดเจน และอย่าใช้สีเพียงอย่างเดียวในการสื่อสถานะ Success, Warning หรือ Error

## Convention การ Commit

### Atomic Commits

- หนึ่ง commit ต้องเป็นหนึ่ง logical change ที่สมบูรณ์ มีเจตนาเดียว และ review หรือ revert ได้โดยอิสระ
- แยกงานที่มีวัตถุประสงค์ต่างกัน เช่น rename, เปลี่ยน requirement และจัด format เป็นคนละ commit
- รวมไฟล์ที่ต้องสอดคล้องกันไว้ใน commit เดียว เช่น Mermaid source, Styled HTML, index และ references ที่เกี่ยวข้อง เพื่อไม่ให้ commit ใดทิ้ง broken links หรือเอกสารที่ขัดกัน
- Tests, generated output และเอกสารที่จำเป็นต่อ logical change ต้องอยู่ใน commit เดียวกับการเปลี่ยนแปลงนั้นเมื่อแยกแล้วจะทำให้ commit ไม่สมบูรณ์
- Stage เฉพาะไฟล์ของงานย่อย ตรวจ `git diff --staged` และรัน validation ที่เกี่ยวข้องก่อนสร้างแต่ละ commit
- ห้ามรวมการเปลี่ยนแปลงเดิมของผู้ใช้หรืองานอื่นที่ไม่เกี่ยวข้องเพียงเพราะอยู่ใน working tree เดียวกัน

### รูปแบบ Commit Message

ใช้ Conventional Commits โดยเขียน subject เป็นภาษาอังกฤษ:

```text
<type>(<scope>): <summary>
```

- `scope` ไม่บังคับ หากใช้ให้เป็น lowercase kebab-case ตามพื้นที่งาน เช่น `prd`, `diagrams`, `architecture`, `database`, `web`, `api` หรือ `infra`
- ใช้ `feat` สำหรับความสามารถใหม่, `fix` สำหรับ defect, `docs` สำหรับเอกสาร, `refactor` สำหรับปรับโครงสร้างโดยไม่เปลี่ยนพฤติกรรม, `test` สำหรับ tests, `build` สำหรับระบบ build หรือ dependency, `ci` สำหรับ CI, `chore` สำหรับงานดูแล repository, `perf` สำหรับ performance และ `revert` สำหรับย้อน commit
- เขียน summary แบบ imperative, เริ่มด้วยตัวพิมพ์เล็ก, ไม่ลงท้ายด้วยจุด และให้ subject line ทั้งบรรทัดยาวไม่เกิน 72 ตัวอักษร
- ห้ามใช้ข้อความกว้างที่ไม่บอกเจตนา เช่น `update files`, `misc changes` หรือ `fix stuff`
- เพิ่ม body หลังบรรทัดว่างเมื่อจำเป็นต้องอธิบายเหตุผล ผลกระทบ หรือข้อจำกัดของการเปลี่ยนแปลง
- หากเป็น breaking change ให้เติม `!` หลัง type/scope และเพิ่ม footer `BREAKING CHANGE: <description>`

ตัวอย่าง:

```text
docs(prd): clarify transaction validation rules
docs(diagrams): align transfer flow with atomicity rules
docs: add repository contribution guidance
fix(api): prevent duplicate transaction retries
```

## การตรวจสอบก่อนส่งมอบ

- อ่าน Markdown ที่แก้ไขเพื่อตรวจลำดับหัวข้อ ตาราง code fences และข้อความที่อาจทำให้เข้าใจผิด
- ตรวจ relative links และไฟล์ HTML ที่ถูกอ้างถึงว่ามีอยู่จริง
- เปรียบเทียบ requirement และ business rule กับ `docs/product/prd-thai.md`
- ตรวจ `git diff` และ `git status` เพื่อยืนยันว่าไม่มีการแก้ไขงานอื่นโดยไม่ตั้งใจ
- หากยังไม่มี automated check สำหรับงานนั้น ให้รายงานการตรวจแบบ manual ตามจริง ห้ามอ้างว่ารัน build หรือ test แล้ว
- งานเอกสารอย่างเดียวใช้การตรวจเนื้อหา ลิงก์ และ diff โดยไม่จำเป็นต้องเปิด infrastructure หรือรัน build
