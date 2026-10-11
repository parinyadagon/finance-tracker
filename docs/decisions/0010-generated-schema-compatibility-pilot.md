# DEC-0010 — ทดลอง runtime schema จาก Go DTO โดยรักษา compatibility

- ID: `DEC-0010`
- Status: `accepted`
- Date: `2026-10-11`
- Category: `architecture`
- Source: [PRD §12.4](../product/prd-thai.md#124-api-contract), [DEC-0005](0005-go-dtos-as-api-contract.md), [Schema generation pilot](../architecture/schema-generation-pilot.md)

PAR-221 เพิ่มเส้นทาง Go HTTP DTO → JSON Schema Draft 2020-12 → standalone Ajv validator สำหรับ compatibility pilot ของ `TransactionDetailResponse` โดยยังไม่ย้าย production callers การตัดสินใจนี้เสนอวิธีเก็บ endpoint constraints และสร้าง runtime artifacts ซึ่งมีต้นทุนเปลี่ยนแปลงเมื่อย้าย guards ต่อไป เจ้าของยืนยันแนวทางนี้วันที่ 11 ตุลาคม 2026 ใน chat สำหรับ [PR #50](https://github.com/parinyadagon/finance-tracker/pull/50) โดยคงคำสั่งหยุดก่อน merge

ใช้ `invopop/jsonschema v0.14.0` reflect DTO จริงผ่าน build-only endpoint registry `For[T](name, refine)` ซึ่ง derive DTO symbol และ Go package จาก actual type Shape, JSON field names, embedded fields และ required มาจาก DTO เดิม; platform renderer derive pointer nullability แล้วเรียก overlay ใน Ledger HTTP contracts subpackage เฉพาะ Detail Production HTTP packages ไม่ import schema tooling และไม่มี JSONSchemaExtend method บน DTO Summary/filter ที่ใช้ struct ร่วมกันจึงไม่ได้รับ Detail constraints

ใช้ `Ajv 8.20.0` ผ่าน Ajv2020 ใน build tool เท่านั้น พร้อม `ajv-formats 3.0.1` ใน devDependency alias `schema-ajv-formats` เพื่อคง optional peer `ajv-formats 2.1.1` ของ form resolver เดิม Standalone output ใช้ ESM และฝัง custom code keyword `x-ecmascript-date-parse` เป็น `Number.isFinite(Date.parse(value))` โดยตรง พร้อม lexical pattern เดิม ไม่ใช้ standard `date-time` แทน acceptance เดิม ผล compiler ผ่าน strict mode โดยปิด coercion, defaults และ property removal

## ทางเลือกที่พิจารณา

| ทางเลือก | เหตุผล |
|---|---|
| Compile schema ใน runtime ครั้งเดียว | เพิ่ม compiler และ dynamic compilation ใน browser ซึ่ง production CSP ไม่อนุญาต |
| Standalone validator จาก build | เพิ่ม generated JS และ generation tooling แต่ browser/server import function เดียวกันโดยไม่ compile response schema |
| เขียน DTO หรือ response schema อีกชุดใน TypeScript | ทำให้ field shape มี source หลายแห่งและ drift ได้ |
| DTO schema hook | ใกล้ DTO แต่เพิ่ม schema dependency ให้ production HTTP package และเสี่ยงให้ type-level metadata ส่งต่อ endpoint constraints |
| Build-only endpoint overlay registry | เพิ่ม catalog/overlay แต่แยก boundary acceptance จาก wire shape และ derive TypeScript module ผ่าน exact tygo package mapping |
| ใส่ Detail constraints บน shared Summary fields | บีบ acceptance ของ Summary ที่ยังรับ opaque IDs, signed amounts และ safe-integer version |
| ใช้ standard `date-time` | เปลี่ยน calendar normalization และ lexical acceptance ของ guard เดิม ต้องตัดสินใจและแก้แยกใน [PAR-226](https://linear.app/parinyadagon/issue/PAR-226/contract-01-กำหนด-timestamp-acceptance-และแก-calendar-validation) |

## ผลที่ตามมา

- Go DTO ยังคงเป็น contract source ตาม DEC-0005; tygo `v0.2.21` outputs เดิมคง bytes และ wire DTO เดิมไม่เปลี่ยน
- Registry render ทุก root ด้วย fresh schema tree เรียงตาม artifact name; private Entry ผูก actual Go type กับ mandatory callback โดยไม่ให้ผู้เขียนกรอก DTO/package/TS module ซ้ำ
- Node emitter resolve exact Go package กับ tygo output แล้วตรวจ TypeScript AST ของ temporary emitted owner ว่ามี exported interface หรือ type alias ชื่อเดียวกับ DTO ก่อน emit validator/declaration การ register DTO ที่ tygo exclude จึง fail แม้ Frontend เปิด `skipLibCheck`
- Generated inventory รวม TypeScript, schemas, validator/declaration และ manifest โดยตรวจ generation ใน temporary tree ทั้ง local/CI เส้นทาง `check` ไม่เขียนทับ tracked outputs
- Custom date keyword ผูก acceptance กับ ECMAScript engine และไม่ใช่ portable calendar validation ต้องรักษา compatibility matrix ระหว่าง runtimes ที่รองรับก่อนย้าย production callers
- Build tool register และทดสอบ standard ajv-formats แยกจริง รวม standalone dependency integration; pilot output ปัจจุบันไม่มี imports/runtime helpers แต่ generator จะ fail หาก dependencies หรือ dynamic compilation หลุดเข้ามา
- Machine output ของ Ajv มี unused universal parameters/branch locals จึงยกเว้นเฉพาะ `@typescript-eslint/no-unused-vars` ใน `generated/validators/*.mjs` โดยคง import/runtime/deprecation checks ใช้ typed parser project แยกเพื่อวิเคราะห์ JS ที่มี declaration ข้างเคียง
- Regeneration เตรียม outputs ทั้งหมดก่อน publish แต่การเขียนหลายไฟล์ไม่ atomic; ไม่มี schema migration, production dual-validator หรือ approval ให้เปลี่ยน timestamp semantics จาก pilot นี้

ผลตรวจและสถานะหลักฐานรอบปัจจุบันอยู่ใน [Schema generation pilot](../architecture/schema-generation-pilot.md) ไม่ใช้ผลทดลองที่ยกเลิกก่อนหน้าเป็นหลักฐานการส่งมอบ เจ้าของยืนยัน DEC-0010 แล้ว; สถานะ accepted ไม่ใช่การอนุญาต merge หรือการตรวจรับ migration ผลรวมของ PAR-220
