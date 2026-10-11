# 13 — Transaction List

## วัตถุประสงค์

ค้นหาและสำรวจ ledger history ด้วย filter, sort และ pagination เดียวกัน พร้อมเปิดรายละเอียดเพื่อ Edit/Delete โดยไม่แสดง soft-deleted transactions

**Requirements:** TXN-11–14, TXN-25, ACC-08, ACC-16, CAT-05, CAT-10, REP-07

## Styled HTML

- [Transaction List Flow](diagram.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- User authenticated และทุก query ถูก scope ด้วย authenticated `user_id`
- List ใช้ pagination และ index ที่เหมาะกับ `occurred_at`, account และ category

## Workflow

```mermaid
flowchart TD
    Open[เปิด Transaction List] --> Defaults[เรียงล่าสุดก่อนและใช้ filter เริ่มต้น]
    Defaults --> Query[Next.js Web ส่ง query state]
    Query --> ApiValidate{Query valid หรือไม่}
    ApiValidate -- ไม่ผ่าน --> Error[แสดง validation error โดยไม่เปลี่ยน filter เดิม]
    ApiValidate -- ผ่าน --> Read[Go API query non-deleted transactions ของ User]
    Read --> Admission[Next.js Web รับเฉพาะ snapshot ที่ผ่าน read admission]
    Admission --> Result{พบรายการหรือไม่}
    Result -- ไม่พบ --> Empty[แสดง empty state และ action เพิ่มรายการ]
    Result -- พบ --> Render[แสดง list/table พร้อม account และ category labels]
    Render --> UserAction{User เลือก action}
    UserAction -- Search note --> Search[ค้นหาข้อความในหมายเหตุ]
    UserAction -- Filter --> Filter[ช่วงวันที่ ประเภท บัญชี และหมวด]
    UserAction -- Sort --> Sort[ล่าสุด/เก่าสุด/จำนวนมาก/น้อย]
    UserAction -- Next page --> Page[เปลี่ยน pagination state]
    Search --> Query
    Filter --> Query
    Sort --> Query
    Page --> Query
    UserAction -- เปิดรายการ --> Detail[เปิดรายละเอียดพร้อม version]
    Detail --> Edit[ไป Edit workflow]
    Detail --> Delete[ไป Delete/Undo workflow]
```

## Query และ Display Rules

- หลัง local lifecycle fence เปลี่ยน List ต้องรับ authoritative browser snapshot ที่ stamp ตรงก่อนแสดง rows/total และไม่รับ stale RSC หลัง prune. ดู [REF-05 protocol และผลตรวจ](../../ref-05-validation.md).
- Default sort คือรายการล่าสุดก่อน; เปลี่ยนเป็นเก่าสุดหรือจำนวนเงินมาก/น้อยได้
- Search ทำกับข้อความในหมายเหตุ และใช้ร่วมกับ filters อื่นได้
- Filter รองรับช่วงวันที่, transaction type, account และ category
- Filter/sort/page state ที่ส่ง API ต้องเป็น source เดียวกับ list ที่แสดง
- Archived account/category ที่รายการเดิมอ้างอยู่ต้องแสดงชื่อเดิมได้
- `deleted_at IS NOT NULL` ต้องไม่ปรากฏ แม้อยู่ใน Undo window
- Adjustment แสดงเครื่องหมายบวก/ลบและเหตุผล; Transfer แสดงต้นทางและปลายทาง

## Error Paths

- Invalid filter/sort ตอบ validation error และไม่ query แบบ raw user input
- Network/API failure แสดง retry พร้อม request ID เมื่อมี และคง query state
- Page ว่างหลังข้อมูลถูกลบให้ย้อนหน้าอย่างปลอดภัยหรือแสดง empty page โดยไม่สร้างข้อมูล
- เปิดรายการที่ถูกแก้จากอุปกรณ์อื่นต้องโหลด representation/version ล่าสุดก่อน Edit

## Postconditions

- การ Search/Filter/Sort/Page เป็น read-only และไม่เปลี่ยน ledger
- การเปิด Detail ส่งต่อ transaction ID และ version ล่าสุดสู่ workflow Edit/Delete

## Acceptance Checklist

- [ ] Search, filters, sort และ pagination ทำงานร่วมกัน
- [ ] Soft-deleted transactions หายจาก list ทันที
- [ ] Archived references ยังมี label ย้อนหลัง
- [ ] Empty, loading และ error states มี action ที่เหมาะสม
