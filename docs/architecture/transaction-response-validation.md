# Transaction response validation

[PAR-223](https://linear.app/parinyadagon/issue/PAR-223) ย้าย response guards ที่เหลือของ Transaction ไปใช้ standalone validators จาก Go DTO ตาม [DEC-0010](../decisions/0010-generated-schema-compatibility-pilot.md). ผู้ใช้ยังสร้าง อ่าน กรอง ลบ และ Undo ด้วยพฤติกรรมเดิม. ผู้ดูแลแก้ response shape ที่ Go DTO และ constraints ที่ build-only overlay แล้ว regenerate ผ่าน [pipeline เดิม](schema-generation-pilot.md).

## Inventory และเจ้าของ boundary

[Catalog](../../apps/backend/cmd/contractschema/registry.go) เพิ่มเก้า roots จาก actual DTO ใน [Ledger](../../apps/backend/internal/ledger/adapter/http/transaction_dto.go). [Overlays](../../apps/backend/internal/ledger/adapter/http/contracts/transaction_response_schema.go) ไม่เปลี่ยน wire fields, request validation, SQL หรือ state owner.

| Root | Callers และ policy ที่คงไว้ |
|---|---|
| `income-response`, `expense-response` | Browser create ใช้ predicate ตรง DTO. รับ opaque ID ที่ไม่ว่าง และ positive safe-integer version |
| `income-category`, `expense-category` | Browser และ Server readers ใช้ native array traversal. รับ empty list และ duplicate IDs ตาม baseline |
| `transaction-summary` | Recent readers จำกัด 20 รายการ. Summary รับ opaque IDs, signed decimal strings และ version ถึง `Number.MAX_SAFE_INTEGER` แยกจาก Detail |
| `transaction-page` | Browser และ Server list readers. Generated schema ตรวจ shape, nested Summary และ bounds. Boundary ตรวจ cardinality, exact `BigInt` total/offset, next-page consistency และ unique IDs |
| `transaction-filter-options` | Browser และ Server filter readers. Accounts รับ cash/bank/e_wallet ส่วน categories รับ income/expense แม้ใช้ Go option type เดียวกัน. Boundary ตรวจ unique IDs ภายในแต่ละกลุ่ม |
| `transaction-form-preferences` | Income และ Expense readers ทั้งสอง runtime. รับ `lastAccountId` เป็น null หรือ nonempty string และตรวจ category ID uniqueness ที่ boundary |
| `delete-transaction` | Delete ใน lifecycle ใช้ generated shape. Token เป็น canonical unpadded base64url 43 ตัว และ timestamps รับเฉพาะ UTC `Z`. คง requested-ID conflict check กับ safe three-field projection |

Public predicates อยู่ใน [Transaction contract](../../apps/frontend/features/transactions/api/contract.ts) และ [lifecycle](../../apps/frontend/features/transactions/api/lifecycle.ts). [Browser callers](../../apps/frontend/features/transactions/api/browser.ts) กับ [Server callers](../../apps/frontend/features/transactions/api/server.ts) ใช้ predicates ร่วมกัน. Handwritten field guards ที่ถูกแทนถูกลบแล้ว. Native traversal, uniqueness และ pagination relations ยังคงอยู่ใกล้ boundary เพราะ schema shape ทั่วไปไม่แทนกฎเหล่านี้.

Detail GET/PATCH/Undo และ `currentTransaction` คง [PAR-222 boundary](transaction-detail-validation.md). Account readers และ `currentAccount` คง [PAR-224 boundary](../product/account-schema-validation.md). Form schemas, mutation intent, retry lifetime และ safe error envelope ไม่เปลี่ยน. Auth/Platform migration อยู่ PAR-225.

## Nested fields และ JavaScript compatibility

Renderer ใช้ independent inline schema occurrence ต่อ field และเดิน actual nested Go types เพื่อ derive pointer nullability. Page จึงไม่สูญเสีย nullable Summary fields และ filter enums ของ accounts ไม่ปะปนกับ categories.

Legacy `Array.every` ข้าม sparse holes แต่ตรวจ inherited array indices. [Compiler](../../apps/frontend/tools/schema-pilot-compiler.mjs) ใช้ `x-ecmascript-array-every` สำหรับ nested collections เพื่อคง semantics นี้. Standalone output เก็บ length ก่อนวนและตรวจ index membership โดยไม่เปลี่ยน input. Required fields, invalid explicit undefined และ malformed nested items ยังคงถูกปฏิเสธ.

Timestamp ใช้ lexical pattern เดิมกับ finite `Date.parse`. Calendar normalization และ policy correction ยังคงติดตามแยกใน [PAR-226](https://linear.app/parinyadagon/issue/PAR-226). ไม่มีการใช้ Detail UUID, positive amount หรือ int32 version constraints กับ Summary. Additional fields ยังคงรับโดยไม่ strip หรือ coerce.

## การตรวจและหลักฐาน

[Fixtures](../../apps/frontend/tools/transaction-response-fixtures.mjs) ระบุ expected acceptance แยก JSON กับ direct JavaScript values. [Equivalence tests](../../apps/frontend/test/transaction-response-schema.test.ts) ตรวจ frozen original guards, provenance hashes และ input immutability. Baseline ถูกบันทึกก่อนแก้ production. [Production proof](../../apps/frontend/tools/transaction-response-proof.mjs) สร้าง temporary route เพื่อเทียบทั้ง browser กับ Next server ภายใต้ CSP เดิม แล้วลบ route และ rebuild ใน `finally`.

จาก repository root ใน Git Bash:

```bash
bash infra/app.sh generate-contracts
bash infra/app.sh check
```

จาก `apps/frontend`:

```bash
corepack pnpm exec vitest run test/transaction-response-schema.test.ts test/schema-pilot.test.ts test/contracts-generation.test.ts
node tools/transaction-response-proof.mjs
```

[Live regression](../../apps/frontend/test/e2e/transaction-response-schema.spec.ts) ต้อง opt-in `PAR223_E2E=1` และใช้ `E2E_BASE_URL=https://preview.finance-tracker.localhost:8443` เท่านั้น. ใช้ dedicated identity บน local PostgreSQL/HTTPS ที่แยกจากระบบอื่น. Scenario เรียก reusable Income, Expense, list และ lifecycle fixtures รวม idempotency/recovery/session reset.

Browser plugin ไม่พร้อมใช้งานใน session นี้ จึงใช้ Playwright workflow ที่ repository มีอยู่. Flow ที่ตรวจคือสร้าง Income/Expense, reload recent/preferences, ค้นหาและกรองรายการ, Delete/Undo และ recovery จน session reset กลับ Login. การตรวจหน้าและ screenshots ใช้ Chromium จริง ส่วน production proof ตรวจ console โดยแยก CSP rejection ที่ตั้งใจทดสอบออกจาก unexpected errors.

## ผลตรวจวันที่ 17 ตุลาคม 2026

| การตรวจ | ผลที่รันจริง |
|---|---|
| Baseline และ equivalence | บันทึก 950 cases ก่อนแก้ production. ชุดสุดท้าย 978 fixtures ผ่าน focused tests 1,116 ข้อ รวม Expense aliases, nested immutability และ Summary/Detail separation |
| Generator และ compiler | Focused Go สาม packages ผ่าน. Schema/compiler suite 454 tests และ generation suite 14 tests ผ่าน. Drift gate ยืนยัน 38 artifacts |
| Full local check | Git Bash `infra/app.sh check` พร้อม dedicated PostgreSQL test variables ผ่าน exit 0. Backend gates/vet/tests/builds, lint/typecheck, 175 static tests, 2,902 runtime/component tests และ production standalone build ผ่าน. Frontend ไม่มี fail/skip |
| Actual Next browser/server | 978 fixtures ต่อ runtime ไม่มี mismatch กับ baseline/expected. Chromium 153.0.8010.12 ไม่มี page/console errors. CSP เดิมบล็อก Function และ script ลบ temporary route พร้อม rebuild สำเร็จ |
| Live HTTPS regression | Dedicated Chromium scenario ผ่าน 1/1 โดยไม่ skip. Income/Expense create, idempotency/retry, recent/preferences, list/filter/URL/reload, Delete/Undo/conflict/recovery และ real logout ระหว่าง pending read ผ่าน. Live readers ทั้งแปด endpoints ผ่าน actual generated predicates |
| Source review | Reviewer แยกใช้ `gpt-6.1-sol high` โมเดลเดียวกันให้ PASS + NOTES. ตรวจเองเพิ่ม 1,472 mutations ไม่พบ baseline mismatch. Comment review ไม่มี actionable flags |
| เอกสาร | ตรวจเจ็ด Markdown files และ 448 relative target paths ไม่พบ target หาย. ไม่ใช่การตรวจ anchors ทั้งหมด |

Full check รอบแรกไม่ผ่าน readiness เพราะ local harness ยังไม่ได้ migrate public schema ของ database ใหม่. หลัง apply แปด migrations รันคำสั่งเดิมผ่าน โดยไม่แก้ product code หรือผ่อน tests. Initial failure log ยังคงอยู่ในหลักฐาน. Generation mutation probe รอบแรกเปลี่ยน existing pointer แล้วทำให้ isolated Go handlers compile ไม่ผ่าน จึงใช้ additional probe field เพื่อทดสอบ nullability โดยไม่แก้ production DTO.

หลักฐานรอบส่งตรวจและสถานะ attachment อยู่ใน [PAR-223](https://linear.app/parinyadagon/issue/PAR-223). Archive ใช้ชื่อ `par-223-validation-20261017.zip` พร้อม file mapping และ SHA-256. Logs, JSON reports และ screenshots อยู่ใน ignored local artifacts และ Linear ไม่อยู่ใน commit.

รอบนี้ไม่ได้รัน GitHub CI, Linux/race, Safari หรือ Firefox และไม่ได้ deploy. เจ้าของยังต้องตรวจรับ PAR-223 และผลรวม PAR-220. ส่งมอบเป็น local commit และหยุดก่อน push/PR ตามคำสั่ง.
