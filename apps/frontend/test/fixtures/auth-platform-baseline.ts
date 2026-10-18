import type { CurrentSessionResponse, SignUpAvailabilityResponse, LoginResponse, SignUpResponse } from '@/lib/api/generated/auth';
import type { CSRFResponse, HealthResponse, ErrorResponse } from '@/lib/api/generated/platform';
type FieldErrors = ErrorResponse['fieldErrors'];

export function isCurrentSessionResponse(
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

export function isSignUpAvailabilityResponse(
  value: unknown,
): value is SignUpAvailabilityResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "enabled" in value &&
    typeof value.enabled === "boolean"
  );
}

export function isLoginResponse(value: unknown): value is LoginResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "username" in value &&
    typeof value.username === "string" &&
    "email" in value &&
    typeof value.email === "string"
  );
}

export function isSignUpResponse(value: unknown): value is SignUpResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "username" in value &&
    typeof value.username === "string" &&
    "email" in value &&
    typeof value.email === "string"
  );
}

export function isCSRFResponse(value: unknown): value is CSRFResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "token" in value &&
    typeof value.token === "string" &&
    /^[A-Za-z0-9_-]{43}$/.test(value.token)
  );
}

export function isSuccessPayload(value: unknown): value is HealthResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    value.status === "ok"
  );
}

export function isReadinessError(
  value: unknown,
  requestId?: string,
): value is ErrorResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const envelope = value as Record<string, unknown>;
  return (
    envelope.code === "SERVICE_NOT_READY" &&
    typeof envelope.message === "string" &&
    typeof envelope.fieldErrors === "object" &&
    envelope.fieldErrors !== null &&
    typeof envelope.requestId === "string" &&
    envelope.requestId.length > 0 &&
    envelope.requestId === requestId
  );
}

export function isFieldErrors(value: unknown): value is FieldErrors {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  return Object.values(value).every(
    (messages) =>
      Array.isArray(messages) &&
      messages.every((message) => typeof message === "string"),
  );
}

export function isErrorResponse(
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
