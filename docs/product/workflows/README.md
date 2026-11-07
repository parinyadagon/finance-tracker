# Finance Tracker Workflow Diagrams

ชุดเอกสารนี้แปลง workflow จาก [PRD ภาษาไทย](../prd-thai.md) เป็น Mermaid diagrams สำหรับใช้ร่วมกันระหว่าง Product และ Developer โดย `prd-thai.md` ยังคงเป็น source of truth หากข้อความใน diagram ขัดกับ PRD ให้ยึด PRD เป็นหลัก

## Actors และสัญลักษณ์

| Actor | ความหมาย |
|---|---|
| `User` | ผู้ใช้งานระบบผ่าน browser โดยเห็นเฉพาะข้อมูลที่ผูกกับ `user_id` ของตน |
| `Next.js Web` | UI, client-side validation และ thin API client |
| `Go API` | Authentication, authorization, validation และ domain rules |
| `PostgreSQL` | Source-of-truth transactions, auth state และ database transactions |
| `Background Job` | Cleanup, backup, retention และ operational tasks |

- `[Success]`, `[Warning]` และ `[Error]` เป็นข้อความกำกับ ไม่พึ่งสีเพียงอย่างเดียว
- กรอบ `BEGIN ... COMMIT/ROLLBACK` ใน sequence diagram คือ database transaction boundary
- `Lock account aggregate` หมายถึงการล็อกกลไกเดียวกันสำหรับทุก mutation ที่กระทบยอดบัญชี
- Requirement IDs ในแต่ละไฟล์อ้างถึงตาราง Functional requirements ใน PRD

## ข้อตกลงร่วมของ mutation diagrams

ใช้กฎจาก [PRD: Concurrency และ Validation](../prd-thai.md#810-การแก้ข้อมูลพร้อมกันหลายอุปกรณ์) และ [Database Design: Locking](../../database/database-design.md#transaction-locking-และ-consistency) ดังนี้:

- Authenticate และตรวจ DTO ก่อนเริ่ม transaction ได้ แต่ state-dependent validation ต้องใช้ fresh read หลังได้ locks ของ mutation นั้นแล้ว
- อ่าน IDs ก่อน lock เพื่อวางแผนได้เท่านั้น; Edit/Delete ต้องตรวจ transaction version และ account set ซ้ำหลัง lock ก่อนเขียน ห้ามใช้ state เก่าหรือเพิ่ม account lock ย้อนลำดับ
- สำหรับ reference ที่ Category lifecycle เปลี่ยนพร้อมกัน การตรวจ Category state และการใช้ reference ต้อง serialize กันภายใน transaction ตาม boundary ใน Database Design; account lock เพียงอย่างเดียวไม่ป้องกัน Category archive
- Create resource เริ่ม `version = 1`; Update/Archive/Unarchive ตรวจ version และเพิ่ม 1 แบบ atomic; Delete ตรวจ version ก่อนลบ ส่วน Undo ตรวจ capability และ current state แบบ atomic ตาม workflow 10
- `COMMIT → Success → refresh` เป็นเส้นทางสำเร็จเท่านั้น; failure ก่อน commit ต้อง ROLLBACK โดยไม่ตอบ success ส่วน network error อาจเกิดหลัง commit จึงยังไม่ทราบผลจนตรวจผลหรือ replay
- HTML ที่แยกเป็นแผงย่อยใช้ guard/transaction boundary ร่วมตามคำอธิบายเหนือแผง แผงที่แสดงเฉพาะ success หรือ claim-owner path ต้องระบุขอบเขตและทางออกเมื่อ failure ชัดเจน

## สารบัญ

| # | Workflow | Diagram หลัก | Styled Diagram |
|---:|---|---|---|
| 01 | [Overall Application Journey](01-overall-application-journey/README.md) | Flowchart | [เปิด HTML](01-overall-application-journey/diagram.html) |
| 02 | [Registration, Authentication และ Session](02-authentication-session/README.md) | Flowchart + Sequence | [User Flow](02-authentication-session/diagram.html) · [Registration](02-authentication-session/registration-session-creation-sequence.html) · [Login Rate-limit](02-authentication-session/login-rate-limit-sequence.html) · [Login Session](02-authentication-session/login-session-creation-sequence.html) · [Session Lifecycle](02-authentication-session/session-lifecycle-sequence.html) |
| 03 | [Password Change](03-password-change/README.md) | Settings Dialog flow + Atomic Sequence | [User Flow](03-password-change/diagram.html) · [Change Password](03-password-change/change-password-sequence.html) |
| 04 | [Onboarding](04-onboarding/README.md) | Flowchart | [เปิด HTML](04-onboarding/diagram.html) |
| 05 | [Account Lifecycle](05-account-lifecycle/README.md) | State + Edit/Archive/Delete/Unarchive flows | [Lifecycle](05-account-lifecycle/diagram.html) · [Decision Flow](05-account-lifecycle/account-decision-flow.html) |
| 06 | [Category Lifecycle](06-category-lifecycle/README.md) | State + Create/Edit/Archive/Delete/Unarchive flows; Backend [FT-19A](../ft-19a-validation.md), Settings UI/recovery [FT-19B](../ft-19b-validation.md) | [Lifecycle](06-category-lifecycle/diagram.html) · [Decision Flow](06-category-lifecycle/category-decision-flow.html) |
| 07 | [Create Income และ Expense](07-create-income-expense/README.md) | Flowchart + Sequence | [User Flow](07-create-income-expense/diagram.html) · [Idempotency](07-create-income-expense/create-idempotency-sequence.html) · [Commit/Refresh](07-create-income-expense/create-commit-refresh-sequence.html) |
| 08 | [Transfer](08-transfer/README.md) | Flowchart + Sequence | [User Flow](08-transfer/diagram.html) · [Atomicity](08-transfer/transfer-atomicity-sequence.html) |
| 09 | [Edit Transaction](09-edit-transaction/README.md) | Flowchart + Sequence | [User Flow](09-edit-transaction/diagram.html) · [Technical Sequence](09-edit-transaction/edit-transaction-sequence.html) |
| 10 | [Delete และ Undo](10-delete-undo/README.md) | State + Sequence | [Lifecycle](10-delete-undo/diagram.html) · [Delete](10-delete-undo/delete-sequence.html) · [Undo/Cleanup](10-delete-undo/undo-cleanup-sequence.html) |
| 11 | [Reconciliation](11-reconciliation/README.md) | Flowchart + Sequence; Backend FT-17A มี created/no-op snapshot และ reason-only API, UI ยังไม่ implement | [User Flow](11-reconciliation/diagram.html) · [Technical Sequence](11-reconciliation/reconciliation-sequence.html) |
| 12 | [Budget](12-budget/README.md) | Flowchart | [เปิด HTML](12-budget/diagram.html) |
| 13 | [Transaction List](13-transaction-list/README.md) | Flowchart | [เปิด HTML](13-transaction-list/diagram.html) |
| 14 | [Dashboard และ Reports](14-dashboard-reports/README.md) | Flowcharts | [Dashboard](14-dashboard-reports/dashboard-flow.html) · [Reports](14-dashboard-reports/reports-flow.html) |

## ลำดับการอ่านที่แนะนำ

1. เริ่มจาก 01 เพื่อเข้าใจเส้นทางทั้งหมด
2. อ่าน 02–06 สำหรับ access และ lifecycle ของข้อมูลอ้างอิง
3. อ่าน 07–11 สำหรับ ledger correctness
4. อ่าน 12–14 สำหรับ planning และ insights

รายละเอียดด้าน failure handling, concurrency และ production operations อยู่ใน [Architecture](../../architecture/README.md)

## ขอบเขต

- Diagrams อธิบายเฉพาะ MVP ที่ผู้ใช้ลงทะเบียนเองและข้อมูลแยกต่อผู้ใช้ โดยไม่มี Invite, role, shared workspace, import/export UI, bank connection, password recovery, MFA หรือ offline mode
- Settings theme เป็นการตั้งค่า UI ธรรมดาและแสดงเฉพาะใน overall journey
- ERD และ technical architecture ไม่อยู่ในชุด workflow นี้
