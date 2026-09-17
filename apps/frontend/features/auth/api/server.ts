import "server-only";

import type { CurrentSessionResponse } from "@/lib/api/generated/auth";
import {
  requestServerJSON,
  type ServerTransport,
} from "@/lib/api/server";

function isCurrentSessionResponse(
  value: unknown,
): value is CurrentSessionResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "username" in value &&
    typeof value.username === "string" &&
    "email" in value &&
    typeof value.email === "string"
  );
}

export function readCurrentSession(
  transport: Pick<ServerTransport, "requestJSON"> = {
    requestJSON: requestServerJSON,
  },
): Promise<CurrentSessionResponse> {
  return transport.requestJSON("/api/auth/session", {
    validate: isCurrentSessionResponse,
  });
}
