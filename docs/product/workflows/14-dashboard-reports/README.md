# 14 — Dashboard และ Reports

## วัตถุประสงค์

แสดงภาพรวมรายเดือนและการวิเคราะห์ย้อนหลังจาก source-of-truth transactions ด้วย filter state ที่สอดคล้องกันและ drill down กลับไปยังรายการต้นทาง

**Requirements:** ACC-05–06, ACC-08, ACC-14, DASH-01–09, REP-01–11, TXN-19, TXN-25, BUD-03–04

## Styled HTML

- [Dashboard Flow](dashboard-flow.html)
- [Reports Flow](reports-flow.html)

## Actors และ Preconditions

- Actors: `User`, `Next.js Web`, `Go API`, `PostgreSQL`
- ขอบเขตวัน/เดือนใช้ Asia/Bangkok
- Query ตัด soft-deleted transactions และ aggregate ใน PostgreSQL

## Dashboard Flow

```mermaid
flowchart TD
    Open[เปิด Dashboard] --> Current[เลือกเดือนปัจจุบันเป็นค่าเริ่มต้น]
    Current --> Query[Query monthly aggregates และ account balances ทันที]
    Query --> MonthType{เป็นเดือนปัจจุบันหรือไม่}
    MonthType -- ใช่ --> LatestBalance[แสดง balance ล่าสุด]
    MonthType -- ไม่ใช่ --> EndBalance[แสดง balance ณ สิ้นเดือนพร้อมป้ายวันที่]
    LatestBalance --> GroupAccounts
    EndBalance --> GroupAccounts[รวมยอด Active และ Archived ด้วย timestamp เดียวกัน]
    GroupAccounts --> Render[แยกกลุ่ม Active/Archived พร้อมป้าย แล้วแสดง Income, Expense, Net, account totals, category bars และ latest transactions]
    Render --> Select[User เลื่อนไปเดือนก่อนหรือถัดไป]
    Select --> Query
    Render --> HasData{มีข้อมูลหรือไม่}
    HasData -- ไม่มี --> Empty[แสดง action เพิ่มบัญชี รายการ หรืองบ]
    HasData -- มี --> Action{User เลือกดูต่อ}
    Action -- รายการล่าสุด --> Detail[เปิด Transaction detail]
    Action -- วิเคราะห์เพิ่ม --> Reports[เปิด Reports พร้อมช่วงเวลาที่เกี่ยวข้อง]
    Action -- Budget --> Budget[เปิด Budget เดือนเดียวกัน]
```

## Reports Flow

```mermaid
flowchart TD
    OpenReports[เปิด Reports] --> Range{เลือกช่วงเวลา}
    Range -- Preset 3/6/12 เดือน --> Completed[ใช้เดือนปฏิทินที่จบแล้วล่าสุด]
    Range -- Custom --> Custom[ใช้ช่วงวันแบบ inclusive]
    Completed --> Filters
    Custom --> Filters[เลือก account, category และ transaction type filters]
    Filters --> Query[Query aggregates และ drill-down rows ด้วย filter state เดียวกัน]
    Query --> KPIs[Income, Expense, Net และ Average Expense]
    KPIs --> Average{ชนิดช่วงเวลา}
    Average -- Preset --> PresetFormula[Expense total หารจำนวนเดือน รวมเดือนที่เป็นศูนย์]
    Average -- Custom --> CustomFormula[Expense total หารจำนวนวัน คูณ 30.44 และติดป้ายโดยประมาณ]
    PresetFormula --> Charts
    CustomFormula --> Charts[Monthly comparison และ Expense by category]
    Charts --> Accessible[มีข้อมูลข้อความหรือตารางเทียบเท่ากราฟ]
    Accessible --> Category{User กด category หรือไม่}
    Category -- ใช่ --> DrillFilter[คงช่วงเวลาและบัญชี เพิ่ม categoryId ที่กดและ type expense]
    DrillFilter --> Drilldown[เปิด Transaction List ด้วย filter ใหม่และเริ่มหน้าแรก]
    Category -- ไม่ใช่ --> Done([ดูรายงานต่อ])
```

## Calculation และ Display Rules

- `monthly_net = total_income - total_expense`
- Opening balance, Transfer และ Adjustment ไม่รวมเป็น Income/Expense; Refund ใน MVP นับเป็น Income
- Dashboard เดือนเก่าใช้ balance ณ สิ้นเดือน ไม่ใช้ current balance
- Dashboard รวม balance ของบัญชี active และ archived ในยอดเงินรวม โดยแยกแสดงบัญชี archived เป็นอีกกลุ่มพร้อมป้ายสถานะ; ยอดรายบัญชีทุกกลุ่มต้องรวมได้เท่ากับ total ของ timestamp เดียวกัน
- Reports ต้องรักษาชื่อและเปิดให้กรองบัญชี archived ที่มีประวัติได้ พร้อมแสดงสถานะว่า archived
- Category chart แสดงจำนวนและเปอร์เซ็นต์; positive/negative values มีข้อความหรือ icon ไม่ใช้สีอย่างเดียว
- Report table, KPI และ charts ต้องมาจาก filter state เดียวกัน
- Chart ทุกตัวมี textual/table alternative สำหรับ accessibility

## Error Paths

- Query failure แสดง retry และ request ID โดยไม่แสดง finance payload ใน log/error
- ไม่มีข้อมูลต้องแสดง empty state ไม่ใช่กราฟว่างที่ตีความไม่ได้
- Invalid custom range/filter ตอบ field-level validation และคง filter state เดิม

## Postconditions

- Dashboard/Reports เป็น read-only และไม่เปลี่ยน ledger
- การแสดงบัญชี archived ไม่เปลี่ยน balance หรือ report history
- Drill-down จาก Expense category chart คงช่วงเวลาและบัญชีเดิม เพิ่ม `categoryId` ที่กดและ `type = expense` แล้ว reset pagination เพื่อให้รายการรวมตรงกับแท่งกราฟที่เลือก

## Acceptance Checklist

- [ ] Dashboard current/past month ใช้ balance timestamp ถูกต้อง
- [ ] ยอดบัญชี active และ archived รวมกันได้เท่ากับ total และแสดงคนละกลุ่ม
- [ ] Reports ยังกรองและระบุบัญชี archived ที่มีประวัติได้
- [ ] Preset และ custom average ใช้สูตรตาม REP-10/REP-11
- [ ] Transfer, opening balance และ Adjustment ถูกตัดจาก Income/Expense
- [ ] Drill-down rows รวมกลับได้เท่ากับตัวเลข/หมวดที่เลือก
- [ ] กดหมวดจากกราฟที่เดิมดูทุกหมวดแล้ว list แสดงเฉพาะ Expense ของหมวดนั้น โดยคงช่วงเวลา/บัญชีและเริ่มหน้าแรก
