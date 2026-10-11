# แนวทางสำหรับ Coding Agents

## ขอบเขต

ไฟล์นี้ใช้กับ repository ทั้งหมด หากในอนาคตมี `AGENTS.md` อยู่ในโฟลเดอร์ย่อย ให้ใช้คำแนะนำของไฟล์ที่อยู่ใกล้งานนั้นมากกว่าเมื่อรายละเอียดแตกต่างกัน

## สถานะปัจจุบัน

ตรวจขอบเขตที่ implement แล้วจาก [README ของ Backend](apps/backend/README.md) และ [README ของ Frontend](apps/frontend/README.md) ส่วนคำสั่งรัน infrastructure และผล validation อยู่ใน [Local Development](infra/README.md)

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

## รูปแบบการสร้าง Issue ใน Linear

ใช้รูปแบบต่อไปนี้สำหรับ issue และ sub-issue ที่สร้างใหม่ โดยเขียนเนื้อหาหลักเป็นภาษาไทย:

| หัวข้อ | เนื้อหาที่ต้องมี |
|---|---|
| ผลลัพธ์และขอบเขต | พฤติกรรมหรือผลลัพธ์ที่ต้องส่งมอบ และส่วนที่ได้รับผลกระทบ |
| Test cases | Checklist ที่ยังไม่ติ๊ก (`- [ ]`) ระบุ scenario และผลที่คาดหวัง ครอบคลุม success, validation, ownership, failure/retry, concurrency และ regression ตามความเกี่ยวข้อง |
| เกณฑ์ตรวจรับ | Checklist ที่ระบุเงื่อนไขจบงานและหลักฐานที่ต้องมี แยกจากรายละเอียด Test cases |
| Dependencies | งานที่ต้องรอก่อน พร้อมลิงก์ issue และ dependency relation ใน Linear ที่สอดคล้องกัน |
| วิธีส่งมอบและขอบเขต | Tests, generated output, เอกสารและ checks ที่เกี่ยวข้อง รวมสิ่งที่อยู่นอกขอบเขต |
| แหล่งอ้างอิง | PRD, workflows, architecture และ implementation docs ที่เกี่ยวข้อง โดยตรวจว่าลิงก์หรือ path มีอยู่จริง |

- จำนวน Test cases ขึ้นกับขอบเขตงาน ไม่จำเป็นต้องมี 7 ข้อเสมอไป; ใช้ PRD เป็น source of truth และไม่สร้าง business rules ใหม่จากการคาดเดา
- เมื่อเป็น sub-issue ให้เชื่อม parent, ระบุลำดับ dependencies และเพิ่มลิงก์กับ checklist ของงานย่อยใน parent โดยรักษาเนื้อหาและ dependencies เดิม
- ตั้งสถานะงานใหม่เป็น `Todo`; sub-issue ใช้ทีม, project, milestone และ priority เดียวกับ parent เว้นแต่เจ้าของระบุเป็นอย่างอื่น ไม่กำหนด assignee หรือวันครบกำหนดใหม่โดยไม่มีข้อมูลรองรับ
- ตรวจรายการเดิมก่อนสร้างเพื่อหลีกเลี่ยง issue ซ้ำ และอ่านกลับหลังสร้างเพื่อยืนยัน parent, metadata, dependencies, Test cases และลิงก์ใน parent ถูกต้อง
- การสร้าง issue หรือ checklist ไม่ใช่หลักฐานว่า implementation หรือ tests ผ่านแล้ว; เมื่อรันจริงให้บันทึกผลผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รันพร้อมหลักฐาน และให้เจ้าของตรวจรับผลรวมก่อนปิด parent ของงานที่ต้องทดลองใช้

## Workflow อัปเดตงานใน Linear

การ implement งานจาก Linear รวมการอัปเดต issue และ parent ที่เกี่ยวข้องด้วย Agent ต้องอัปเดตตามช่วงงานด้านล่างโดยไม่รอให้เจ้าของทวง ใช้สถานะที่มีจริงในทีม หากชื่อสถานะต่างกันให้เลือกสถานะที่มีความหมายตรงกัน

| ช่วงงาน | สิ่งที่ต้องอัปเดตใน Linear |
|---|---|
| เริ่ม implement | อ่าน description, comments, parent และ dependencies ล่าสุดก่อนแก้โค้ด เปลี่ยน issue เป็น `In Progress` และเพิ่ม comment สรุปขอบเขต แผนทำงาน และ dependencies ที่ยังต้องรอ หากเป็น sub-issue ให้ parent สะท้อนว่ามีงานเริ่มแล้ว |
| ระหว่างทำ | เพิ่ม progress comment เมื่อจบขั้นสำคัญ พบ blocker เปลี่ยนขอบเขต หรือได้ผลตรวจที่มีผลต่อการส่งมอบ ระบุสิ่งที่ทำแล้ว สิ่งที่เหลือ ผลผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รัน และหลักฐาน บันทึก Product decision ที่ยังต้องให้เจ้าของตัดสินโดยไม่สร้าง business rules เอง |
| ส่งตรวจ | เมื่อส่งงานให้เจ้าของตรวจ เปลี่ยน issue เป็น `In Review` แนบ PR, branch, commit และรายงานผลตรวจ อัปเดต Test cases และ acceptance criteria ทีละข้อโดยติ๊กเฉพาะข้อที่มีหลักฐานผ่านจริง ระบุ CI ที่ยังรัน ข้อจำกัด และ owner acceptance ที่ยังรอ |
| เจ้าของตรวจรับ | บันทึกการยืนยันหรือข้อแก้ไขจากเจ้าของลง issue พร้อมขอบเขตที่ตรวจรับ ติ๊กเกณฑ์ owner acceptance เมื่อเจ้าของยืนยันจริง การตรวจรับของ agent หรือ CI ไม่แทนการตรวจรับของเจ้าของ หากต้องแก้ต่อให้กลับเป็น `In Progress` และบันทึกงานที่เหลือ |
| Merge และปิดงาน | Merge เมื่อได้รับอนุญาตและ checks ที่ต้องผ่านครบแล้วเท่านั้น หากเจ้าของสั่งหยุดก่อน merge ให้คงงานไว้ที่ขั้นส่งตรวจ หลัง merge ให้ยืนยันปลายทางและ merge commit แล้วบันทึกลิงก์ PR/commit กับผล CI สุดท้าย เปลี่ยนเป็น `Done` เมื่อ acceptance criteria ทุกข้อผ่านและมีการตรวจรับที่ issue กำหนด |

- ใช้ issue description สำหรับ checklist และสรุปผลส่งมอบปัจจุบัน ใช้ comments บันทึกความคืบหน้า การเปลี่ยนขอบเขต blocker และการตรวจรับ พร้อมลิงก์หลักฐานที่อ่านได้จริง
- อ่านกลับหลังอัปเดตแต่ละครั้งเพื่อยืนยันสถานะ checklist ลิงก์และข้อความถูกต้อง รักษา requirements, metadata, assignee และ dependency relations เดิมนอกขอบเขตงาน
- อย่าพึ่ง GitHub integration แทน workflow นี้ แม้ integration เปลี่ยนสถานะหรือแนบ PR อัตโนมัติ Agent ยังต้องอัปเดต progress, checklist, ผลตรวจและ owner acceptance หากสถานะอัตโนมัติเป็น `Done` ก่อนครบเกณฑ์ ให้แก้กลับเป็นสถานะที่ตรงกับงานที่เหลือ
- เมื่อ sub-issue เสร็จ ให้อัปเดตเฉพาะรายการของงานนั้นใน parent และแนบผลส่งมอบ อย่าติ๊กเกณฑ์รวมของ parent จากผลของงานย่อยเพียงงานเดียว ปิด parent เมื่อทุกงานที่จำเป็นเสร็จและเจ้าของตรวจรับผลรวมตามเกณฑ์ของ parent แล้ว
- การตรวจรับและการอนุญาต merge ที่เจ้าของให้ไว้ใน task นี้ใช้ได้ต่อเนื่อง ไม่ถามซ้ำ หากยังไม่มีการอนุญาต merge ให้ส่งผลที่ตรวจได้ครบก่อนขออนุญาต
- หากอัปเดต Linear ไม่สำเร็จ ให้แจ้งเจ้าของพร้อมสิ่งที่ยังไม่ได้บันทึก และอ่านสถานะล่าสุดก่อน retry เพื่อไม่สร้างข้อความซ้ำ หากบันทึกย้อนหลังให้ระบุว่าเป็นย้อนหลัง ห้ามอ้างว่าได้อัปเดตไว้ตั้งแต่เริ่มหรือระหว่างทำงาน
- ก่อนรายงานจบงาน อ่าน issue และ parent กลับเพื่อยืนยันว่าการอัปเดตครบตามผลจริง การสรุปในแชตหรือ PR อย่างเดียวไม่ถือว่าทำ workflow นี้ครบ

## การจัดเก็บหลักฐานการรัน

- เก็บ logs, screenshots, videos, traces, JSON reports, TXT reports, receipts และ archives ที่ได้จากการรัน checks เป็น local artifacts ใน `.audit/` หรือ output directory ที่ Git ignore ไว้ ห้าม commit หลักฐานการรันไม่ว่านามสกุลใด รวมถึงไฟล์ที่ redact แล้ว และห้ามใช้ `git add -f` เพื่อข้าม ignore rules
- ก่อนส่งตรวจ ให้คัดและ redact หลักฐานที่จำเป็น แล้วแนบใน Linear issue หรือ PR ของงานนั้น ตรวจว่า attachment เปิดได้จริงก่อนอ้างว่าบันทึกหลักฐานครบ หากแนบหลายไฟล์เป็น archive ให้ระบุชื่อ archive และชื่อไฟล์ที่รองรับแต่ละผลตรวจ
- เอกสาร validation ใน repository เก็บขอบเขต คำสั่งที่รัน ผลผ่าน/ไม่ผ่าน/ข้าม/ยังไม่ได้รัน ข้อจำกัด และลิงก์ไป Linear issue หรือ PR ที่มี attachment ห้ามลิงก์ไป local artifacts ที่ผู้ตรวจเข้าถึงไม่ได้ หรือใช้ signed download URL ที่หมดอายุเป็นลิงก์ถาวร
- หากอัปโหลดไม่สำเร็จ ให้เก็บไฟล์ไว้ local และระบุว่าหลักฐานยังไม่ได้แนบ ห้ามอ้างว่าแนบแล้วหรือแก้ปัญหาด้วยการ commit artifacts เมื่ออัปโหลดสำเร็จให้อ่านกลับและเปลี่ยนลิงก์ที่เกี่ยวข้องก่อนนำไฟล์ออกจาก Git
- กติกา atomic commit ที่ให้รวม tests, generated output และเอกสารที่จำเป็น ใช้กับ source tests, fixtures ที่ใช้รันซ้ำได้, generated contracts และเอกสารสรุปผล ไม่รวม output หรือหลักฐานจากการรันแต่ละครั้ง
- ก่อน commit ตรวจไฟล์ที่ staged เพื่อเพิ่มหรือแก้ไขว่าไม่มีหลักฐานการรันใน `.audit/`, `docs/product/evidence/` หรือ output directory อื่น แม้ไฟล์นั้นเคยถูก track หรือถูกเพิ่มด้วย force แล้วก็ตาม

## การแก้ Backend

- อ่าน [README ของ Backend](apps/backend/README.md) ก่อนแก้ชื่อ module/import paths, dependencies หรือ API contract โดยรักษาชื่อปัจจุบันตามเอกสาร ไม่เปลี่ยนเพียงเพื่อให้ตรงกับชื่อโฟลเดอร์
- ใช้ [Backend Architecture](docs/architecture/backend-architecture.md) สำหรับ composition root, ขอบเขต Platform และทิศทาง dependencies สร้างเฉพาะส่วนที่งานต้องใช้จริง
- เลือก checks จาก [คู่มือ infrastructure](infra/README.md) ให้ตรงกับส่วนที่แก้ และปรับ tests กับเอกสารเมื่อพฤติกรรมเปลี่ยน แยกการตรวจที่ผ่านจริงออกจาก tests ที่ถูกข้ามหรือยังไม่ได้รัน

## การแก้ Frontend

- อ่าน [README ของ Frontend](apps/frontend/README.md) และเอกสารที่เกี่ยวข้องใน `apps/frontend/node_modules/next/dist/docs/` ก่อนแก้โค้ด Next.js เพื่อใช้ API และ conventions ที่ตรงกับเวอร์ชันที่ติดตั้ง หากยังไม่มี dependencies ให้ติดตั้งตาม README ก่อน
- ใช้กติกา agent ที่ root แห่งนี้ และรักษาการปิด auto-generation ใน [next.config.ts](apps/frontend/next.config.ts) เพื่อไม่ให้เกิดไฟล์คำแนะนำอีกชุดใน Frontend

### Container/Presentational Pattern

- ใช้ Container/Presentational Pattern สำหรับ Frontend ที่เพิ่มใหม่หรือ refactor โดยแยกการจัดการข้อมูลและ orchestration ออกจากส่วนแสดงผล ตาม boundaries ใน [Frontend Architecture](docs/architecture/frontend-architecture.md)
- Container รับผิดชอบการโหลดข้อมูลผ่าน feature API, state ของ feature, submit, error handling, retry และ conflict แล้วส่งข้อมูล สถานะ และ callbacks ให้ Presentational Component ผ่าน props สามารถแยก logic ฝั่ง client เป็น custom hook ที่ Container เรียกใช้ได้
- Presentational Component รับผิดชอบ layout, fields, labels และการแสดง loading/error/success จาก props ห้ามเรียก feature API หรือ transport โดยตรง และห้ามเป็นเจ้าของ mutation, retry intent หรือ version conflict อนุญาต local UI state ที่ใช้เพื่อการแสดงผล เช่น การเปิด/ปิด panel
- ฟอร์มแยก logic ของ React Hook Form, การเชื่อม validation schema และการ map API errors ไว้ใน Container หรือ custom hook แล้วส่ง field bindings, errors และ event handlers ให้ส่วนแสดงผล โดย schema และ API adapters ยังคงอยู่ใน feature ที่เป็นเจ้าของ
- Server Page ทำ initial reads, redirect และ route composition ส่วน Client Container จัดการ browser interaction การแยก Server/Client Components เป็น runtime boundary และไม่แทนการแยก Container/Presentational
- รักษา state owner และ lifetime เดิมเมื่อ refactor เช่น Income intent/retry ยังคงอยู่ใน `IncomeIntentProvider` ใต้ authenticated layout ห้ามย้ายเข้า local form state จนเสียพฤติกรรมเมื่อเปลี่ยนหน้า
- Component ที่แสดงผลจาก props อยู่แล้วไม่ต้องเพิ่ม Container ที่ส่ง props ต่อเพียงอย่างเดียว สำหรับโค้ดเดิมให้ปรับเฉพาะส่วนที่อยู่ในขอบเขตงาน ไม่ refactor ทั้ง Frontend โดยไม่จำเป็น และตรวจ tests ที่ครอบคลุมพฤติกรรมที่ได้รับผลกระทบ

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
- Tests, generated output และเอกสารที่จำเป็นต่อ logical change ต้องอยู่ใน commit เดียวกับการเปลี่ยนแปลงนั้นเมื่อแยกแล้วจะทำให้ commit ไม่สมบูรณ์ โดยแยกหลักฐานการรันไปเก็บตามหัวข้อ [การจัดเก็บหลักฐานการรัน](#การจัดเก็บหลักฐานการรัน)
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
