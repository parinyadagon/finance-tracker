import { validate as validateErrorResponse } from "@/lib/api/generated/validators/error-response.mjs";
import type { ErrorResponse } from "@/lib/api/generated/platform";
import type { AccountSummaryResponse, ManagedAccountConflictResponse, ManagedCategoryConflictResponse, TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { validate as isManagedConflict } from "@/lib/api/generated/validators/managed-account-conflict.mjs";
import { validate as isCategoryConflict } from "@/lib/api/generated/validators/managed-category-conflict.mjs";
import { safeCategory } from "./category";
import { isAccountSummary, safeAccount, safeManagedAccount } from "./account";
import { isTransactionDetail, safeTransactionDetail } from "./transaction";

export type FieldErrors = ErrorResponse["fieldErrors"];
export type ManagedAccountConflict = Pick<ManagedAccountConflictResponse, "asOf" | "currentAccount" | "currentVersion" | "reason">;
export type ManagedCategoryConflict = Pick<ManagedCategoryConflictResponse, "currentCategory" | "currentVersion">;

/** A safe transport error that never retains raw response or configuration data. */
export class APIError extends Error {
  protected constructor(kind: "http" | "network" | "protocol") {
    super(`API ${kind} error`);
    this.name = "APIError";
  }

  static http(
    status: number,
    code: string,
    fieldErrors: FieldErrors = {},
    requestId?: string,
    currentAccount?: AccountSummaryResponse,
    currentTransaction?: TransactionDetailResponse,
    managedAccountConflict?: ManagedAccountConflict,
    managedCategoryConflict?: ManagedCategoryConflict,
  ) {
    return new HTTPAPIError(status, code, fieldErrors, requestId, currentAccount, currentTransaction, managedAccountConflict, managedCategoryConflict);
  }

  static network() {
    return new NetworkAPIError();
  }

  static protocol(status?: number) {
    return new ProtocolAPIError(status);
  }
}

export class HTTPAPIError extends APIError {
  readonly kind = "http" as const;

  constructor(
    readonly status: number,
    readonly code: string,
    readonly fieldErrors: FieldErrors = {},
    readonly requestId?: string,
    readonly currentAccount?: AccountSummaryResponse,
    readonly currentTransaction?: TransactionDetailResponse,
    readonly managedAccountConflict?: ManagedAccountConflict,
    readonly managedCategoryConflict?: ManagedCategoryConflict,
  ) {
    super("http");
  }
}

export class NetworkAPIError extends APIError {
  readonly kind = "network" as const;

  constructor() {
    super("network");
  }
}

export class ProtocolAPIError extends APIError {
  readonly kind = "protocol" as const;

  constructor(readonly status?: number) {
    super("protocol");
  }
}

export type TypedAPIError = HTTPAPIError | NetworkAPIError | ProtocolAPIError;

export function isAPIError(error: unknown): error is TypedAPIError {
  return error instanceof APIError;
}

function isErrorResponse(
  value: unknown,
  responseRequestId: string | null,
): value is ErrorResponse {
  return validateErrorResponse(value) && responseRequestId !== null && value.requestId === responseRequestId;
}

export async function readAPIError(
  response: Response,
): Promise<HTTPAPIError | ProtocolAPIError> {
  const requestId = response.headers.get("X-Request-ID");
  const contentType = response.headers.get("Content-Type") ?? "";
  let payload: unknown;

  if (contentType.toLowerCase().startsWith("application/json")) {
    try {
      payload = await response.json();
    } catch {
      return APIError.protocol(response.status);
    }
  }

  if (!isErrorResponse(payload, requestId)) {
    return APIError.protocol(response.status);
  }

  const managedMarker = "asOf" in payload || "reason" in payload ||
    ("currentAccount" in payload && typeof payload.currentAccount === "object" && payload.currentAccount !== null && "archived" in payload.currentAccount);
  let managed: ManagedAccountConflict | undefined;
  let category: ManagedCategoryConflict | undefined;
  if ("currentCategory" in payload) {
    if (managedMarker || response.status !== 409 || !isCategoryConflict(payload) || payload.currentVersion !== payload.currentCategory.version) return APIError.protocol(response.status);
    category = { currentVersion: payload.currentVersion, currentCategory: safeCategory(payload.currentCategory) };
  }
  if (managedMarker) {
    if (response.status !== 409 || !isManagedConflict(payload) || payload.currentVersion !== payload.currentAccount.version) return APIError.protocol(response.status);
    managed = { asOf: payload.asOf, reason: payload.reason, currentVersion: payload.currentVersion, currentAccount: safeManagedAccount(payload.currentAccount) };
  }

  return APIError.http(
    response.status,
    payload.code,
    payload.fieldErrors,
    payload.requestId,
    response.status === 409 && payload.code === "RESOURCE_CONFLICT" &&
      "currentVersion" in payload && "currentAccount" in payload &&
      isAccountSummary(payload.currentAccount) && payload.currentVersion === payload.currentAccount.version
      ? safeAccount(payload.currentAccount)
      : undefined,
    response.status === 409 && payload.code === "RESOURCE_CONFLICT" &&
      "currentVersion" in payload && "currentTransaction" in payload &&
      isTransactionDetail(payload.currentTransaction) && payload.currentVersion === payload.currentTransaction.version
      ? safeTransactionDetail(payload.currentTransaction) : undefined,
    managed,
    category,
  );
}
