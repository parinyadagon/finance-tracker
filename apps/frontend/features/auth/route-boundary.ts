import { isAPIError } from "@/lib/api/error";

export type ProtectedSessionFailure =
  | { kind: "redirect-login" }
  | { kind: "unavailable"; requestId?: string }
  | { kind: "unexpected"; error: unknown };

export function classifyProtectedSessionFailure(
  error: unknown,
): ProtectedSessionFailure {
  if (!isAPIError(error)) {
    return { kind: "unexpected", error };
  }

  if (
    (error.kind === "http" || error.kind === "protocol") &&
    error.status === 401
  ) {
    return { kind: "redirect-login" };
  }

  if (error.kind === "http" && error.requestId) {
    return { kind: "unavailable", requestId: error.requestId };
  }

  return { kind: "unavailable" };
}
