import type { CurrentSessionResponse } from "@/lib/api/generated/auth";
import { isAPIError } from "@/lib/api/error";

export type LoginPageState =
  | { kind: "authenticated" }
  | { kind: "ready" }
  | { kind: "unavailable"; requestId?: string };

type ReadSession = () => Promise<CurrentSessionResponse>;

export async function loadLoginPageState(
  readSession: ReadSession,
): Promise<LoginPageState> {
  try {
    await readSession();
    return { kind: "authenticated" };
  } catch (error) {
    if (!isAPIError(error)) {
      throw error;
    }
    if (
      (error.kind === "http" || error.kind === "protocol") &&
      error.status === 401
    ) {
      return { kind: "ready" };
    }
    return {
      kind: "unavailable",
      requestId: error.kind === "http" ? error.requestId : undefined,
    };
  }
}
