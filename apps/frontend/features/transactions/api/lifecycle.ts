import type { TransactionDetailResponse } from "@/lib/api/generated/ledger";
import validateDelete from "@/lib/api/generated/validators/delete-transaction.mjs";
import { requestBrowserJSON } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";
import { isTransactionDetail, isTransactionID } from "@/lib/api/transaction";

type Transport = { requestJSON: typeof requestBrowserJSON };
const transport: Transport = { requestJSON: requestBrowserJSON };
export function isUndoToken(value: unknown): value is string {
  // 32 random bytes encoded as canonical, unpadded base64url (last 2 bits zero).
  return typeof value === "string" && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
}
export const isDeleteResponse = validateDelete;
export async function deleteTransaction(id: string, version: number, signal?: AbortSignal, boundary: Transport = transport) {
  if (!isTransactionID(id)) throw APIError.http(404, "NOT_FOUND");
  try {
    const result = await boundary.requestJSON(`/api/transactions/${id}`, { method: "DELETE", session: "required", signal, body: { version }, validate: isDeleteResponse });
    return { undoToken: result.undoToken, undoExpiresAt: result.undoExpiresAt, serverTime: result.serverTime };
  } catch (error) {
    if (isAPIError(error) && error.kind === "http" && error.currentTransaction && error.currentTransaction.id.toLowerCase() !== id.toLowerCase()) throw APIError.protocol(409);
    throw error;
  }
}
export async function undoTransaction(token: string, signal?: AbortSignal, boundary: Transport = transport): Promise<TransactionDetailResponse> {
  return boundary.requestJSON("/api/transactions/undo", { method: "POST", session: "required", signal, body: { undoToken: token }, validate: isTransactionDetail });
}
