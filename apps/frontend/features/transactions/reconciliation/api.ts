import type { ReconcileAccountRequest, ReconciliationCreatedResponse, ReconciliationNoOpResponse, TransactionDetailResponse, UpdateAdjustmentReasonRequest } from "@/lib/api/generated/ledger";
import validateCreated from "@/lib/api/generated/validators/reconciliation-created.mjs";
import validateNoOp from "@/lib/api/generated/validators/reconciliation-no-op.mjs";
import { requestBrowserJSON } from "@/lib/api/browser";
import { APIError, isAPIError } from "@/lib/api/error";
import { isTransactionDetail, isTransactionID } from "@/lib/api/transaction";

export type ReconciliationResult = ReconciliationCreatedResponse | ReconciliationNoOpResponse;
type Transport = { requestJSON: typeof requestBrowserJSON };
const defaultTransport: Transport = { requestJSON: requestBrowserJSON };

function microsecondInstant(value: string) {
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/.exec(value)?.[1] ?? "";
  return BigInt(Date.parse(value)) * BigInt(1000) + BigInt(fraction.padEnd(6, "0").slice(3, 6));
}

export function isReconciliationResult(value: unknown): value is ReconciliationResult {
  if (!validateCreated(value) && !validateNoOp(value)) return false;
  const difference = BigInt(value.actualBalanceMinor) - BigInt(value.calculatedBalanceMinor);
  return difference === BigInt(value.differenceMinor) && (value.status === "no-op" ? difference === BigInt(0) : difference !== BigInt(0) && value.adjustment.version === 1);
}

export async function reconcileAccount(accountId: string, command: ReconcileAccountRequest, key: string, transport: Transport = defaultTransport) {
  if (!isTransactionID(accountId)) throw APIError.http(404, "NOT_FOUND");
  return transport.requestJSON(`/api/accounts/${accountId}/reconciliations`, {
    method: "POST", session: "required", body: command, idempotencyKey: key,
    validate: (value): value is ReconciliationResult => isReconciliationResult(value)
      && value.accountId.toLowerCase() === accountId.toLowerCase()
      && value.actualBalanceMinor === command.actualBalanceMinor
      && microsecondInstant(value.occurredAt) === microsecondInstant(command.occurredAt),
  });
}

export function sameAdjustmentIdentity(base: TransactionDetailResponse, latest: TransactionDetailResponse) {
  return latest.type === "adjustment" && latest.id === base.id && latest.amountMinor === base.amountMinor
    && latest.sourceAccountId === base.sourceAccountId && latest.destinationAccountId === base.destinationAccountId
    && microsecondInstant(latest.occurredAt) === microsecondInstant(base.occurredAt);
}

export async function updateAdjustmentReason(base: TransactionDetailResponse, command: UpdateAdjustmentReasonRequest, signal?: AbortSignal, transport: Transport = defaultTransport) {
  try {
    return await transport.requestJSON(`/api/transactions/${base.id}/adjustment-reason`, {
      method: "PATCH", session: "required", body: command, signal,
      validate: (value): value is TransactionDetailResponse => isTransactionDetail(value)
        && sameAdjustmentIdentity(base, value) && value.version === command.version + 1 && value.note === command.reason,
    });
  } catch (error) {
    if (isAPIError(error) && error.kind === "http" && error.currentTransaction
      && !sameAdjustmentIdentity(base, error.currentTransaction)) throw APIError.protocol(409);
    throw error;
  }
}
