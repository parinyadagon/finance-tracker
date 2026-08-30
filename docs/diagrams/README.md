# Finance Tracker Workflow Diagrams

ชุดเอกสารนี้แปลง workflow จาก [PRD ภาษาไทย](../../PRD_THAI.md) เป็น Mermaid diagrams สำหรับใช้ร่วมกันระหว่าง Product และ Developer โดย `PRD_THAI.md` ยังคงเป็น source of truth หากข้อความใน diagram ขัดกับ PRD ให้ยึด PRD เป็นหลัก

## Actors และสัญลักษณ์

| Actor | ความหมาย |
|---|---|
| `User` | Owner ผู้ใช้งานระบบผ่าน browser หรือสั่ง owner CLI |
| `Next.js Web` | UI, client-side validation และ thin API client |
| `Go API` | Authentication, authorization, validation และ domain rules |
| `PostgreSQL` | Source-of-truth transactions, auth state และ database transactions |
| `Background Job` | Cleanup, backup, retention และ operational tasks |

- `[Success]`, `[Warning]` และ `[Error]` เป็นข้อความกำกับ ไม่พึ่งสีเพียงอย่างเดียว
- กรอบ `BEGIN ... COMMIT/ROLLBACK` ใน sequence diagram คือ database transaction boundary
- `Lock account aggregate` หมายถึงการล็อกกลไกเดียวกันสำหรับทุก mutation ที่กระทบยอดบัญชี
- Requirement IDs ในแต่ละไฟล์อ้างถึงตาราง Functional requirements ใน PRD

## สารบัญ

| # | Workflow | Diagram หลัก | Styled Diagram |
|---:|---|---|---|
| 01 | [Overall Application Journey](01-overall-application-journey/README.md) | Flowchart | [เปิด HTML](01-overall-application-journey/diagram.html) |
| 02 | [Authentication และ Session](02-authentication-session/README.md) | Flowchart + Sequence | [User Flow](02-authentication-session/diagram.html) · [Rate-limit](02-authentication-session/login-rate-limit-sequence.html) · [Session Creation](02-authentication-session/login-session-creation-sequence.html) · [Session Lifecycle](02-authentication-session/session-lifecycle-sequence.html) |
| 03 | [Password Change และ Reset](03-password-change-reset/README.md) | Flowchart + Sequence | [User Flow](03-password-change-reset/diagram.html) · [Change Password](03-password-change-reset/change-password-sequence.html) · [Reset Password](03-password-change-reset/reset-password-sequence.html) |
| 04 | [Onboarding](04-onboarding/README.md) | Flowchart | [เปิด HTML](04-onboarding/diagram.html) |
| 05 | [Account Lifecycle](05-account-lifecycle/README.md) | State + Flowchart | [Lifecycle](05-account-lifecycle/diagram.html) · [Decision Flow](05-account-lifecycle/account-decision-flow.html) |
| 06 | [Category Lifecycle](06-category-lifecycle/README.md) | State + Flowchart | [Lifecycle](06-category-lifecycle/diagram.html) · [Decision Flow](06-category-lifecycle/category-decision-flow.html) |
| 07 | [Create Income และ Expense](07-create-income-expense/README.md) | Flowchart + Sequence | [User Flow](07-create-income-expense/diagram.html) · [Idempotency](07-create-income-expense/create-idempotency-sequence.html) · [Commit/Refresh](07-create-income-expense/create-commit-refresh-sequence.html) |
| 08 | [Transfer](08-transfer/README.md) | Flowchart + Sequence | [User Flow](08-transfer/diagram.html) · [Atomicity](08-transfer/transfer-atomicity-sequence.html) |
| 09 | [Edit Transaction](09-edit-transaction/README.md) | Flowchart + Sequence | [User Flow](09-edit-transaction/diagram.html) · [Technical Sequence](09-edit-transaction/edit-transaction-sequence.html) |
| 10 | [Delete และ Undo](10-delete-undo/README.md) | State + Sequence | [Lifecycle](10-delete-undo/diagram.html) · [Delete](10-delete-undo/delete-sequence.html) · [Undo/Cleanup](10-delete-undo/undo-cleanup-sequence.html) |
| 11 | [Reconciliation](11-reconciliation/README.md) | Flowchart + Sequence | [User Flow](11-reconciliation/diagram.html) · [Technical Sequence](11-reconciliation/reconciliation-sequence.html) |
| 12 | [Budget](12-budget/README.md) | Flowchart | [เปิด HTML](12-budget/diagram.html) |
| 13 | [Transaction List](13-transaction-list/README.md) | Flowchart | [เปิด HTML](13-transaction-list/diagram.html) |
| 14 | [Dashboard และ Reports](14-dashboard-reports/README.md) | Flowcharts | [Dashboard](14-dashboard-reports/dashboard-flow.html) · [Reports](14-dashboard-reports/reports-flow.html) |
| 15 | [Idempotency และ Concurrency](15-idempotency-concurrency/README.md) | Sequence diagrams | [Retry](15-idempotency-concurrency/idempotency-retry-sequence.html) · [Conflict/Rollback](15-idempotency-concurrency/idempotency-conflict-rollback-sequence.html) · [Optimistic Locking](15-idempotency-concurrency/optimistic-locking-sequence.html) · [Lock Ordering](15-idempotency-concurrency/account-lock-ordering-sequence.html) |
| 16 | [Operations](16-operations/README.md) | Activity flowcharts | [Deployment/Health](16-operations/deployment-health-flow.html) · [Cleanup/Retention](16-operations/daily-cleanup-log-retention-flow.html) · [Backup/Restore](16-operations/backup-restore-flow.html) |

## ลำดับการอ่านที่แนะนำ

1. เริ่มจาก 01 เพื่อเข้าใจเส้นทางทั้งหมด
2. อ่าน 02–06 สำหรับ access และ lifecycle ของข้อมูลอ้างอิง
3. อ่าน 07–11 สำหรับ ledger correctness
4. อ่าน 12–14 สำหรับ planning และ insights
5. อ่าน 15–16 สำหรับ failure handling และ production operations

## ขอบเขต

- Diagrams อธิบายเฉพาะ MVP ไม่มี Invite, multi-user UI, import/export UI, bank connection, MFA หรือ offline mode
- Settings theme เป็นการตั้งค่า UI ธรรมดาและแสดงเฉพาะใน overall journey
- ERD และ deployment architecture ไม่อยู่ในชุด workflow นี้
