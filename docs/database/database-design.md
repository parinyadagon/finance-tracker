# Database Design: MVP v1

FT-19A ใช้ columns/index ของ `categories` เดิมสำหรับ lifecycle โดยไม่เพิ่ม migration [PostgreSQL adapter](../../apps/backend/internal/ledger/adapter/postgres/category_lifecycle_repository.go) ใช้ READ COMMITTED; Create/Edit/Unarchive และ default preparation ล็อก name-admission partition `owner + immutable type` ก่อน Category row lock แล้วอ่าน target/version ใหม่ Archive/Delete ล็อกเฉพาะ target จึงไม่มี Category → name/Account/Transaction edge ส่วน financial writers คง Account IDs → Category IDs → Transaction ตามเดิม

Save/Delete ใช้ `user_id + id + expected version` และตรวจ affected row การลบตรวจ permanent `first_used_at` กับ retained Transaction references รวม soft-deleted โดยไม่ล็อก Transaction rows จึงไม่สลับลำดับ financial locks Unique partial index และ ownership foreign keys เป็น safety net การย้ายหมวด, soft delete และ physical cleanup ไม่ล้าง marker และการใช้ครั้งแรกไม่เพิ่ม lifecycle version Runtime grants แยก UPDATE เฉพาะ lifecycle columns/marker และ DELETE; ไม่อนุญาต immutable columns หรือ table-wide UPDATE รายหลักฐานอยู่ใน [FT-19A validation](../product/ft-19a-validation.md) default preparation ตรวจ protected Other ทั้งสอง type หลัง sorted name fences และไม่ seed ซ้ำเมื่อเตรียมแล้ว จึงคง ordinary rename/delete ก่อนบัญชีแรก ส่วน Budget Item reference admission ต้องตรวจเมื่อ FT-21–22 implement จริง


เอกสารนี้ออกแบบ logical และ physical data model เป้าหมายของ Finance Tracker จาก Aggregate และ business rules ที่ยืนยันแล้ว โดย [PRD ภาษาไทย](../product/prd-thai.md) ยังคงเป็น source of truth ของพฤติกรรมผลิตภัณฑ์ และ [Backend Architecture](../architecture/backend-architecture.md) เป็น source ของ Bounded Context, Aggregate และ transaction boundaries

ปัจจุบัน [SQL migrations](../../apps/backend/migrations/) versions 1–3 เป็น source of truth ของ Auth physical schema, version 4 ของ `accounts`/`categories`, version 5 ของ `transactions`, version 6 ของ `idempotency_records` และ version 7 ของ Transaction list indexes และ version 8 ของ Undo lookup index ที่ implement แล้ว Budget tables ยังเป็น design baseline ส่วนการมี Transaction schema/Income Domain foundation ใน FT-10A ไม่ได้หมายความว่ามี create use case/API/UI หรือ atomic idempotency/account-lock protocol แล้ว

FT-10B–C เพิ่ม create Income use case/atomic idempotency/account locks, HTTP API และ read views ที่ใช้ schema เดิมแล้ว; ขอบเขต implementation ปัจจุบันอยู่ใน [Backend README](../../apps/backend/README.md#income-http-และ-read-views-ขั้นต่ำ-ft-10c) ส่วน Income UI อยู่ FT-10D

## เป้าหมายและขอบเขต

- รองรับ Public Sign Up และ session และข้อมูล Finance Tracking ที่แยกต่อ `user_id`
- รักษา Ledger Accuracy สำหรับ Income, Expense, Transfer, Adjustment, soft-delete และ Undo
- บังคับ ownership, shape และ uniqueness ที่ฐานข้อมูลตรวจได้โดยไม่ย้าย business behavior ออกจาก Domain/Application
- เก็บเฉพาะ source-of-truth state โดยไม่เก็บ mutable balance หรือ Actual Budget Usage ซ้ำ
- รองรับ optimistic concurrency, idempotency และ deterministic account locking ตาม PRD

ส่วนที่ implement เลือก Goose สำหรับ forward-only embedded migrations พร้อม PostgreSQL sliding-window enforcement, HMAC secret validation สำหรับ rate-limit attempts และ Auth adapters ที่ใช้ `READ COMMITTED`: Sign Up commit User/Session/event/outcome, Login rotate Session พร้อม event/outcomes, Logout ลบ Session พร้อม event และ Change Password อัปเดต hash พร้อมยกเลิกทุก Session แบบ atomic โดยใช้ schema versions 1–3 Version 4 เพิ่ม Ledger schema/domain foundation และมี Onboarding HTTP API, Ledger application/PostgreSQL repository สำหรับ default categories, บัญชีแรก, การเพิ่ม/แก้บัญชีและ active-account query แล้ว และ FT-18A เพิ่ม archive/unarchive/delete API พร้อม management reads แล้ว ส่วน Login กำหนดค่าเริ่มต้น 20 ครั้งต่อ IP และ 5 ครั้งต่อบัญชีภายใน 15 นาที ส่วน hosting provider และ logging backend ยังไม่ได้กำหนด

## Aggregate กับ Persistence Model

Aggregate ไม่เท่ากับ table เสมอไป ตารางเป็นรายละเอียดของ PostgreSQL adapter และต้องไม่รั่วเข้า Domain model

| Bounded Context | Aggregate หรือหน้าที่ | ตารางหลัก | หมายเหตุ |
|---|---|---|---|
| Authentication | `User` | `users` | `sessions` และ `security_events` เป็น authentication support state ไม่ใช่ Finance aggregates |
| Ledger | `FinancialAccount` | `accounts` | ไม่มี `current_balance`; balance คำนวณจาก Opening Balance และ Transactions |
| Ledger | `Category` | `categories` | เก็บ lifecycle และสถานะหมวดระบบ |
| Ledger | `Transaction` | `transactions` | Income, Expense, Transfer และ Adjustment ใช้หนึ่ง table และหนึ่ง Transaction ID |
| Budgeting | `MonthlyBudget` | `budgets`, `budget_items` | `budget_items` เป็น child records ของ MonthlyBudget ไม่ใช่ aggregate root |
| Reporting & Insights | Read models | ไม่มี write table ใน MVP | อ่าน Ledger/Budgeting แบบ read-only ตามข้อยกเว้นใน Backend Architecture |
| Platform | Idempotency | `idempotency_records` | commit หรือ rollback พร้อม business mutation |

ดูความสัมพันธ์ระดับ entity ใน [Aggregate Persistence ERD](erd/aggregate-persistence-erd.html)

## Schema Conventions

### Identifiers และชื่อ

- ใช้ชื่อ table และ column แบบ `snake_case`
- Design baseline ใช้ `UUID` ที่ application สร้างสำหรับ aggregate IDs เพื่อไม่เปิดเผยลำดับ record และให้สร้าง ID ก่อน persist ได้ โดยยังไม่ผูกกับ UUID library ใด
- Foreign key ที่อาจถูกส่งผ่าน API อ้าง aggregate ด้วย ID เท่านั้น ไม่ reconstitute aggregate อื่นเป็น child object
- เก็บค่าที่แสดง (`name`, `email`) แยกจาก comparison key (`name_normalized`, `email_normalized`) เพื่อบังคับ uniqueness หลัง trim, Unicode NFC และ case-insensitive normalization อย่างสม่ำเสมอ
- Application เป็นผู้สร้าง normalized key; unique indexes เป็น safety net ฝั่งฐานข้อมูล

### จำนวนเงินและเวลา

- จำนวนเงินเก็บเป็นจำนวนสตางค์ชนิด `BIGINT`; Transaction และ Budget Item อยู่ในช่วง `1` ถึง `99999999999999`
- `opening_balance_minor` เป็น signed `BIGINT` เพราะ balance ติดลบเป็นข้อมูลที่ valid และ Opening Balance ไม่ใช่ Income
- ห้ามมี floating-point column ในเส้นทางคำนวณเงิน
- Instant ใช้ `TIMESTAMPTZ` และ normalize เป็น UTC
- `tracking_start_date` และ `budgets.month` ใช้ `DATE`; `month` ต้องเป็นวันแรกของเดือน
- การตีความวันและเดือนของผลิตภัณฑ์ใช้ Asia/Bangkok ใน application/query layer

### Mutable state

- Aggregate ที่แก้ไขได้ใช้ `version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)`
- Update/Delete ใช้เงื่อนไข `WHERE id = ? AND user_id = ? AND version = ?` และเพิ่ม `version = version + 1` ใน statement เดียว
- `created_at` และ `updated_at` เป็น database timestamps; Domain ใช้ Clock port เมื่อเวลาเป็นส่วนของ business decision
- ใช้ discriminator ชนิด `TEXT` พร้อม `CHECK` แทน PostgreSQL enum ใน MVP เพื่อลด migration coupling เมื่อเพิ่มค่าภายหลัง

## Table Design

### `users`

เป็น identity owner ของ Authentication Context; Context การเงินรู้จักเฉพาะ `user_id`

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key |
| `username` | `VARCHAR(30)` | ไม่ได้ | ค่า lowercase ตาม AUTH-11 |
| `email` | `TEXT` | ไม่ได้ | ค่าที่ trim/NFC แล้วสำหรับแสดงผล |
| `email_normalized` | `TEXT` | ไม่ได้ | comparison key สำหรับ login และ uniqueness |
| `password_hash` | `TEXT` | ไม่ได้ | Argon2id encoded hash; ห้ามเก็บ password |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาสร้างผู้ใช้ |

Constraints และ indexes:

- Primary key: `(id)`
- Unique: `(username)` และ `(email_normalized)`
- `username = lower(username)` และตรงกับ `[a-z][a-z0-9_]{2,29}`
- `username NOT IN ('admin', 'root', 'support', 'api')`; application ยังเป็นผู้ดูแล reserved-name set ทั้งหมด
- `email`, `email_normalized` ต้องไม่ว่าง และ `email_normalized` ต้องไม่มีช่องว่างหัวท้าย
- ไม่มี email verification, password reset หรือ recovery token columns/tables ใน MVP

### `sessions`

เป็น server-side session state และเก็บเฉพาะ hash ของ token

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `token_hash` | `BYTEA` | ไม่ได้ | Primary key; SHA-256 ขนาด 32 bytes |
| `user_id` | `UUID` | ไม่ได้ | เจ้าของ session |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | จุดเริ่ม absolute lifetime |
| `last_seen_at` | `TIMESTAMPTZ` | ไม่ได้ | ใช้ตรวจ idle timeout |
| `expires_at` | `TIMESTAMPTZ` | ไม่ได้ | absolute expiry ไม่เกิน 30 วัน |

Constraints และ indexes:

- Foreign key: `user_id -> users.id` แบบ `ON DELETE RESTRICT`
- `octet_length(token_hash) = 32`
- `created_at <= last_seen_at AND last_seen_at <= expires_at`
- Index `(user_id)` สำหรับ Logout ทุก session หลังเปลี่ยน password
- Index `(expires_at)` สำหรับ background cleanup
- Logout และ password change ลบ session rows ใน transaction; expired row ใช้ต่อไม่ได้แม้ยังรอ cleanup

### `security_events`

เป็น append-only authentication support state สำหรับเหตุการณ์ Sign Up, Login, Logout, rate limit และ password change ตาม AUTH-13 ไม่ใช่ Domain aggregate และไม่เก็บ finance payload

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key |
| `user_id` | `UUID` | ได้ | ผู้ใช้ที่เกี่ยวข้องเมื่อระบุได้โดยไม่เปิดเผย account existence |
| `event_type` | `TEXT` | ไม่ได้ | ชนิดเหตุการณ์จาก application allowlist |
| `outcome` | `TEXT` | ไม่ได้ | `success`, `failure` หรือ `rate_limited` |
| `request_id` | `TEXT` | ไม่ได้ | ใช้เชื่อมกับ operational logs |
| `metadata` | `JSONB` | ไม่ได้ | allowlisted non-sensitive metadata เท่านั้น |
| `occurred_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาเกิดเหตุการณ์ |

Constraints และ indexes:

- Foreign key `user_id -> users.id` แบบ `ON DELETE RESTRICT` เมื่อ `user_id` ไม่เป็น `NULL`
- `event_type IN ('signup', 'login', 'logout', 'password_change')`
- `outcome IN ('success', 'failure', 'rate_limited')`
- Index `(user_id, occurred_at DESC)` สำหรับเหตุการณ์ที่ผูกกับผู้ใช้
- Index `(occurred_at)` สำหรับ retention cleanup
- ห้ามเก็บ password/password hash, raw identifier, session/undo token, cookie, IP ที่ไม่ได้ผ่าน privacy policy หรือ finance payload ใน `metadata`
- Sign Up success และ password change เขียน security event ใน transaction เดียวกับ User/Session mutation ตาม workflows; failure events เขียนแยกหลัง transaction ที่ล้มเหลวโดยไม่บันทึก credentials

### `auth_rate_limit_attempts`

เป็น PostgreSQL adapter state สำหรับเก็บ attempt ที่ FT-04 ใช้บังคับ sliding window ไม่ใช่ Domain aggregate

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key |
| `scope` | `TEXT` | ไม่ได้ | `signup_ip`, `login_ip` หรือ `login_account` |
| `key_hash` | `BYTEA` | ไม่ได้ | hash ขนาด 32 bytes; ห้ามเก็บ raw IP/identifier |
| `outcome` | `TEXT` | ไม่ได้ | `pending`, `success` หรือ `failure` |
| `request_id` | `TEXT` | ไม่ได้ | เชื่อม attempt กับ operational log โดยไม่เก็บ credential |
| `attempted_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลา attempt |
| `expires_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาที่ cleanup ได้ |

Constraints และ indexes:

- `octet_length(key_hash) = 32` และ `expires_at > attempted_at`
- Index `(scope, key_hash, attempted_at DESC)` สำหรับ window lookup
- Index `(expires_at)` สำหรับ cleanup
- ตารางไม่มี raw IP, raw email/username หรือ threshold/HMAC configuration
- Application สร้าง `key_hash` ด้วย HMAC-SHA-256 จาก `scope + NUL + canonical key`; PostgreSQL ไม่ได้รับ raw IP/account identifier
- การจอง serialize ต่อ `scope + key_hash` ด้วย transaction advisory lock แล้วใช้ `statement_timestamp()` เดียวกันนับ active rows และ insert `pending`
- Login scopes นับ `pending`/`failure`; Sign Up IP นับ `pending`/`success`/`failure` Request ที่เต็มไม่สร้าง row และได้ `RetryAfter` จาก `MIN(expires_at)`

### `accounts`

เก็บ persistence state ของ `FinancialAccount` Aggregate

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key |
| `user_id` | `UUID` | ไม่ได้ | เจ้าของบัญชีการเงิน |
| `name` | `TEXT` | ไม่ได้ | ชื่อสำหรับแสดงผล |
| `name_normalized` | `TEXT` | ไม่ได้ | comparison key ภายใน active accounts ของผู้ใช้ |
| `type` | `TEXT` | ไม่ได้ | `cash`, `bank` หรือ `e_wallet` |
| `opening_balance_minor` | `BIGINT` | ไม่ได้ | Opening Balance ในหน่วยสตางค์ |
| `tracking_start_date` | `DATE` | ไม่ได้ | วันแรกที่ยอมรับ Transaction |
| `first_used_at` | `TIMESTAMPTZ` | ได้ | เวลาที่บัญชีถูก Transaction อ้างครั้งแรก; ตั้งครั้งเดียว |
| `archived_at` | `TIMESTAMPTZ` | ได้ | `NULL` หมายถึง active |
| `version` | `INTEGER` | ไม่ได้ | Optimistic concurrency version |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาสร้าง |
| `updated_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาแก้ล่าสุด |

Constraints และ indexes:

- Foreign key: `user_id -> users.id` แบบ `ON DELETE RESTRICT`
- Unique key `(user_id, id)` สำหรับ composite ownership foreign keys
- Partial unique index `(user_id, name_normalized) WHERE archived_at IS NULL`
- `type IN ('cash', 'bank', 'e_wallet')`
- `char_length(name) BETWEEN 1 AND 80`
- `version >= 1`
- ไม่มี `current_balance` column ตาม [DEC-0003](../decisions/0003-ledger-derived-balances.md)

`first_used_at` เป็น persistence mechanism สำหรับกฎ “เคยมีธุรกรรมแล้ว” โดยตั้ง atomically เมื่อ Transaction แรกที่อ้างบัญชี commit และไม่ล้างเมื่อ Transaction ถูก soft-delete หรือ hard-delete วิธีนี้ทำให้การ purge หลัง Undo ไม่เปิดช่องให้แก้ Opening Balance/Tracking Start Date หรือลบบัญชีที่เคยมีประวัติ

### `categories`

เก็บ persistence state ของ `Category` Aggregate

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key |
| `user_id` | `UUID` | ไม่ได้ | เจ้าของหมวด |
| `type` | `TEXT` | ไม่ได้ | `income` หรือ `expense` |
| `name` | `TEXT` | ไม่ได้ | ชื่อสำหรับแสดงผล |
| `name_normalized` | `TEXT` | ไม่ได้ | comparison key ภายในประเภทเดียวกัน |
| `color` | `TEXT` | ไม่ได้ | ค่าจากรูปแบบสีที่ application รองรับ |
| `icon` | `TEXT` | ไม่ได้ | key จาก application allowlist |
| `is_system_default` | `BOOLEAN` | ไม่ได้ | ระบุหมวดที่ระบบสร้างให้ผู้ใช้ |
| `first_used_at` | `TIMESTAMPTZ` | ได้ | เวลาที่ถูก Income/Expense อ้างครั้งแรก; ตั้งครั้งเดียว |
| `archived_at` | `TIMESTAMPTZ` | ได้ | `NULL` หมายถึง active |
| `version` | `INTEGER` | ไม่ได้ | Optimistic concurrency version |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาสร้าง |
| `updated_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาแก้ล่าสุด |

Constraints และ indexes:

- Foreign key: `user_id -> users.id` แบบ `ON DELETE RESTRICT`
- Unique keys `(user_id, id)` และ `(user_id, id, type)` สำหรับ ownership/type foreign keys
- Partial unique index `(user_id, type, name_normalized) WHERE archived_at IS NULL`
- `type IN ('income', 'expense')`
- `char_length(name) BETWEEN 1 AND 50`
- `version >= 1`

กฎหมวดระบบ `อื่น ๆ` ที่ห้ามเปลี่ยนชื่อ, archive และ delete เป็น Domain/Application invariant เพราะต้องเปรียบเทียบ state เดิมกับคำสั่ง ไม่ใช้ database trigger ส่วนฐานข้อมูลยังบังคับ active-name uniqueness และ foreign-key safety

`first_used_at` ใช้เหตุผลเดียวกับ `accounts.first_used_at`: การ purge Transaction ต้องไม่ทำให้หมวดที่เคยใช้แล้วกลับมาลบถาวรได้

### `transactions`

หนึ่ง row แทน `Transaction` Aggregate หนึ่งรายการ รวม Transfer เป็น logical transaction เดียว

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key และคงเดิมเมื่อเปลี่ยน type |
| `user_id` | `UUID` | ไม่ได้ | เจ้าของ Transaction |
| `type` | `TEXT` | ไม่ได้ | `income`, `expense`, `transfer` หรือ `adjustment` |
| `amount_minor` | `BIGINT` | ไม่ได้ | จำนวนบวกในหน่วยสตางค์ |
| `source_account_id` | `UUID` | ได้ | บัญชีที่เงินออก |
| `destination_account_id` | `UUID` | ได้ | บัญชีที่เงินเข้า |
| `category_id` | `UUID` | ได้ | Income/Expense category เท่านั้น |
| `note` | `TEXT` | ได้ | Adjustment ต้องไม่ว่าง |
| `occurred_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาเกิดรายการ |
| `deleted_at` | `TIMESTAMPTZ` | ได้ | เวลาเริ่ม soft-delete |
| `undo_expires_at` | `TIMESTAMPTZ` | ได้ | เวลาสิ้นสุดช่วง Undo |
| `undo_token_hash` | `BYTEA` | ได้ | SHA-256 hash; ห้ามเก็บ raw Undo token |
| `version` | `INTEGER` | ไม่ได้ | Optimistic concurrency version |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาสร้าง |
| `updated_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาแก้ล่าสุด |

Ownership foreign keys ใช้คู่ `(user_id, referenced_id)`:

- `user_id -> users.id` แบบ `ON DELETE RESTRICT`
- `(user_id, source_account_id) -> accounts(user_id, id)` แบบ `ON DELETE RESTRICT`
- `(user_id, destination_account_id) -> accounts(user_id, id)` แบบ `ON DELETE RESTRICT`
- `(user_id, category_id, type) -> categories(user_id, id, type)` แบบ `ON DELETE RESTRICT`

Foreign key ชุดสุดท้ายทำให้ Income อ้างได้เฉพาะ Income Category และ Expense อ้างได้เฉพาะ Expense Category โดย Transfer/Adjustment มี `category_id = NULL`

Transaction shape constraints:

| Type | Source account | Destination account | Category | Note |
|---|---|---|---|---|
| `income` | ต้องเป็น `NULL` | ต้องมี | ต้องมี Income Category | optional |
| `expense` | ต้องมี | ต้องเป็น `NULL` | ต้องมี Expense Category | optional |
| `transfer` | ต้องมี | ต้องมีและต่างจาก Source | ต้องเป็น `NULL` | optional |
| `adjustment` บวก | ต้องเป็น `NULL` | ต้องมี | ต้องเป็น `NULL` | บังคับหลัง trim |
| `adjustment` ลบ | ต้องมี | ต้องเป็น `NULL` | ต้องเป็น `NULL` | บังคับหลัง trim |

Constraints เพิ่มเติม:

- `amount_minor BETWEEN 1 AND 99999999999999`
- `char_length(note) <= 500` และ empty-after-trim เก็บเป็น `NULL` ยกเว้น Adjustment
- `octet_length(undo_token_hash) = 32` เมื่อมีค่า
- Active row ต้องมี `deleted_at`, `undo_expires_at`, `undo_token_hash` เป็น `NULL` ทั้งหมด
- Soft-deleted row ต้องมีทั้งสามค่าและ `undo_expires_at > deleted_at`
- `version >= 1`

`occurred_at` เทียบ Tracking Start Date, server-clock tolerance, archived-reference rules และข้อห้ามเปลี่ยนเข้า/ออก Adjustment เป็น Domain/Application invariants ที่ตรวจหลังล็อก Accounts ที่ได้รับผล ไม่ใช้ trigger

### `budgets`

เป็น Aggregate Root ของ `MonthlyBudget`

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `id` | `UUID` | ไม่ได้ | Primary key |
| `user_id` | `UUID` | ไม่ได้ | เจ้าของงบ |
| `month` | `DATE` | ไม่ได้ | วันแรกของเดือนปฏิทิน |
| `version` | `INTEGER` | ไม่ได้ | Optimistic concurrency ของทั้ง Aggregate |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาสร้าง |
| `updated_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาแก้ล่าสุด รวมการแก้ย้อนหลัง |

Constraints และ indexes:

- Foreign key: `user_id -> users.id` แบบ `ON DELETE RESTRICT`
- Unique keys `(user_id, month)` และ `(user_id, id)`
- `month = date_trunc('month', month)::date`
- `version >= 1`
- ไม่มี Actual Budget Usage column; usage คำนวณจาก Expense Transactions ที่ยังมีผล

### `budget_items`

เป็น child records ภายใน `MonthlyBudget` และไม่มี ID/lifecycle อิสระ

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `user_id` | `UUID` | ไม่ได้ | ownership guard ที่ซ้ำอย่างตั้งใจ |
| `budget_id` | `UUID` | ไม่ได้ | เจ้าของ Aggregate |
| `category_id` | `UUID` | ไม่ได้ | Expense Category ที่ตั้งวงเงิน |
| `limit_minor` | `BIGINT` | ไม่ได้ | วงเงินในหน่วยสตางค์ |
| `updated_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาแก้รายการงบ |

Constraints และ indexes:

- Primary key `(budget_id, category_id)`
- `(user_id, budget_id) -> budgets(user_id, id)` แบบ `ON DELETE CASCADE` เพราะ Budget Item อยู่ภายใน Aggregate
- `(user_id, category_id) -> categories(user_id, id)` แบบ `ON DELETE RESTRICT`
- `limit_minor BETWEEN 1 AND 99999999999999`
- Application ตรวจว่า Category เป็น `expense` และ active เมื่อเพิ่ม/คัดลอก Budget Item
- การแก้ Budget Items ใด ๆ ต้องเพิ่ม `budgets.version` และ `budgets.updated_at` ใน transaction เดียวกัน

### `idempotency_records`

เป็น Platform support table ไม่ใช่ Domain aggregate

| Column | PostgreSQL type | Null | หน้าที่ |
|---|---|---:|---|
| `user_id` | `UUID` | ไม่ได้ | ส่วนหนึ่งของ scope |
| `operation` | `TEXT` | ไม่ได้ | ชื่อ create/reconciliation operation ที่เสถียร |
| `idempotency_key` | `VARCHAR(128)` | ไม่ได้ | key จาก client; ห้าม log |
| `request_hash` | `BYTEA` | ไม่ได้ | hash ของ canonical payload |
| `resource_id` | `UUID` | ได้ | Transaction ที่สร้างเมื่อมี |
| `response_metadata` | `JSONB` | ไม่ได้ | allowlisted metadata ขั้นต่ำสำหรับ replay |
| `created_at` | `TIMESTAMPTZ` | ไม่ได้ | เวลาเริ่มเก็บ record |
| `expires_at` | `TIMESTAMPTZ` | ไม่ได้ | เก็บอย่างน้อย 24 ชั่วโมง |

Constraints และ indexes:

- Primary key `(user_id, operation, idempotency_key)`
- Foreign key `user_id -> users.id` แบบ `ON DELETE RESTRICT`
- `octet_length(request_hash) = 32`
- `char_length(idempotency_key) BETWEEN 16 AND 128` และตรงกับ `[A-Za-z0-9._~:-]+`
- Index `(expires_at)` สำหรับ background cleanup
- `response_metadata` ห้ามเก็บ raw session/undo token และเก็บเฉพาะข้อมูลที่จำเป็นต่อการ replay

Application service ต้องใช้ atomic claim protocol แทนการ `SELECT` แล้วค่อย `INSERT`:

1. ตรวจ request และคำนวณ canonical request hash ก่อนเปิด transaction จากนั้นเริ่ม transaction ด้วย `READ COMMITTED`
2. ก่อนล็อก Account ให้จอง scope ด้วย `INSERT ... ON CONFLICT DO NOTHING RETURNING` โดยใส่ `request_hash`, `response_metadata = '{}'` และ `resource_id = NULL`
3. ถ้า insert สำเร็จ request นี้เป็นเจ้าของ claim จึงล็อก Accounts, ทำ business mutation แล้วเติม `resource_id` และ `response_metadata` ก่อน commit
4. ถ้า insert ไม่สำเร็จเพราะ request อื่นถือหรือ commit key เดียวกัน ให้ statement รอ transaction ที่ชน unique scope จบ แล้วออก `SELECT` statement ใหม่เพื่ออ่าน committed record; จากนั้นปิด read-only transaction ก่อนตอบ โดย hash ตรงกันให้ replay ส่วน hash ต่างกันให้ `409 IDEMPOTENCY_CONFLICT` โดยไม่ล็อก Account หรือทำ business mutation
5. ถ้าเจ้าของ claim rollback ทั้ง idempotency record และ business mutation ต้องหายไปพร้อมกัน ทำให้ request ที่รอสามารถได้ claim และดำเนินการต่อ

ไม่ต้องมี `in_progress` state ใน MVP เพราะ record ที่ยังไม่ commit มองไม่เห็นจาก transaction อื่น เมื่อ record มองเห็นได้ replay metadata จึงสมบูรณ์แล้ว การมี unique key ไม่แทน account locks, request-hash comparison หรือ rollback behavior

Protocol นี้อาศัยพฤติกรรมของ PostgreSQL ที่ `READ COMMITTED` ใช้ snapshot ใหม่ต่อ statement และ `INSERT ... ON CONFLICT DO NOTHING` อาจรอ transaction ที่ยังไม่ปรากฏใน snapshot ตาม [PostgreSQL Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html)

## Ownership และ Referential Integrity

ทุก finance table มี `user_id` โดยตรงเพื่อให้ query เริ่มด้วย ownership predicate เสมอ แม้บางความสัมพันธ์จะอนุมานเจ้าของผ่าน parent ได้

หลักการบังคับใช้:

1. API รับ authenticated `UserID` จาก Authentication เท่านั้นและไม่เชื่อ `user_id` จาก request
2. Repository/query ทุกตัวใช้ `WHERE user_id = ?`
3. Aggregate tables มี alternate unique key `(user_id, id)`
4. Cross-aggregate foreign keys ส่ง `user_id` ร่วมกับ referenced ID เพื่อให้ฐานข้อมูลปฏิเสธ reference ข้ามผู้ใช้
5. PostgreSQL integration tests ต้องสร้างผู้ใช้สองคนและพิสูจน์ทั้ง read isolation กับ write rejection

MVP ไม่พึ่ง Row-Level Security เป็น correctness layer หลัก การเพิ่ม RLS ภายหลังทำได้เป็น defense in depth แต่ไม่แทน application authorization และ composite ownership constraints

## Lifecycle และ Delete Policy

| Relationship | Referential action | เหตุผล |
|---|---|---|
| User -> Session/Security Event/Finance/Idempotency | `RESTRICT` | การลบ User อยู่นอก MVP; ป้องกัน accidental data loss |
| Account/Category -> Transaction | `RESTRICT` | รักษา referential integrity ของ Ledger และประวัติที่ยังอยู่ |
| Category -> Budget Item | `RESTRICT` | ไม่ลบวงเงินย้อนหลังโดยเงียบ; application ต้องนำ item ออกจาก MonthlyBudget ก่อน |
| Monthly Budget -> Budget Item | `CASCADE` | Budget Item เป็น child ของ Aggregate และไม่มี lifecycle แยก |

- Account/Category ที่ `first_used_at IS NOT NULL` ใช้ Archive เท่านั้น
- Account/Category ที่ไม่เคยมี Transaction ยังต้องไม่มี reference อื่นก่อน hard-delete; foreign keys เป็น safety net
- Transaction soft-delete ยังคง row และ Undo metadata จน `undo_expires_at`
- Cleanup hard-delete Transaction ที่พ้นช่วง Undo; `accounts.first_used_at` และ `categories.first_used_at` ไม่ถูกย้อนกลับ
- Undo request ที่ผ่าน request validation แต่ lookup ด้วย `user_id + undo_token_hash` แล้วไม่พบ Transaction ที่ยัง Undo ได้ ต้องตอบ `410 UNDO_EXPIRED` ทั้งกรณีหมดอายุ, ถูก Undo ไปแล้ว, ถูก cleanup แล้ว, token ไม่รู้จัก หรือเป็น token ของ User อื่น โดยไม่เก็บ tombstone และไม่เปิดเผยว่า token เคยมีอยู่หรือไม่
- Archive ไม่เปลี่ยน balance และไม่เปลี่ยน historical references

## Transaction, Locking และ Consistency

Ledger application service เป็นผู้เปิด transaction และจัดลำดับงาน ไม่ให้ PostgreSQL adapter ตัดสิน business flow เอง Ledger write transactions ที่ใช้ Account lock กำหนด isolation level เป็น `READ COMMITTED`; ห้ามอาศัยค่า default ของ connection โดยไม่ตรวจ configuration

| Use case | Rows ที่ล็อก/ตรวจ | Atomic writes |
|---|---|---|
| Prepare Categories/Create First Account | Transaction-scoped advisory lock ต่อ `user_id` และ account existence | Default categories กับบัญชีแรก; retry ไม่ reset category customization และ concurrent completion สำเร็จได้ครั้งเดียว |
| Update Account (มี implementation แล้ว) | Target Account ของเจ้าของที่ยัง active โดย `FOR UPDATE` | ตรวจ `first_used_at`/version ก่อนเขียน, เพิ่ม version หนึ่งครั้ง และใช้ active-name uniqueness; ไม่ต้องตรวจ last-active-account เพราะไม่มีการเปลี่ยน active count |
| Create Account (มี implementation แล้ว) | Transaction-scoped advisory lock ต่อ `user_id` และ account existence | เพิ่มบัญชีเมื่อผ่าน Onboarding; active-name uniqueness |
| Archive/Unarchive/Delete Account (FT-18A implement แล้ว) | Owner advisory fence เดียวกับ Create/Onboarding ก่อนค้น target รวม active IDs ล่าสุด แล้วล็อกเรียง ID | Fresh state/version/count/balance, exact balance acknowledgment, active-name uniqueness และ last-active-account check |
| Create/Update/Archive/Unarchive/Delete Category | Target Category | Category state/version, system-category rules และ active-name uniqueness |
| Create Income/Expense | Account ที่ได้รับผล | Transaction, `first_used_at`, Category `first_used_at`, idempotency record |
| Create Transfer | Source + Destination Accounts ตาม `account_id` จากน้อยไปมาก | Transaction เดียว, Account usage markers, idempotency record |
| Edit Transaction | Union ของ Accounts เดิมและใหม่ เรียงตาม ID | Transaction shape/version และผลกระทบ reference ใหม่ |
| Delete/Undo | Accounts ที่ Transaction อ้าง | Delete metadata หรือ restore metadata พร้อม version |
| Reconciliation | Account เป้าหมาย | Fresh balance query หลังได้ lock, Adjustment Transaction และ idempotency record |
| Update Monthly Budget | Budget row | Budget Items, Budget version และ updated time |

Optimistic update ที่ version ไม่ตรงต้องไม่เปลี่ยน row ใดและคืน `409 RESOURCE_CONFLICT` จาก application layer ส่วน database error จาก unique/check/FK constraint ต้อง map เป็น stable application error โดยไม่เผยชื่อ constraint ภายใน

การล็อก active Accounts ทั้งชุดของผู้ใช้ใน Account lifecycle transaction ทำให้การ archive พร้อมกันสองบัญชีไม่สามารถทำให้เหลือศูนย์บัญชี active ได้ โดยยังคงล็อกตาม `account_id` จากน้อยไปมากและไม่ต้องให้ Ledger เขียนตารางของ Authentication

FT-18A ใช้ `pg_advisory_xact_lock(hashtextextended('ledger:onboarding:' || user_id, 0))` เดียวกับ Create/Onboarding ก่อนค้นชุด target รวม active accounts เสมอ จึงเห็นบัญชี ID ต่ำที่เพิ่ง Unarchive ระหว่างรอ fence โดยไม่เพิ่ม locks ย้อนลำดับ Ledger writers ใช้ ordered account locks เดิมและไม่ขอ owner fence หลัง row locks ส่วน archived-metadata ไม่เปลี่ยน membership จึงล็อก target อย่างเดียว

หลัง locks ครบ lifecycle อ่าน state/count/derived balance ด้วย statement ใหม่ใน `READ COMMITTED` พร้อม finite `statement_timestamp()` เป็น decision cutoff และใช้ cutoff เดียวกับ response balance ไม่ใช้ transaction-start `now()` หรือ snapshot ก่อนรอ lock Archive เปรียบเทียบ exact signed balance ที่ผู้ใช้ยืนยัน แม้ version เดิมก็คืน conflict ได้ รายละเอียด repeated/unknown outcomes และ rename recovery อยู่ใน [Backend API contract](../../apps/backend/README.md#account-lifecycle-และ-management-reads-ft-18a)

Management read แยกจาก active-only API เดิมและใช้ read-only `REPEATABLE READ` อ่าน DB cutoff ก่อนแล้วอ่านทุกบัญชีและ ledger ใน snapshot เดียว จึงมี `asOf` เดียวแม้ list ว่าง ไม่มี mutable current balance หรือ schema migration ใหม่ Delete ตรวจ permanent `first_used_at` ร่วมกับ source/destination references ที่ยังอยู่ทุกสถานะ และคง foreign keys แบบ RESTRICT

FT-17A ใช้ schema เดิมโดยไม่เพิ่ม table หรือ stored balance ผล no-op คง `resource_id = NULL` แต่ `response_metadata` เป็น versioned snapshot ที่ไม่ว่างของ Ledger ส่วน created เก็บ original ID/version และยอด ณ T ทั้งสองแบบ finalize ได้ครั้งเดียวเมื่อ record ยังมี `resource_id IS NULL AND response_metadata = '{}'::jsonb` ห้ามถือว่า resource NULL เพียงอย่างเดียวหมายถึง claim ที่ยังไม่เสร็จ Replay ไม่อ้าง foreign key ของ Transaction และยังใช้ได้หลัง physical cleanup

Reconciliation ต้องทำตามลำดับ `BEGIN READ COMMITTED -> atomic idempotency claim -> lock affected Accounts -> fresh balance SELECT -> calculate difference -> finalize no-op/Adjustment result -> COMMIT` โดย balance `SELECT` ต้องเป็น statement ใหม่หลังได้ Account locks ครบ ห้ามใช้ balance หรือ transaction rows ที่อ่านก่อน lock วิธีนี้ทำให้ statement ใหม่เห็น mutation ที่ commit ระหว่างรอ lock ขณะที่ทุก balance mutation ยัง serialize ด้วย Account lock กลไกเดียวกันตาม CON-07

## Query และ Index Baseline

สร้างเฉพาะ indexes ที่สอดคล้องกับ query ใน PRD แล้วตรวจ query plan ด้วยข้อมูลทดสอบก่อนเพิ่ม index อื่น

| Query path | Index baseline |
|---|---|
| Transaction list และ as-of/report range | `(user_id, occurred_at DESC, id DESC) WHERE deleted_at IS NULL` (migration 7) |
| Transaction list amount sort | `(user_id, amount_minor DESC, occurred_at DESC, id DESC) WHERE deleted_at IS NULL` (migration 7) |
| Transaction list type + timeline | `(user_id, type, occurred_at DESC, id DESC) WHERE deleted_at IS NULL` (migration 7) |
| Balance ต่อ Source Account | `(user_id, source_account_id, occurred_at DESC) WHERE deleted_at IS NULL` |
| Balance ต่อ Destination Account | `(user_id, destination_account_id, occurred_at DESC) WHERE deleted_at IS NULL` |
| Expense by Category/Budget/Report | `(user_id, category_id, occurred_at DESC) WHERE deleted_at IS NULL` |
| Active Account name | Unique `(user_id, name_normalized) WHERE archived_at IS NULL` |
| Active Category name | Unique `(user_id, type, name_normalized) WHERE archived_at IS NULL` |
| Budget by month | Unique `(user_id, month)` |
| Session cleanup/revocation | `(expires_at)` และ `(user_id)` |
| Transaction Undo lookup | `(user_id, undo_token_hash) WHERE deleted_at IS NOT NULL` (migration 8) |
| Transaction Undo cleanup | `(undo_expires_at) WHERE deleted_at IS NOT NULL` |
| Idempotency cleanup | `(expires_at)` |

Note search ใน FT-12A ใช้ scoped literal substring ด้วย `strpos(lower(note), lower(search))` พร้อม pagination เพื่อให้ `%`, `_` และ `\` ไม่เป็น wildcard ยังไม่เพิ่ม `pg_trgm` หรือ full-text index Query-plan evidence สำหรับ amount/type sort บน fixture 10,000 รายการและผล upgrade 6 → 7 อยู่ใน [FT-12A validation](../product/ft-12a-validation.md); migration 7 เปลี่ยนเฉพาะ indexes ไม่เปลี่ยน data shape/grants

## Derived Queries

- Balance คำนวณจาก `accounts.opening_balance_minor` และ Transactions ที่ `deleted_at IS NULL` ตามสูตรใน PRD
- Transfer ส่งผลลบต่อ Source และผลบวกต่อ Destination แต่ไม่รวมเป็น Income/Expense
- Adjustment ใช้ทิศทาง Source/Destination เป็นเครื่องหมาย แต่ไม่รวมใน Income, Expense, Budget หรือ Monthly Net
- Actual Budget Usage รวมเฉพาะ Expense ของ `category_id` และเดือนที่เลือก
- Reporting อ่านข้าม Ledger/Budgeting ได้ใน read-only PostgreSQL adapter โดยต้องมี `user_id` predicate และตัด soft-deleted Transactions เสมอ
- ไม่มี balance summary, mutable usage, cache หรือ materialized view ใน MVP; หากเพิ่มภายหลังต้อง rebuild จาก source-of-truth rows ได้

## Operational State

- Migration `00002` สร้าง `auth_rate_limit_attempts` ด้วย scope `signup_ip`, `login_ip`, `login_account`, `key_hash` 32 bytes, outcome `pending`/`success`/`failure`, request ID และ attempt/expiry timestamps โดยไม่เก็บ raw IP หรือ identifier ปัจจุบันมี application guard และ PostgreSQL adapter สำหรับ sliding-window reservation แล้ว Sign Up ใช้ 5 ครั้งต่อ 1 ชั่วโมง ส่วน Login ใช้ 20 ครั้งต่อ IP และ 5 ครั้งต่อบัญชีภายใน 15 นาทีเป็นค่าเริ่มต้น โดย email/username ของบัญชีเดียวกันใช้ User ID key เดียวกันก่อน HMAC และ identifier ที่ไม่พบใช้ normalized fallback
- `security_events` เก็บเหตุการณ์ authentication ที่ workflows ต้อง commit ร่วมกับ mutation ส่วน application/HTTP operational logs ยังส่งไป structured logging storage ของ deployment และไม่คัดลอก finance payload ลงตารางนี้
- Reporting summary tables, cache และ materialized views ยังไม่อยู่ใน MVP

ตาราง `sessions` มี application/PostgreSQL consumers สำหรับ current-session lookup, Login session rotation, Logout และ Change Password revocation แล้ว `auth_rate_limit_attempts` มี guard/repository สำหรับจอง window กับ finalize outcome Sign Up/Login/Logout/Change Password adapters เขียน session, `security_events` และ rate-limit outcomes ตาม transaction boundary ของ workflow โดยไม่ส่ง raw password, identifier, IP หรือ token เข้า persistence metadata Auth ทั้งสี่ flow มี HTTP/UI consumers แล้ว และ Settings แสดง profile แบบ read-only `accounts`/`categories` มี migration, domain foundation, readiness checker, Onboarding application service และ PostgreSQL repository สำหรับ default categories/บัญชีแรก/บัญชีเพิ่ม/แก้บัญชีและ active-account query แล้ว FT-10A เพิ่ม migrations ของ `transactions`/`idempotency_records`, Income Domain foundation และ schema readiness แล้ว FT-10B เพิ่ม Income application use case/Ledger PostgreSQL adapter และ Platform atomic idempotency adapter แล้ว สถานะ Transaction และ Account API ปัจจุบันดู [Backend README](../../apps/backend/README.md); FT-19A เพิ่ม Category lifecycle API ส่วน Budget ยังไม่ implement

## Migration Order และสถานะ

1. `00001_create_users.sql` สร้าง `users` แล้ว
2. `00002_create_auth_support.sql` สร้าง `sessions`, `security_events` และ `auth_rate_limit_attempts` แล้ว
3. `00003_update_security_event_types.sql` ซ่อม `security_events_type_check` ของฐาน version 2 ให้รองรับ `password_change` แล้ว
4. `00004_create_ledger_foundation.sql` สร้าง `accounts`, `categories`, composite ownership keys และ partial unique indexes แล้ว
5. `00005_create_transactions.sql` สร้าง `transactions`, composite ownership foreign keys ที่อ้าง Account/Category, shape/amount/version/note/Undo constraints และ partial indexes แล้ว
6. `00006_create_idempotency_records.sql` สร้าง scoped key, request hash, replay metadata และ retention อย่างน้อย 24 ชั่วโมง พร้อม expiry index แล้ว
7. `budgets`/`budget_items` ยังเป็น target design; จะเพิ่มเมื่อ use case ใน FT-21 ต้องใช้จริง

`transactions` ไม่มี dependency ต่อ Budget จึงเพิ่มใน FT-10A ก่อน Budget โดยยังไม่เปิด Expense/Transfer/Adjustment API; shape constraints ของทั้งสี่ประเภทคงตาม PRD เพื่อใช้ table เดียวกันในงานถัดไป

Goose runner เปิดเฉพาะ `up` และ `status`, ใช้ advisory session lock และไม่มี destructive `down` การแก้ schema ที่เผยแพร่แล้วใช้ migration version ใหม่ หลัง `up` migrator revoke สิทธิ์เดิมแล้ว grant runtime role เท่าที่แต่ละตารางต้องใช้ โดย grants ปัจจุบันของ Account/Category/Transaction/Idempotency ระบุใน [Backend README](../../apps/backend/README.md); Category มี column-level `UPDATE` สำหรับ lifecycle และ `first_used_at` พร้อม `DELETE` ตาม FT-19A Account มี runtime `DELETE` ตั้งแต่ FT-18A และ Transaction มี `DELETE` สำหรับ cleanup ส่วน Idempotency ไม่มี `DELETE`; ทุกตารางไม่มี DDL/TRUNCATE Preview ใช้ one-shot migration gate ก่อน API ส่วน shared deployment ยังไม่อยู่ในขอบเขตนี้

Validation ของ version 4 ตรวจบน isolated fresh schemas แล้วทั้ง concurrent/repeated migration, columns/constraints/indexes, สิ่งที่ต้องไม่มี, user foreign keys, active-name uniqueness ต่อ owner/type, archived-name reuse, runtime `SELECT`/`INSERT`/`UPDATE` ของ accounts โดยปฏิเสธ `DELETE`/DDL ในการตรวจ version 4 รอบเดิม และ readiness เมื่อ version หรือ required column หาย Domain/Application tests ครอบคลุม enum, IDs, version, Unicode NFC/case-fold, ขอบเขตชื่อ, signed Opening Balance, calendar date และ canonical category catalog ส่วน PostgreSQL integration tests ครอบคลุม concurrent/repeated category preparation, concurrent first-account completion, rollback, user isolation, active filtering, deterministic ordering, derived Opening Balance, account edit/version conflict และ `first_used_at` guard FT-10A เพิ่มการตรวจ cross-aggregate ownership foreign keys ของ Transactions, shape constraints ของทั้งสี่ประเภท, Undo metadata, scoped idempotency key/hash/retention, version 4 → 6 upgrade, concurrent/repeated migrations, least-privilege grants และ readiness ของ Transactions/Platform idempotency แล้ว FT-10B ตรวจ atomic claim/fresh-read replay/different-hash conflict/owner-rollback takeover, failure หลัง insert/markers/finalize และตอน commit, concurrent different keys, state ที่เปลี่ยนระหว่างรอ Account/Category locks และ explicit READ COMMITTED เมื่อ session default เป็น repeatable read แล้ว โดยใช้ isolated PostgreSQL schemas และ runtime grants จริง

FT-18A รัน focused lifecycle PostgreSQL tests และ concurrent/repeated migration provisioning ใหม่ โดย grants ปัจจุบันอนุญาต runtime `DELETE` accounts และยังปฏิเสธ DDL/TRUNCATE ผลนี้แยกจาก validation version 4 รอบเดิมและไม่เพิ่ม migration ดู [ผลตรวจ FT-18A](../product/ft-18a-validation.md)

## Validation Checklist ก่อนสร้าง Migration

- [ ] ชื่อ table/column และ transaction discriminator ตรงกับ PRD/Glossary
- [ ] ไม่มี `current_balance`, stored Actual Budget Usage หรือ Transfer สอง rows
- [ ] Income/Expense/Transfer/Adjustment shape ถูกบังคับด้วย `CHECK`
- [ ] Cross-user references ถูกปฏิเสธด้วย composite foreign keys
- [ ] Active-name uniqueness ใช้ normalized key และ partial unique index
- [ ] Account/Category usage markers ไม่ถูกล้างหลัง Transaction purge
- [ ] Soft-delete metadata อยู่ครบหรือเป็น `NULL` ทั้งชุด
- [ ] Concurrent same-key idempotency claim พิสูจน์ same-hash replay, different-hash conflict และ owner-rollback takeover
- [ ] Reconciliation ใช้ `READ COMMITTED` และ fresh balance statement หลังได้ Account lock โดย concurrent mutation ไม่สร้าง Adjustment จากยอดล้าสมัย
- [ ] Undo ที่หมดอายุและ token ที่ lookup ไม่พบหลัง cleanup ตอบ `410 UNDO_EXPIRED` เหมือนกันโดยไม่มี tombstone
- [ ] Balance, Budget และ Reporting queries มี `user_id` และ `deleted_at IS NULL`
- [ ] ไม่มี password-reset/recovery table หรือ raw token column
