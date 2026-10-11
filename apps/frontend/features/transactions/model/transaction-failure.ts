import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

type TerminalFailureKind = { kind: "validation" | "rejected" };
export type TerminalTransactionFailure = Extract<ReturnType<typeof classifyTransactionFailure>, TerminalFailureKind>;

export function classifyTransactionFailure(error: unknown, resolving: boolean) {
  const presented = presentAPIError(error);
  if (isAPIError(error) && error.kind === "http" && error.status === 422 && error.code === "VALIDATION_ERROR") {
    return { ...presented, kind: "validation" as const };
  }
  if (isAPIError(error) && error.kind === "http" && error.code === "IDEMPOTENCY_CONFLICT") {
    return { ...presented, kind: "conflict" as const, message: "คำขอบันทึกนี้ขัดแย้งกับข้อมูลเดิม กรุณาตรวจรายการล่าสุดและยืนยันผลด้วยคำขอเดิม" };
  }
  if (resolving || !isAPIError(error) || error.kind !== "http" || error.status >= 500) {
    return { ...presented, kind: "unknown" as const, message: "ยังยืนยันผลการบันทึกไม่ได้ กรุณาตรวจผล / ลองอีกครั้งก่อนแก้ข้อมูลหรือเริ่มรายการใหม่" };
  }
  return { ...presented, kind: "rejected" as const };
}
