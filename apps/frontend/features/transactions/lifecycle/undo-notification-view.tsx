import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function UndoNotificationView({ id, summary, seconds, pending, checking, failure, onUndo, onCheck }: {
  id: string; summary: string; seconds: number; pending: boolean; checking: boolean; failure?: string; onUndo: () => void; onCheck: () => void;
}) {
  return <Alert><AlertTitle>ลบรายการแล้ว</AlertTitle><AlertDescription>
    <p id={`undo-summary-${id}`} className="break-words">{summary}</p>
    <p>Undo ได้อีก {seconds} วินาที</p>
    {failure && <p role="alert">{failure}</p>}
    <Button aria-describedby={`undo-summary-${id}`} disabled={pending || (!checking && seconds <= 0)} onClick={checking ? onCheck : onUndo}>{pending ? "กำลังตรวจ…" : checking ? "ตรวจข้อมูลล่าสุด" : "Undo"}</Button>
  </AlertDescription></Alert>;
}
