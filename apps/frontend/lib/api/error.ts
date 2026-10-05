import type { ErrorResponse } from "@/lib/api/generated/platform";
import type { AccountSummaryResponse, TransactionDetailResponse } from "@/lib/api/generated/ledger";
import { isAccountSummary } from "./account";
import { isTransactionDetail, safeTransactionDetail } from "./transaction";

export type FieldErrors = Record<string, string[]>;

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
  ) {
    return new HTTPAPIError(status, code, fieldErrors, requestId, currentAccount, currentTransaction);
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

function isFieldErrors(value: unknown): value is FieldErrors {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  return Object.values(value).every(
    (messages) =>
      Array.isArray(messages) &&
      messages.every((message) => typeof message === "string"),
  );
}

function isErrorResponse(
  value: unknown,
  responseRequestId: string | null,
): value is ErrorResponse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const envelope = value as Record<string, unknown>;
  return (
    typeof envelope.code === "string" &&
    /^[A-Z][A-Z0-9_]*$/.test(envelope.code) &&
    typeof envelope.message === "string" &&
    isFieldErrors(envelope.fieldErrors) &&
    typeof envelope.requestId === "string" &&
    envelope.requestId.length > 0 &&
    responseRequestId !== null &&
    envelope.requestId === responseRequestId
  );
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

  return APIError.http(
    response.status,
    payload.code,
    payload.fieldErrors,
    payload.requestId,
    response.status === 409 && payload.code === "RESOURCE_CONFLICT" &&
      "currentVersion" in payload && "currentAccount" in payload &&
      isAccountSummary(payload.currentAccount) && payload.currentVersion === payload.currentAccount.version
      ? {
        id: payload.currentAccount.id,
        name: payload.currentAccount.name,
        type: payload.currentAccount.type,
        openingBalanceMinor: payload.currentAccount.openingBalanceMinor,
        balanceMinor: payload.currentAccount.balanceMinor,
        trackingStartDate: payload.currentAccount.trackingStartDate,
        version: payload.currentAccount.version,
        hasBeenUsed: payload.currentAccount.hasBeenUsed,
      }
      : undefined,
    response.status === 409 && payload.code === "RESOURCE_CONFLICT" &&
      "currentVersion" in payload && "currentTransaction" in payload &&
      isTransactionDetail(payload.currentTransaction) && payload.currentVersion === payload.currentTransaction.version
      ? safeTransactionDetail(payload.currentTransaction) : undefined,
  );
}
