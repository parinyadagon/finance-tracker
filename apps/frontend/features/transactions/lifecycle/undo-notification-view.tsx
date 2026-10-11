import { Button } from "@/components/ui/button";
import { ToastDescription, ToastTitle } from "@/components/ui/toast";
import type { UndoPhase } from "./lifecycle-state";

type UndoNotificationViewProps = {
  id: string; summary: string; seconds: number; phase: UndoPhase; failure?: string; onUndo: () => void; onCheck: () => void;
};

export function UndoNotificationView({ id, summary, seconds, phase, failure, onUndo, onCheck }: UndoNotificationViewProps) {
  const pending = phase === "undoing" || phase === "reading";
  const checking = phase === "needs-read";
  return <div className="flex min-w-0 flex-1 flex-col gap-2"><ToastTitle>ลบรายการแล้ว</ToastTitle><ToastDescription render={<div />} className="flex flex-col gap-2">
    <p id={`undo-summary-${id}`} className="break-words">{summary}</p>
    <p>Undo ได้อีก {seconds} วินาที</p>
    {failure && <p role="alert">{failure}</p>}
    <Button className="min-h-11 min-w-11 self-start" aria-describedby={`undo-summary-${id}`} disabled={pending || (!checking && seconds <= 0)} onClick={checking ? onCheck : onUndo}>{pending ? "กำลังตรวจ…" : checking ? "ตรวจข้อมูลล่าสุด" : "Undo"}</Button>
  </ToastDescription></div>;
}
