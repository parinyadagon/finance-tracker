import { isAPIError } from "@/lib/api/error";

type RedirectLoginFailure = { kind: "redirect-login" };

type UnavailableSessionFailure = { kind: "unavailable"; requestId?: string };

type UnexpectedSessionFailure = { kind: "unexpected"; error: unknown };

export type ProtectedSessionFailure =
  | RedirectLoginFailure
  | UnavailableSessionFailure
  | UnexpectedSessionFailure;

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
