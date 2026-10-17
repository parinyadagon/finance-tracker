import type { DeleteTransactionResponse } from "@/lib/api/generated/ledger";

export function isUndoToken(value: unknown): value is string {
  // 32 random bytes encoded as canonical, unpadded base64url (last 2 bits zero).
  return typeof value === "string" && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
}
export function isDeleteResponse(value: unknown): value is DeleteTransactionResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  const timestamp = (value: unknown): value is string => typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) && Number.isFinite(Date.parse(value));
  return isUndoToken(item.undoToken) && timestamp(item.undoExpiresAt) && timestamp(item.serverTime);
}
