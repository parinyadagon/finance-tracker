# แนวทางสำหรับ Coding Agents

## ขอบเขต

ไฟล์นี้ใช้กับ repository ทั้งหมด หากในอนาคตมี `AGENTS.md` อยู่ในโฟลเดอร์ย่อย ให้ใช้คำแนะนำของไฟล์ที่อยู่ใกล้งานนั้นมากกว่าเมื่อรายละเอียดแตกต่างกัน

## สถานะปัจจุบัน

Repository อยู่ในช่วงออกแบบผลิตภัณฑ์และจัดทำเอกสาร ปัจจุบันยังไม่มี source code, dependency manifest หรือคำสั่ง build, run และ test ที่ยืนยันว่าใช้งานได้

- อย่าเขียนว่า feature ใดพัฒนาเสร็จแล้ว เพียงเพราะมี requirement หรือ diagram รองรับ
- อย่าเพิ่มหรือกล่าวอ้างคำสั่งติดตั้ง รัน ทดสอบ หรือ deploy ที่ยังตรวจสอบจาก repository ไม่ได้
- แยกสถานะของสิ่งที่ “กำหนดไว้ในเอกสาร” ออกจากสิ่งที่ “มี implementation แล้ว” ให้ชัดเจน

## โครงสร้างเอกสาร

| ตำแหน่ง | หน้าที่ |
|---|---|
| `docs/product/` | PRD, product requirements และ business rules |
| `docs/product/workflows/` | User flows, Mermaid diagrams, styled HTML และ acceptance checklists |
| `docs/architecture/` | Technical architecture, concurrency, failure handling และ operations |
| `docs/database/` | Data model, schema, constraints, migrations และ ERD |

ใช้ชื่อไฟล์และโฟลเดอร์เอกสารแบบ lowercase kebab-case โดยยกเว้น `README.md` และ `AGENTS.md` ซึ่งเป็นชื่อมาตรฐานของ tooling

เริ่มสำรวจเอกสารจาก `docs/README.md` และอัปเดต index ที่ใกล้ที่สุดเมื่อเพิ่ม ย้าย หรือลบเอกสาร

## Source of Truth

1. `docs/product/prd-thai.md` เป็น source of truth ของ product requirements, business rules, acceptance criteria และขอบเขต MVP
2. Product workflows และ architecture diagrams เป็นเอกสารสนับสนุน ต้องอธิบายพฤติกรรมให้สอดคล้องกับ PRD
3. เอกสารใน `docs/database/` เป็นจุดรวมข้อมูลด้านฐานข้อมูล ปัจจุบันรายละเอียดหลักยังอ้างอิงจาก PRD
4. หากเอกสารขัดกัน ให้ยึด PRD และแก้เอกสารสนับสนุนที่เกี่ยวข้องตามขอบเขตของงาน อย่าสร้างกฎใหม่จากการคาดเดา

## แนวทางการทำงาน

- ตรวจ `git status` ก่อนแก้ไข และรักษาการเปลี่ยนแปลงเดิมของผู้ใช้ที่ไม่เกี่ยวข้องกับงาน
- จำกัดการแก้ไขให้อยู่ในขอบเขตที่ได้รับมอบหมาย ห้ามย้อนการย้ายไฟล์ ลบไฟล์ หรือจัดรูปแบบไฟล์อื่นโดยไม่จำเป็น
- เขียนเนื้อหาหลักเป็นภาษาไทย และใช้ศัพท์เทคนิคภาษาอังกฤษเมื่อช่วยให้ตรงกับ code, protocol หรือชื่อเครื่องมือ
- ใช้ชื่อ requirement, entity, actor, error code และ field ให้สอดคล้องกับ PRD
- ใช้ relative links สำหรับการเชื่อมเอกสารภายใน repository และตรวจว่า target มีอยู่จริง
- หลีกเลี่ยงการคัดลอกกฎรายละเอียดเดียวกันไปหลายแห่ง ให้ลิงก์ไปยัง source of truth เมื่อทำได้
- เมื่อเพิ่มหรือย้ายเอกสาร ให้อัปเดต `docs/README.md` หรือ README ของหมวดที่เกี่ยวข้องด้วย

## การแก้ Workflow และ Diagram

เมื่อเปลี่ยนพฤติกรรมของ workflow ให้ตรวจและปรับสิ่งต่อไปนี้พร้อมกันตามความเกี่ยวข้อง:

- คำอธิบายและ Mermaid source ใน README ของ workflow
- Styled HTML ที่ลิงก์จาก README
- Requirement IDs, preconditions, error paths, postconditions และ acceptance checklist
- สารบัญใน `docs/product/workflows/README.md` หรือ `docs/architecture/README.md`

ใช้ actor และคำศัพท์ตาม workflow index เดิม รักษา database transaction boundaries ให้ชัดเจน และอย่าใช้สีเพียงอย่างเดียวในการสื่อสถานะ Success, Warning หรือ Error

## Commit Convention

- ใช้รูปแบบ Conventional Commits: `type(scope): summary`
- หนึ่ง commit ต้องมีเจตนาเดียวและ review ได้โดยอิสระ แยกงานที่ไม่เกี่ยวข้องกันเป็นคนละ commit
- รวมการเปลี่ยนแปลงที่จำเป็นต้องเกิดพร้อมกันไว้ใน commit เดียว เช่น rename ไฟล์พร้อมแก้ references เพื่อไม่ให้ commit ใดมี broken links
- ใช้ `docs` สำหรับเอกสาร, `feat` สำหรับความสามารถใหม่, `fix` สำหรับแก้ defect, `refactor` สำหรับปรับโครงสร้างโดยไม่เปลี่ยนพฤติกรรม, `test` สำหรับ tests และ `chore` สำหรับงานดูแล repository
- ใช้ scope แบบ lowercase kebab-case ตามพื้นที่งาน เช่น `repository`, `product`, `diagrams`, `architecture` หรือ `database`
- เขียน summary ภาษาอังกฤษแบบ imperative, เริ่มด้วยตัวพิมพ์เล็ก, ไม่ลงท้ายด้วยจุด และให้ subject line ยาวไม่เกิน 72 ตัวอักษร
- ห้ามใช้ข้อความกว้างที่ไม่บอกเจตนา เช่น `update files`, `misc changes` หรือ `fix docs`

ตัวอย่าง:

```text
docs(product): rename PRD using kebab-case
docs(diagrams): refine transfer atomicity sequence
fix(database): preserve ledger balance constraints
```

## การตรวจสอบก่อนส่งมอบ

- อ่าน Markdown ที่แก้ไขเพื่อตรวจลำดับหัวข้อ ตาราง code fences และข้อความที่อาจทำให้เข้าใจผิด
- ตรวจ relative links และไฟล์ HTML ที่ถูกอ้างถึงว่ามีอยู่จริง
- เปรียบเทียบ requirement และ business rule กับ `docs/product/prd-thai.md`
- ตรวจ `git diff` และ `git status` เพื่อยืนยันว่าไม่มีการแก้ไขงานอื่นโดยไม่ตั้งใจ
- หากยังไม่มี automated check สำหรับงานนั้น ให้รายงานการตรวจแบบ manual ตามจริง ห้ามอ้างว่ารัน build หรือ test แล้ว
