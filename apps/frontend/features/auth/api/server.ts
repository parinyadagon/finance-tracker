import "server-only";

import { validate as isCurrentSessionResponse } from "@/lib/api/generated/validators/current-session.mjs";
import { validate as isSignUpAvailabilityResponse } from "@/lib/api/generated/validators/sign-up-availability.mjs";
import type {
  CurrentSessionResponse,
  SignUpAvailabilityResponse,
} from "@/lib/api/generated/auth";
import {
  requestServerJSON,
  type ServerTransport,
} from "@/lib/api/server";

export function readCurrentSession(
  transport: Pick<ServerTransport, "requestJSON"> = {
    requestJSON: requestServerJSON,
  },
): Promise<CurrentSessionResponse> {
  return transport.requestJSON("/api/auth/session", {
    validate: isCurrentSessionResponse,
  });
}

export function readSignUpAvailability(
  transport: Pick<ServerTransport, "requestJSON"> = {
    requestJSON: requestServerJSON,
  },
): Promise<SignUpAvailabilityResponse> {
  return transport.requestJSON("/api/auth/sign-up", {
    validate: isSignUpAvailabilityResponse,
  });
}
