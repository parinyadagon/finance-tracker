import Link from "next/link";
import type { Ref } from "react";
import { PlusIcon, SearchIcon, AlertCircleIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { OptionSelect } from "@/components/ui/option-select";
import { DateRangePicker, type CivilDateRange } from "@/components/ui/date-range-picker";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { formatTransactionInstant, formatTransactionMoney } from "@/features/transactions/recent/presentation";
import type { TransactionFilterOptionResponse, TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import type { TransactionControlValues, TransactionQueryField } from "./query";
import type { TransactionListState } from "./transaction-list-state";
import { transactionEditHref } from "@/features/transactions/edit/navigation";

const types = [["", "ทุกประเภท"], ["income", "รายรับ"], ["expense", "รายจ่าย"], ["transfer", "โอนเงิน"], ["adjustment", "ปรับยอด"]];
const sorts = [["newest", "ล่าสุดก่อน"], ["oldest", "เก่าสุดก่อน"], ["amount-desc", "จำนวนเงินมากก่อน"], ["amount-asc", "จำนวนเงินน้อยก่อน"]];
const labels: Record<string, string> = Object.fromEntries(types.filter(([value]) => value));

type Props = {
  onDelete?: (item: TransactionSummaryResponse) => void;
  query?: string;
  values: TransactionControlValues;
  onChange: (field: TransactionQueryField, value: string) => void;
  onRangeChange: (value: CivilDateRange) => void;
  state: TransactionListState;
  pending: boolean;
  canRetry: boolean;
  resultRef: Ref<HTMLHeadingElement>;
  failureRef: Ref<HTMLDivElement>;
  invalidFields: string[];
  onApply: () => void;
  onReset: () => void;
  onRetry: () => void;
  onPage: (page: number) => void;
};

export function TransactionListView({ query = "", values, onDelete, onChange, onRangeChange, state, pending, canRetry, resultRef, failureRef, invalidFields, onApply, onReset, onRetry, onPage }: Props) {
  const options = state.kind === "ready" ? state.options : undefined;
  const busy = state.kind === "loading" || pending;
  const filters = [values.search, values.from, values.to, values.type, values.accountId, values.categoryId].some(Boolean);
  function select(field: TransactionQueryField, label: string, choices: string[][]) {
    const invalid = invalidFields.includes(field);
    const [defaultValue, placeholder] = choices[0];
    const selected = values[field] || defaultValue;
    const items = choices.slice(1).map(([id, name]) => ({ id, name }));
    if (!choices.some(([value]) => value === selected)) {
      items.unshift({ id: selected, name: field === "pageSize" && /^\d+$/.test(selected) && Number(selected) >= 1 && Number(selected) <= 100 ? selected : "ค่าที่เลือกจาก URL" });
    }
    return <Field data-invalid={invalid}>
      <FieldLabel htmlFor={`txn-${field}`}>{label}</FieldLabel>
      <OptionSelect id={`txn-${field}`} value={selected === defaultValue ? "" : selected} onChange={(value) => onChange(field, value || defaultValue)} onBlur={() => {}}
        options={items} placeholder={placeholder} aria-invalid={invalid} aria-describedby={invalid ? `txn-${field}-error` : undefined} />
      {invalid && <FieldError id={`txn-${field}-error`}>กรุณาตรวจสอบ{label}</FieldError>}
    </Field>;
  }
  const referenceChoices = (items?: TransactionFilterOptionResponse[], includeType = false) => [["", "ทั้งหมด"], ...(items ?? []).map((item) => [item.id, `${item.name}${includeType ? ` — ${labels[item.type]}` : ""}${item.archived ? " (เก็บถาวร)" : ""}`])];

  return <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-page-title font-semibold">รายการธุรกรรม</h1>
      <Link href="/transactions/new" className={buttonVariants()}><PlusIcon data-icon="inline-start" aria-hidden="true" />เพิ่มรายการ</Link>
    </header>
    <Card>
      <CardHeader><CardTitle><h2>ค้นหาและกรองรายการ</h2></CardTitle><CardDescription>วันที่เริ่มต้นและสิ้นสุดนับรวมทั้งวันตาม Asia/Bangkok</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={(event) => { event.preventDefault(); onApply(); }} className="flex flex-col gap-4">
          <FieldGroup className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field className="min-w-0 sm:col-span-2" data-invalid={invalidFields.includes("search")}>
              <FieldLabel htmlFor="txn-search">ค้นหาในหมายเหตุ</FieldLabel>
              <Input id="txn-search" value={values.search} onChange={(event) => onChange("search", event.target.value)} placeholder="คำที่ต้องการค้นหา" aria-invalid={invalidFields.includes("search")} aria-describedby={invalidFields.includes("search") ? "txn-search-hint txn-search-error" : "txn-search-hint"} />
              <FieldDescription id="txn-search-hint">ค้นหาข้อความได้สูงสุด 500 ตัวอักษร</FieldDescription>
              {invalidFields.includes("search") && <FieldError id="txn-search-error">กรุณาตรวจสอบคำค้น</FieldError>}
            </Field>
            <Field className="min-w-0 sm:col-span-2" data-invalid={invalidFields.includes("from") || invalidFields.includes("to")}>
              <FieldLabel htmlFor="txn-range">ช่วงวันที่</FieldLabel>
              <DateRangePicker id="txn-range" value={{ from: values.from, to: values.to }} onChange={onRangeChange}
                aria-invalid={invalidFields.includes("from") || invalidFields.includes("to")} aria-describedby={invalidFields.includes("from") || invalidFields.includes("to") ? "txn-range-error" : undefined} />
              {(invalidFields.includes("from") || invalidFields.includes("to")) && <FieldError id="txn-range-error">กรุณาตรวจสอบวันที่เริ่มต้น/สิ้นสุดและช่วงวันที่</FieldError>}
            </Field>
            {select("type", "ประเภท", types)}
            {select("accountId", "บัญชี", referenceChoices(options?.accounts))}
            {select("categoryId", "หมวดหมู่", referenceChoices(options?.categories, true))}
            {select("sort", "เรียงลำดับ", sorts)}
            {select("pageSize", "รายการต่อหน้า", [["20", "20"], ["50", "50"], ["100", "100"]])}
          </FieldGroup>
          <div className="flex flex-wrap gap-2"><Button type="submit"><SearchIcon data-icon="inline-start" aria-hidden="true" />ค้นหาและกรอง</Button><Button type="button" variant="outline" onClick={onReset}>ล้างตัวกรอง</Button></div>
        </form>
      </CardContent>
    </Card>
    <section aria-labelledby="txn-results-title" aria-busy={busy} className="flex min-w-0 flex-col gap-3">
      <h2 id="txn-results-title" ref={resultRef} tabIndex={-1} className="text-base font-semibold">ผลการค้นหา</h2>
      {busy ? <><p role="status">กำลังโหลดรายการ…</p><Skeleton className="h-24 w-full" aria-hidden="true" /><Skeleton className="h-24 w-full" aria-hidden="true" /></> : state.kind === "error" ?
        <Alert variant="destructive" ref={failureRef} tabIndex={-1}><AlertCircleIcon aria-hidden="true" /><AlertTitle>โหลดรายการไม่ได้</AlertTitle><AlertDescription>
          <p>{state.failure.message}</p>{state.failure.requestId && <p className="break-all">Request ID: {state.failure.requestId}</p>}
          {canRetry && <Button type="button" variant="outline" onClick={onRetry}>ลองอีกครั้ง</Button>}
        </AlertDescription></Alert> : state.kind === "ready" && <>
          <p role="status" className="text-xs text-muted-foreground">ทั้งหมด {new Intl.NumberFormat("th-TH", { numberingSystem: "latn" }).format(BigInt(state.page.total))} รายการ · หน้า {state.page.page}</p>
          {state.page.items.length === 0 ? <Empty><EmptyHeader><EmptyTitle>{state.page.page > 1 ? "หน้านี้ไม่มีรายการ" : filters ? "ไม่พบรายการที่ตรงกับตัวกรอง" : "ยังไม่มีรายการ"}</EmptyTitle><EmptyDescription>{state.page.page > 1 ? "ข้อมูลอาจเปลี่ยนระหว่างเปลี่ยนหน้า ย้อนกลับไปหน้าแรกเพื่อดูรายการล่าสุด" : "ลองเปลี่ยนตัวกรองหรือเพิ่มรายการใหม่"}</EmptyDescription></EmptyHeader>
            <EmptyContent>{state.page.page > 1 ? <Button variant="outline" onClick={() => onPage(1)}>กลับหน้าแรก</Button> : <Button variant="outline" onClick={onReset}>ล้างตัวกรอง</Button>}<Link href="/transactions/new" className={buttonVariants({ variant: "outline" })}>เพิ่มรายการ</Link></EmptyContent>
          </Empty> : <ul className="divide-y rounded-lg border bg-card px-4">
            {state.page.items.map((item) => <TransactionRow key={item.id} item={item} query={query} onDelete={onDelete} archivedAccounts={state.options.accounts.filter((option) => option.archived).map((option) => option.id)} archivedCategories={state.options.categories.filter((option) => option.archived).map((option) => option.id)} />)}
          </ul>}
          <nav aria-label="แบ่งหน้ารายการธุรกรรม" className="flex flex-wrap items-center justify-between gap-3">
            <Button variant="outline" disabled={state.page.page <= 1} onClick={() => onPage(state.page.page - 1)}><ChevronLeftIcon data-icon="inline-start" aria-hidden="true" />หน้าก่อนหน้า</Button>
            <Button variant="outline" disabled={!state.page.hasNextPage || state.page.page >= 2147483647} onClick={() => onPage(state.page.page + 1)}>หน้าถัดไป<ChevronRightIcon data-icon="inline-end" aria-hidden="true" /></Button>
          </nav>
        </>}
    </section>
  </div>;
}

type TransactionRowProps = { item: TransactionSummaryResponse; query: string; onDelete?: (item: TransactionSummaryResponse) => void; archivedAccounts: string[]; archivedCategories: string[] };

function TransactionRow({ item, query, onDelete, archivedAccounts, archivedCategories }: TransactionRowProps) {
  const negative = item.type === "expense" || (item.type === "adjustment" && item.sourceAccountId !== null);
  const positive = item.type === "income" || (item.type === "adjustment" && item.destinationAccountId !== null);
  function account(name: string | null, id: string | null) { return name ? `${name}${id && archivedAccounts.includes(id) ? " (เก็บถาวร)" : ""}` : null; }
  return <li className="flex min-w-0 flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <p className="break-words"><Badge variant="secondary">{labels[item.type]}</Badge> {item.categoryName ?? "ไม่มีหมวดหมู่"}{item.categoryId && archivedCategories.includes(item.categoryId) ? " (เก็บถาวร)" : ""}</p>
      <p className="break-words">{[account(item.sourceAccountName, item.sourceAccountId), account(item.destinationAccountName, item.destinationAccountId)].filter(Boolean).join(" → ")}</p>
      <p className="text-xs text-muted-foreground"><time dateTime={item.occurredAt}>{formatTransactionInstant(item.occurredAt)}</time> (Asia/Bangkok)</p>
      {item.note && <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">{item.note}</p>}
    </div>
    <div className="flex shrink-0 flex-col items-end gap-2"><p className="text-right tabular-nums">{negative ? "−" : positive ? "+" : ""}{formatTransactionMoney(item.amountMinor)}</p>
      {["income", "expense"].includes(item.type) && <Link href={transactionEditHref(item.id, query)} className={buttonVariants({ variant: "outline", size: "sm" })} aria-label={`แก้ไขรายการ${labels[item.type]} ${item.categoryName ?? ""} ${formatTransactionInstant(item.occurredAt)}`}>แก้ไข</Link>}
      {onDelete && <Button variant="destructive" size="sm" onClick={() => onDelete(item)} aria-label={`ลบรายการ${labels[item.type]} ${item.categoryName ?? ""} ${formatTransactionInstant(item.occurredAt)}`}>ลบ</Button>}
    </div>
  </li>;
}
