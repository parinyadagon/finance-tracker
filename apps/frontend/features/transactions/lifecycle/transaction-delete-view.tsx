import type { TransactionSummaryResponse } from "@/lib/api/generated/ledger";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { formatTransactionInstant, formatTransactionMoney } from "@/features/transactions/recent/presentation";

export type DeleteDialogState = { transaction: TransactionSummaryResponse; returnTo?: string; pending?: boolean; needsRead?: boolean; gone?: boolean; message?: string; requestId?: string };
const labels: Record<string, string> = { income: "รายรับ", expense: "รายจ่าย", transfer: "โอนเงิน", adjustment: "ปรับยอด" };
type TransactionDeleteViewProps = {
  state?: DeleteDialogState; onCancel: () => void; onConfirm: () => void; onRead: () => void; onReturn: () => void; finalFocus: () => HTMLElement | null;
};

export function TransactionDeleteView({ state, onCancel, onConfirm, onRead, onReturn, finalFocus }: TransactionDeleteViewProps) {
  const item = state?.transaction;
  return <AlertDialog open={Boolean(state)} onOpenChange={(open) => { if (!open && !state?.pending) onCancel(); }}>
    <AlertDialogContent finalFocus={finalFocus}>
      <AlertDialogHeader><AlertDialogTitle>ยืนยันลบธุรกรรม</AlertDialogTitle><AlertDialogDescription>กำลังลบข้อมูลที่บันทึกอยู่ หลังลบสำเร็จสามารถ Undo ได้ภายใน 10 วินาที</AlertDialogDescription></AlertDialogHeader>
      {item && <div className="flex min-w-0 flex-col gap-2">
        <p className="break-words">{labels[item.type]} · {item.categoryName ?? "ไม่มีหมวดหมู่"}</p>
        <p className="break-words">{[item.sourceAccountName, item.destinationAccountName].filter(Boolean).join(" → ")}</p>
        <p className="tabular-nums">จำนวนเงิน: {formatTransactionMoney(item.amountMinor)}</p>
        <p><time dateTime={item.occurredAt}>{formatTransactionInstant(item.occurredAt)}</time> (Asia/Bangkok)</p>
        {item.note && <p className="whitespace-pre-wrap break-words text-sm">{item.note}</p>}
      </div>}
      {state?.message && <Alert variant="destructive"><AlertTitle>ตรวจผลการลบ</AlertTitle><AlertDescription><p>{state.message}</p>{state.requestId && <p className="break-all">รหัสอ้างอิง: {state.requestId}</p>}</AlertDescription></Alert>}
      <AlertDialogFooter>
        <Button variant="outline" disabled={state?.pending} onClick={onCancel}>ยกเลิก</Button>
        {state?.gone ? <Button onClick={onReturn}>กลับรายการล่าสุด</Button> : state?.needsRead ? <Button disabled={state.pending} onClick={onRead}>{state.pending ? "กำลังอ่าน…" : "โหลดข้อมูลล่าสุด"}</Button> : <Button variant="destructive" disabled={state?.pending} onClick={onConfirm}>{state?.pending ? "กำลังลบ…" : "ยืนยันลบ"}</Button>}
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
