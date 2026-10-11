import type { DeleteDialogState } from "./lifecycle-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { formatTransactionInstant, formatTransactionMoney } from "@/features/transactions/recent/presentation";

const labels: Record<string, string> = { income: "รายรับ", expense: "รายจ่าย", transfer: "โอนเงิน", adjustment: "ปรับยอด" };
type TransactionDeleteViewProps = {
  state?: DeleteDialogState; onCancel: () => void; onConfirm: () => void; onRead: () => void; onReturn: () => void; finalFocus: () => HTMLElement | null;
};

export function TransactionDeleteView({ state, onCancel, onConfirm, onRead, onReturn, finalFocus }: TransactionDeleteViewProps) {
  const item = state?.transaction;
  const pending = state?.phase === "deleting" || state?.phase === "reading";
  return <AlertDialog open={Boolean(state)} onOpenChange={(open) => { if (!open && !pending) onCancel(); }}>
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
        <Button variant="outline" disabled={pending} onClick={onCancel}>ยกเลิก</Button>
        {state?.phase === "gone" ? <Button onClick={onReturn}>กลับรายการล่าสุด</Button> : state?.phase === "needs-read" || state?.phase === "reading" ? <Button disabled={pending} onClick={onRead}>{pending ? "กำลังอ่าน…" : "โหลดข้อมูลล่าสุด"}</Button> : <Button variant="destructive" disabled={pending} onClick={onConfirm}>{pending ? "กำลังลบ…" : "ยืนยันลบ"}</Button>}
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
