"use client";
import type { ReactNode, RefObject } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { CategoryAction, CategoryType, ManagedCategory } from "./model";
import { CategoryIcon, colorNames, iconNames } from "./appearance";

type Selection = { type: CategoryType; archived: boolean };
type Props = { categories: readonly ManagedCategory[]; readState: "ready" | "loading" | "failed"; selection: Selection;
  locked: boolean; notice?: string; heading: RefObject<HTMLHeadingElement | null>; onSelection: (next: Selection) => void;
  onRefresh: () => void; onCreate: (source: HTMLButtonElement) => void; onEdit: (category: ManagedCategory, source: HTMLButtonElement) => void;
  onAction: (action: CategoryAction, category: ManagedCategory, source: HTMLButtonElement) => void; dialogs: ReactNode };
export function CategoriesPageView({ categories, readState, selection, locked, notice, heading, onSelection, onRefresh, onCreate, onEdit, onAction, dialogs }: Props) {
  const visible = categories.filter((category) => category.type === selection.type && category.archived === selection.archived);
  return <section className="mx-auto flex w-full max-w-2xl flex-col gap-4 [overflow-wrap:anywhere]">
    <header><h1 ref={heading} tabIndex={-1} className="text-page-title font-semibold tracking-tight">จัดการหมวดหมู่</h1>
      <p className="text-sm text-muted-foreground">เลือกประเภทและจัดการหมวดที่ใช้งานหรือเก็บไว้ ประวัติเดิมยังอยู่</p></header>
    <Tabs value={selection.type} onValueChange={(value) => { if (value === "income" || value === "expense") onSelection({ ...selection, type: value }); }}>
      <TabsList aria-label="ประเภทหมวด"><TabsTrigger value="income" disabled={locked}>รายรับ</TabsTrigger><TabsTrigger value="expense" disabled={locked}>รายจ่าย</TabsTrigger></TabsList>
    </Tabs>
    <Tabs value={selection.archived ? "archived" : "active"} onValueChange={(value) => onSelection({ ...selection, archived: value === "archived" })}>
      <TabsList aria-label="สถานะหมวด"><TabsTrigger value="active" disabled={locked}>ใช้งาน</TabsTrigger><TabsTrigger value="archived" disabled={locked}>เก็บไว้</TabsTrigger></TabsList>
    </Tabs>
    <div className="flex flex-wrap justify-between gap-2"><Button variant="outline" disabled={locked && readState !== "failed"} onClick={onRefresh}>ตรวจรายการล่าสุด</Button>
      <Button disabled={locked} onClick={(event) => onCreate(event.currentTarget)}>เพิ่มหมวดใหม่</Button></div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {readState !== "ready" ? <p role="status">{readState === "loading" ? "กำลังโหลดหมวดล่าสุด…" : "โหลดหมวดไม่ได้ กรุณาตรวจรายการล่าสุดอีกครั้ง"}</p> : <section aria-label={`หมวด${selection.type === "income" ? "รายรับ" : "รายจ่าย"}ที่${selection.archived ? "เก็บไว้" : "ใช้งาน"}`}>
      {visible.length === 0 ? <p className="text-sm text-muted-foreground">ยังไม่มีหมวดในกลุ่มนี้</p> : <ul className="grid gap-3">{visible.map((category) => <li key={category.id}>
        <Card><CardContent className="flex flex-col gap-3">
          <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted"><CategoryIcon icon={category.icon} /></span>
            <div className="min-w-0 flex-1"><h2 className="font-semibold">{category.name}</h2>
              <p className="text-xs text-muted-foreground">{Object.hasOwn(colorNames, category.color) ? colorNames[category.color] : "สีเดิม"} · {Object.hasOwn(iconNames, category.icon) ? iconNames[category.icon] : "ไอคอนเดิม"} · เวอร์ชัน {category.version}</p></div>
            <Badge variant="secondary">{category.archived ? "เก็บไว้" : "ใช้งาน"}</Badge></div>
          {category.systemDefault ? <p className="text-xs text-muted-foreground">หมวดระบบ อื่น ๆ เปลี่ยนสีและไอคอนได้ เปลี่ยนชื่อ เก็บ หรือลบไม่ได้</p> : category.hasBeenUsed ? <p className="text-xs text-muted-foreground">มีประวัติหรือข้อมูลอ้างอิง เก็บได้แต่ลบถาวรไม่ได้</p> : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={locked} onClick={(event) => onEdit(category, event.currentTarget)}>แก้ไข {category.name}</Button>
            {!category.systemDefault && <><Button variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={locked} onClick={(event) => onAction(category.archived ? "unarchive" : "archive", category, event.currentTarget)}>{category.archived ? "นำกลับมาใช้งาน" : "เก็บหมวด"} {category.name}</Button>
              <Button variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere]" disabled={locked} onClick={(event) => onAction("delete", category, event.currentTarget)}>ลบถาวร {category.name}</Button></>}
          </div>
        </CardContent></Card>
      </li>)}</ul>}
    </section>}
    {dialogs}
  </section>;
}
