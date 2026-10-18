import { validate as currentSession } from "@/lib/api/generated/validators/current-session.mjs";
import { validate as login } from "@/lib/api/generated/validators/login-response.mjs";
import { validate as signUp } from "@/lib/api/generated/validators/sign-up-response.mjs";
import { validate as availability } from "@/lib/api/generated/validators/sign-up-availability.mjs";
import { validate as csrf } from "@/lib/api/generated/validators/csrf-response.mjs";
import { validate as health } from "@/lib/api/generated/validators/health-response.mjs";
import { validate as error } from "@/lib/api/generated/validators/error-response.mjs";
import { validate as readiness } from "@/lib/api/generated/validators/readiness-error.mjs";
import * as baseline from "@/test/fixtures/auth-platform-baseline";
import { directCases, jsonCases, requestId } from "@/tools/auth-platform-fixtures.mjs";

type Guard = (value: unknown) => boolean;
export const originals: Record<string, Guard> = {
  "current-session": baseline.isCurrentSessionResponse,
  "login-response": baseline.isLoginResponse,
  "sign-up-response": baseline.isSignUpResponse,
  "sign-up-availability": baseline.isSignUpAvailabilityResponse,
  "csrf-response": baseline.isCSRFResponse,
  "health-response": baseline.isSuccessPayload,
  "error-response": (value) => baseline.isErrorResponse(value, requestId),
  "readiness-error": (value) => baseline.isReadinessError(value, requestId),
};
export const generated: Record<string, Guard> = {
  "current-session": currentSession,
  "login-response": login,
  "sign-up-response": signUp,
  "sign-up-availability": availability,
  "csrf-response": csrf,
  "health-response": health,
  "error-response": (value) => error(value) && value.requestId === requestId,
  "readiness-error": (value) => readiness(value) && value.requestId === requestId,
};

export function evaluateAuthPlatform() {
  return [...jsonCases, ...directCases()].map(({ guard, name, value, accepted }) => ({
    name: `${guard} ${name}`, expected: accepted,
    baseline: originals[guard](value), production: generated[guard](value),
  }));
}
