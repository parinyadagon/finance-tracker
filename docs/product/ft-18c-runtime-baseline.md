# Runtime baseline และ fixture recovery ของ FT-18C

ช่วง 2 ของ [แผน fresh validation](ft-18c-validation-plan.md) เสร็จวันที่ 2 พฤศจิกายน 2026 สำหรับ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) และ parent [PAR-133](https://linear.app/parinyadagon/issue/PAR-133) กู้เฉพาะ fixture ของ campaign เดิมและบันทึกฐานข้อมูลสำหรับงานถัดไปแล้ว ยังไม่เริ่มช่วง 3 และไม่มีผล fresh feature Test cases เพิ่มจาก [coverage matrix](ft-18c-coverage-matrix.md)

## ผลตรวจและ recovery

| ขั้น | ผลจริง |
|---|---|
| อ่านสถานะก่อนทำงาน | อ่าน C/parent และ original journals ล่าสุด Docker Linux daemon ไม่รัน เครื่องบูตใหม่หลัง campaign เดิม และไม่พบ owned API/Web/Playwright execution ที่ยังทำงานอยู่ |
| ตรวจ original provenance | Original failed evidence 375 files, related evidence 7 files, source 878 files และ runtime configuration ตรงกับ hashes ที่ pin ไว้ Ledger มี 89 settled mutations, pending/unbound 0, owners 3 และ expected financial rows 92 |
| เปิด runtime เพื่ออ่านข้อมูล | เริ่ม Docker Desktop แล้วตรวจ container ID, image/Created, Compose owner และ volume เดิมก่อนเปิดเฉพาะ PostgreSQL preview ไม่ build, provision, migrate หรือเริ่ม API/Web/Caddy |
| Read-only inspection | PASS พบ owners 3, financial rows 92, sessions 3 และ security events 3 ตรง original identities/signup windows และ snapshots resources นอก fixture สี่ตารางรวม 2,509 แถวตรง exact baseline hashes |
| Guarded cleanup | สำเร็จในหนึ่ง guarded transaction ลบเฉพาะสาม fixture owners และ resources ที่ผูกไว้ Owners/financial rows/sessions/security events เหลือ 0; second cleanup pass เป็น absent |
| ตรวจหลัง cleanup | Independent SQL readback แบบ READ ONLY ยืนยัน resources ของ fixture เป็น 0 และ nonfixture resources สี่ตารางรวม 2,509; helper ตรวจ exact hashes ของ nonfixture และ original evidence ว่าไม่เปลี่ยน |
| Dev SQL baseline | เปิด PostgreSQL dev container กับ volume เดิม อ่าน database finance_dev/schema public/migration 8 ได้ Runtime/migrator roles มีอยู่และ runtime role มี DELETE grant บน accounts ไม่มี client connection อื่น ณ จุดตรวจ ไม่รัน migration หรือ tests |

Recovery ไม่ส่ง DELETE ต่อ global authentication attempts หรือ quota และใช้ exact owner predicates กับ sessions/security events เท่านั้น Original campaign ยังคงผล FAILED และ receipt ระบุ acceptanceReceipt=false ผลรอบนี้ไม่แทนการผ่าน 14 Test cases หรือ owner acceptance ของ FT-18C

## ขอบเขตของ recovery helper

ใช้สำเนา helper เดิมใน ignored artifacts เพราะ adapter cleanup มีการเขียน journal จึงไม่เรียก cleanup บน directory ของ failed originals โดยตรง สำเนากู้ทำงานกับ cloned evidence/fixture และตรวจ original bytes ทุก gate

ปรับเฉพาะ runtime gate ของสำเนา 4 inserted lines และ 1 removed line ให้ค้นหา original containers ด้วย docker ps -a ตรวจ ID/image/Created/Compose labels เดิม และบังคับให้ PostgreSQL รันด้วย PID ที่ถูกต้อง ขณะที่ API/Web/Caddy หยุดด้วย PID 0 รวมทั้งปฏิเสธ paused/restarting/dead states ตรวจซ้ำก่อน SQL operations เหตุผลคือ helper ใช้ SQL เท่านั้น ส่วนการเริ่ม API จะทำให้ transaction cleanup worker เริ่ม purge ได้ทันที

Guard เดิมยังตรวจ original source/config, exact identities กับ signup windows, full owned tuples, no pending writes, nonfixture baseline และ transaction locks ก่อนเจ็ด DELETE statements ไม่มี cascade หรือ DML ต่อข้อมูลอื่น การแก้ guard ไม่เปลี่ยน product rules หรือ feature tests

Independent reviewer แยกจากผู้แก้ให้ GO ก่อน runtime inspection/cleanup ใช้ gpt-6.1-sol เหมือนกันตาม AGENTS.md ตรวจทั้ง helper, adapter, ledger, SQL guards และ migrations เป็น static review แยกจากผล SQL จริงที่รายงานด้านบน

| ตัวตรวจ | ผลและขอบเขต |
|---|---|
| node --check ของ helper สำเนา | ผ่าน syntax |
| helper --static | ผ่านการตรวจ source/evidence/config pins ไม่ใช่ runtime result |
| helper --inspect | inspection-PASS และ guardedWrites=0 |
| helper --cleanup พร้อม inspection receipt ของ tool revision เดียวกัน | cleaned, guardedWrites=1, owners/financial rows remaining=0 และ second pass absent |
| Direct SQL readback | READ ONLY ผ่านหลัง recovery; ไม่ใช่ HTTP readiness หรือ feature integration tests |

## Baseline หลังจบช่วง 2

| ส่วน | สถานะที่บันทึกไว้ |
|---|---|
| Fresh worktree | ft18c-fresh-validation, branch codex/ft18c-fresh-validation, HEAD 7a478bb7b363107ee67533664657548a075b71cb มีเฉพาะเอกสารของงานที่ยัง local |
| Legacy runtime/source | worktree ft18a-account-lifecycle ที่ source 9d03f80bc6975756a2727caadeb21c1ecb636e2f Compose project finance-tracker-backend ยังเป็นของ checkout เดิม |
| PostgreSQL preview | Container b0aa8ea1cc69 รัน รับ SQL ได้ ใช้ volume เดิม finance-tracker-backend_postgres-preview-data Fixture ชุดที่กู้ไม่มีเหลือ |
| PostgreSQL dev | Container dd00a4b64e0a รัน รับ SQL ได้ที่ target Dev เดิม ใช้ volume finance-tracker-backend_postgres-dev-data |
| API/Web/Caddy | Containers เดิมหยุดอยู่ ไม่ใช่ fresh Preview runtime และยังไม่ได้ตรวจ HTTP/readiness/TLS ใหม่ |
| Legacy Dev runner lock | มี lock record เดิม แต่ owner PID ไม่อยู่แล้ว บันทึกเป็น stale และไม่ลบหรือใช้ PID เก่าไปหยุด process อื่น |
| ผู้ควบคุม infrastructure | Root chat นี้เป็น runtime actor เพียงคนเดียวของรอบกู้ Agents ที่อ่าน/review ไม่มีสิทธิ์เรียก DB/Docker/HTTP/browser/services |

ช่วง 3 สามารถใช้ Dev database เดิมสำหรับ isolated PostgreSQL fixtures ตาม [infra README](../../infra/README.md) โดยโหลด credentials เดิมจาก ignored configuration ไม่พิมพ์หรือสร้าง credentials ใหม่ ก่อนใช้ lifecycle commands ของ fresh checkout ในช่วงตรวจรวม ต้องส่งมอบ Compose ownership จาก checkout เดิมอย่างชัดเจนตาม ownership guard ของ app.sh โดยรักษา volumes/configuration เดิม ไม่ข้าม guard หรือถือว่า legacy images เป็น fresh build

## หลักฐานที่ส่งมอบ

Resources ของ [PAR-238](https://linear.app/parinyadagon/issue/PAR-238) มี attachment **FT-18C phase 2 runtime recovery and baseline** ชื่อ `par-238-phase2-runtime-recovery-20261102.zip` จำนวน 11 files ดาวน์โหลดกลับตรวจ SHA-256 `f218b01a167c73207b593e284c23e64af5a00eef0a208e6310728b2934e44f7c` และครบ 10 manifest entries แล้ว

| ไฟล์ใน archive | สิ่งที่รองรับ |
|---|---|
| summary.json | Scope, source revisions, recovery result, counts, preservation และข้อจำกัด |
| inspection.json และ cleanup.json | Projected runtime receipts, exact-baseline digest, one guarded write, original FAILED outcome และ second pass |
| independent-db-readback.json | Post-cleanup READ ONLY counts ของ fixture และ nonfixture |
| dev-sql-readiness.json | Dev migration/roles/grant และ SQL read-only scope |
| runtime-before.json และ runtime-after.json | Container/image identity และสถานะ โดยแทน absolute owner path ด้วย LEGACY_RUNTIME_ROOT |
| process-attestation.json และ independent-review.txt | Process precondition, reviewed helper hashes และ independent static review |
| README.txt และ manifest.json | ขอบเขต redaction, limitations และ hashes ของไฟล์ใน archive |

ไม่แนบ raw identities, credentials, sessions, SQL payloads, private journals หรือ cloned fixture snapshots สำเนา private artifacts และ helper อยู่ใน ignored local output ไม่มีการ commit หลักฐานการรันหรือ helper สำเนา

## สิ่งที่ยังไม่รัน

Focused feature tests, full check --database, contracts/build, fresh Preview/HTTPS/TLS/browser, CI และ owner acceptance ผลรวมยัง NOT RUN หรือรอตาม [matrix](ft-18c-coverage-matrix.md) Phase 2 เป็น operational recovery และ baseline เท่านั้น หยุดก่อนเริ่มเพิ่มหรือแก้ tests ในช่วง 3

## คำอธิบาย baseline ที่ใช้ต่อในช่วง 5

จำนวน 2,509 แถวของช่วง 2 นับ `accounts`, `categories`, `transactions` และ `idempotency_records` รวมกัน ช่วง 5 แยกเป็น financial rows สามตาราง 2,185 แถว กับ idempotency claims 324 แถว ไม่ใช่ financial rows สามตาราง 2,509 แถว ผล cleanup และ hashes ของช่วง 2 ไม่เปลี่ยน การส่งมอบ Compose ownership และผลรันภายหลังอยู่ใน [รายงานช่วง 5](ft-18c-browser-proof-source.md#ผลช่วง-5)
