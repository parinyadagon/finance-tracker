# Shared Server Deployment

เอกสารนี้เป็นข้อมูลสถาปัตยกรรมแบบ public-safe จากผลสำรวจ `FT-01` เมื่อ 10 กันยายน 2026 และการย้าย deployment directories ใน `PAR-150` เมื่อ 13 กันยายน 2026 (Asia/Bangkok) โดยแยกสิ่งที่ตรวจพบจริงออกจาก target deployment ที่ยังไม่ได้ implement อ้างอิง [PRD](../product/prd-thai.md) ส่วน 12, 13, 16 และ 19, [แผนพัฒนา MVP](../product/development-plan.md) และ [Operations](diagrams/16-operations/README.md)

รายละเอียดที่ใช้ระบุหรือเข้าถึงเครื่องจริง เช่น host address, account, key, filesystem path, resource snapshot, patch version, container/network/volume identity, configuration ของ workload อื่น และ raw command output ไม่เก็บใน repository สาธารณะ หลักฐานละเอียดอยู่ใน operational records ที่จำกัดสิทธิ์ของ `PAR-116` และ `PAR-150`

## สถานะ

| ส่วน | สถานะ |
|---|---|
| Server survey | ตรวจแล้วใน `FT-01`; ต้องตรวจ capacity และ versions ซ้ำก่อน deploy |
| Deployment directories | ย้ายและตรวจ health หลัง cutover ครบ 10 นาทีแล้วใน `PAR-150`; รอเจ้าของตรวจรับ |
| Target topology | ตกลงเป็นแนวทางสำหรับ MVP |
| Finance Tracker production | ยังไม่ได้ deploy |
| Migration backup/restore | สำรองและทดลอง restore ข้อมูลของ workload เดิมก่อนย้ายแล้วใน `PAR-150` |
| Finance Tracker automated backup | กำหนด requirements แล้ว แต่ยังไม่ได้ implement หรือทดสอบ |

## Styled HTML

- [Target Production Deployment](shared-server-deployment.html)

ภาพแสดง target topology แบบ public-safe ไม่ได้หมายความว่า Finance Tracker, database, DNS หรือ backup ทำงานแล้ว

## ข้อจำกัดที่เผยแพร่ได้

- ปลายทางเป็น Linux container host ที่ใช้ Docker Compose
- Reverse proxy และ PostgreSQL engine ใช้ทรัพยากรร่วมกับ workload อื่น
- Host มีทรัพยากรจำกัด จึงต้อง build images ใน CI และตรวจ headroom หลัง deploy
- Finance Tracker ต้องแยก runtime, networks, database, role, secrets และ persistent data จาก workload อื่น
- การเปลี่ยน shared reverse proxy หรือ PostgreSQL ต้องมี validation และ rollback สำหรับ workload เดิม

ค่าทรัพยากร, software patch versions และสถานะ workload อื่นเป็นข้อมูล operational ที่เปลี่ยนแปลงได้และไม่เผยแพร่ในเอกสารนี้ งาน `FT-02` และ `FT-29` ต้องตรวจค่าจริงผ่านช่องทางที่จำกัดสิทธิ์

## Hosting decision สำหรับ MVP

Target ปัจจุบันคือ deploy Next.js Web และ Go API เป็น containers บน shared server เดียวกับ PostgreSQL เพื่อรักษา same-origin routing, private service communication และ deployment model ที่ repository รองรับอยู่แล้ว

Vercel ยังเหมาะสำหรับ preview หรือเป็นทางเลือกในอนาคต แต่ไม่ใช้เป็น production target ของ MVP เพราะ hybrid deployment จะต้องเปิด API origin ข้ามระบบ เพิ่ม network hop และเพิ่มจุดที่ต้องตรวจ session cookie, CSRF, logging และ failure handling ให้ครบ การตัดสินใจนี้ควรทบทวนเมื่อ resource validation ไม่ผ่าน, ต้องการ global edge delivery หรือ operational cost ของ Web container สูงกว่าความซับซ้อนของ hybrid deployment

## Target production topology

Production origin คือ `https://finance-tracker.parinx.dev` และใช้ same-origin routing:

- `/*` ไป Next.js Web
- `/api/*` ไป Go API โดยรักษา API path เดิม
- Next.js server transport เรียก Go API ผ่าน private service address
- Go API เท่านั้นที่เชื่อม PostgreSQL
- Web, API และ PostgreSQL ไม่เปิด service port โดยตรงสู่อินเทอร์เน็ต

Reuse เฉพาะ shared reverse proxy และ PostgreSQL engine ส่วน Finance Tracker ต้องมี isolation boundary ของตัวเอง:

| Boundary | Target |
|---|---|
| Compose lifecycle | แยกจาก workload อื่น |
| Edge network | เชื่อมเฉพาะ reverse proxy, Web และ API |
| Data network | เชื่อมเฉพาะ API และ PostgreSQL |
| Database access | ใช้ database และ non-superuser role แยกแบบ least privilege |
| Runtime secrets | Inject ตอน runtime จากที่เก็บนอก Git ด้วยสิทธิ์ไฟล์ที่จำกัด |
| Images | ใช้ Web/API images จาก GHCR ที่อ้างด้วย immutable commit SHA |

ก่อน implement ต้องกำหนดให้ชัดว่า infrastructure ส่วนใดเป็นเจ้าของ lifecycle ของ external networks และ shared services โดยทุก Compose project ที่ใช้ network ข้ามกันต้องประกาศความสัมพันธ์แบบ explicit ห้ามพึ่ง network ที่สร้างด้วยชื่อจาก directory โดยอัตโนมัติ

Shared reverse proxy และ PostgreSQL ยังคงเป็น shared failure points การเปลี่ยน configuration ต้องมี maintenance plan, validation และ rollback

## Deployment directory isolation

Configuration ของ shared services, workload เดิม และ Finance Tracker ต้องอยู่คนละ directory boundary โดยไม่บันทึก absolute host path ใน repository นี้

การย้าย live Compose directories อาจเปลี่ยน project, network หรือ volume identity และทำให้ persistent data ชี้ผิด จึงแยกเป็น [PAR-150](https://linear.app/parinyadagon/issue/PAR-150/ยาย-shared-server-directories-โดยรกษา-compose-และ-volume-identities) ซึ่งเป็น prerequisite ของ `FT-02`

### ผลการย้าย deployment directories — 13 กันยายน 2026

- แยก configuration ของ shared proxy, shared PostgreSQL และ workload เดิมเข้าสู่ directory boundaries ตามแผน พร้อมพื้นที่ว่างสำหรับ Finance Tracker ซึ่งยังไม่มี runtime หรือ database
- กำหนด Compose project, network และ volume names แบบ explicit โดยรักษา identities เดิม และประกาศ network ของ backend ที่มีอยู่ใน runtime แต่ขาดจาก Compose ให้ครบ
- คง symlink จาก deployment paths เดิมไปยังตำแหน่งใหม่; ตรวจ resolved configuration ผ่านทั้งสอง paths ว่าตรงกัน โดย bind mount ของ Caddy ใช้ canonical path ปลายทาง
- สร้างใหม่เฉพาะ Caddy container ด้วย image และ persistent volumes เดิม; PostgreSQL และ backend คง container IDs และเวลาเริ่มเดิม ไม่ได้ restart
- เก็บ original directories, backup, checksums, migration runner และ rollback procedure ใน operational record ที่จำกัดสิทธิ์; runtime secrets คงสิทธิ์ไฟล์แบบจำกัดเฉพาะเจ้าของ

ก่อน cutover ได้สำรอง configuration และ Caddy persistent data พร้อม PostgreSQL databases และ roles แล้วทดลอง restore ใน resources ชั่วคราวที่ไม่เปิด ports และไม่เชื่อม production network ตรวจข้อมูลจาก snapshot เดียวกับ dump, object ownership/ACL, roles และการใช้รหัสผ่านเดิมอ่านข้อมูลได้ โดยรหัสผ่านผิดต้องถูกปฏิเสธ การซ้อมคืน directories/symlinks และการกู้ Caddy volumes พร้อมตรวจ configuration ผ่านแล้ว; ยังไม่ได้เรียก rollback บน production เพราะ cutover ผ่าน

หลังสร้าง Caddy ใหม่ ตรวจ HTTPS ผ่านภายใน 1.4 วินาที พร้อมยืนยัน certificate verification จากเครื่องพัฒนาอีกครั้ง ตัวเลขนี้เป็นเวลาตั้งแต่เริ่ม recreate จนตรวจผ่าน ไม่ใช่การวัด downtime ของทุก request ระหว่าง cutover ติดตาม health, database read และ resource identities ครบ 10 นาที รวม 21 รอบ ผ่านทั้งหมดเมื่อเทียบกับ baseline ก่อนย้ายใน restricted evidence ตรวจข้อมูล production หลัง cutover ว่าตรงกับ snapshot ที่สำรองไว้ และยืนยันว่าไม่มี Docker containers/volumes ชั่วคราวของการทดสอบเหลืออยู่

ตรวจ dry-run ของ Caddy ผ่านทั้ง legacy และ canonical paths แล้ว ไม่สั่ง recreate หรือ pull image เพิ่ม ผลทั้งหมดเป็นหลักฐานพร้อมให้เจ้าของตรวจรับ `PAR-150`; ยังไม่เปลี่ยนเป็น Done โดยอัตโนมัติ

การสำรองครั้งนี้รองรับ directory migration ของ workload เดิมเท่านั้น ยังไม่ใช่ automated encrypted backup, off-server backup หรือการตรวจ RPO/RTO ของ Finance Tracker ใน `FT-26`/`FT-31` ต้องตรวจรับ `PAR-150` ก่อนปิด dependency ของ `FT-02`

### การเลิกใช้ paths เดิม

ยังคง symlink เพื่อรองรับ deployment scripts/CI เดิม การเปลี่ยน consumers เหล่านี้ไปใช้ canonical paths และตรวจ deployment จริงเป็นงานติดตามก่อนถอด symlink; งานนี้ไม่ได้เปลี่ยน CI ของ workload เดิมหรือทดสอบ deployment ของ application version ใหม่

## Build และ deployment path

1. GitHub Actions รัน checks และ build Docker images นอก shared server
2. Push Web/API images ไป GHCR โดย tag ด้วย commit SHA
3. Production deployment ดาวน์โหลด immutable images และ inject runtime secrets
4. รัน versioned migrations แบบควบคุมก่อนเปิด API version ใหม่
5. เริ่ม Web/API แล้วตรวจ liveness, readiness, HTTPS, same-origin routing และผลต่อ workload เดิม

รายละเอียด pipeline, credentials และคำสั่งที่ตรวจจริงเป็นขอบเขตของ `FT-02`; เอกสารนี้ยังไม่อ้างว่า GitHub Actions deployment หรือ production health ผ่านแล้ว

## Secrets และ access policy

- ใช้ public-key authentication และ credential แยกตามหน้าที่
- เก็บ connection details และ key material ไว้นอก Git, Linear description, Docker image และ application configuration ที่เผยแพร่
- เก็บ workflow secrets ใน protected deployment environment และส่ง runtime secrets ให้ server เฉพาะตอน deploy
- เก็บ database, application และ backup secrets ใน runtime secret store ที่จำกัดสิทธิ์
- แยก backup-writer credential ออกจาก restore-reader credential เมื่อผู้ให้บริการรองรับ
- Credentials ต้องเป็น least privilege, rotate/revoke ได้ และไม่ปรากฏใน CI/application logs หรือ error responses

รายละเอียดชื่อไฟล์, account, key fingerprint, credential name และผลการ rotate เก็บเฉพาะใน operational record ที่จำกัดสิทธิ์

## Backup destination และ restore isolation

Target backup destination คือ private Cloudflare R2 bucket แยกสำหรับ Finance Tracker ซึ่งอยู่นอก shared server และรองรับ S3 API สถานะปัจจุบันคือเลือกผู้ให้บริการแล้ว แต่ยังไม่ได้สร้าง bucket, credentials, lifecycle หรือ backup job; implementation อยู่ใน `FT-26`

ข้อกำหนดจาก PRD ที่งานถัดไปต้องพิสูจน์:

- สำรอง PostgreSQL อย่างน้อยวันละครั้ง
- เข้ารหัสระหว่างส่งและขณะจัดเก็บ พร้อมกำหนด ownership และ recovery ของ encryption key
- เก็บอย่างน้อย 30 วันด้วย lifecycle policy
- Credentials จำกัดเฉพาะ bucket และหน้าที่ที่ต้องใช้
- ตรวจพบและแจ้ง backup failure ได้โดยไม่เปิดเผยข้อมูลอ่อนไหว
- RPO ไม่เกิน 24 ชั่วโมงและ RTO ไม่เกิน 8 ชั่วโมง

Restore test ใช้ temporary PostgreSQL container, network, volume และ credentials แยกทั้งหมด ไม่เปิด port สู่ภายนอกและไม่เชื่อม production data การซ้อม restore เต็มระบบพร้อมตรวจ login, entity counts และ reconstructed balances อยู่ใน `FT-31`

## งานคงเหลือและ blockers

| รายการ | สถานะ/เจ้าของงาน |
|---|---|
| DNS และ production certificate | ยังไม่ได้ตั้งค่า/ตรวจจริง; `FT-02` |
| Live directory migration | Cutover และ health monitoring ของ `PAR-150` ผ่านแล้ว; รอเจ้าของตรวจรับก่อนปิด dependency ของ `FT-02` |
| Legacy deployment paths | คง symlink; ต้องเปลี่ยนและตรวจ consumers ก่อนถอดในงานติดตาม |
| External network ownership/lifecycle | ต้องกำหนดและตรวจใน `FT-02` |
| Finance Tracker services และ database isolation | ยังไม่ได้สร้าง; `FT-02` และ `FT-03` ตาม dependency |
| R2 bucket, credentials, lifecycle และ automated backup | ยังไม่ได้สร้างหรือตรวจ; `FT-26` |
| Resource limits และ post-deploy headroom | ต้องวัดและบันทึกใน restricted evidence ของ `FT-02`/`FT-29` |

## Public validation summary

| การตรวจ | ผลที่เผยแพร่ได้ |
|---|---|
| Server inventory | ตรวจ platform, runtime, shared services, storage และ resource constraints แล้ว |
| Access channel | ตรวจ public-key authentication และ credential isolation แล้ว |
| Existing workloads | หลัง cutover ใช้ image/network/volume identities เดิม; ตรวจ HTTPS และติดตาม health เทียบ baseline 10 นาทีผ่านทั้ง 21 รอบ |
| Migration backup/restore | ผ่านการ restore PostgreSQL พร้อมข้อมูล/สิทธิ์/login, การกู้ Caddy volumes และการซ้อม rollback directories ด้วย resources แยก |
| Target isolation | กำหนด service, network, database, secret และ restore boundaries แล้ว |
| Automated backup | ยังไม่ยืนยันครบทุก privileged scope และยังไม่ได้ implement |

ผลสำรวจ `FT-01` และหลักฐาน directory migration ของ `PAR-150` ไม่แทนผล deploy, automated backup หรือ production validation ของ Finance Tracker ในงานถัดไป
