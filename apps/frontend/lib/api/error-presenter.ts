import { isAPIError, type FieldErrors } from "./error";

export type ErrorCategory =
  | "validation"
  | "authentication"
  | "forbidden"
  | "rate-limited"
  | "unavailable"
  | "unknown";

export type PresentedAPIError = {
  category: ErrorCategory;
  message: string;
  retryable: boolean;
  fieldErrors: FieldErrors;
  requestId?: string;
};

const messages: Record<ErrorCategory, string> = {
  validation: "ข้อมูลบางรายการไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง",
  authentication: "ไม่สามารถยืนยันตัวตนได้ กรุณาตรวจสอบข้อมูลแล้วลองใหม่",
  forbidden: "คุณไม่มีสิทธิ์ดำเนินการนี้",
  "rate-limited": "มีการลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
  unavailable: "ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง",
  unknown: "ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง",
};

export function presentAPIError(error: unknown): PresentedAPIError {
  if (!isAPIError(error)) {
    return presentation("unknown");
  }

  if (
    error.kind === "http" &&
    (error.code === "VALIDATION_ERROR" || error.status === 422)
  ) {
    return presentation("validation", error.fieldErrors, error.requestId);
  }
  if (
    error.kind === "http" &&
    (error.code === "UNAUTHENTICATED" || error.status === 401)
  ) {
    return presentation("authentication", {}, error.requestId);
  }
  if (error.kind === "http" && error.status === 403) {
    return presentation("forbidden", {}, error.requestId);
  }
  if (
    error.kind === "http" &&
    (error.code === "RATE_LIMITED" || error.status === 429)
  ) {
    return presentation("rate-limited", {}, error.requestId, true);
  }
  if (
    error.kind === "network" ||
    ((error.kind === "http" || error.kind === "protocol") &&
      error.status !== undefined &&
      error.status >= 500)
  ) {
    return presentation(
      "unavailable",
      {},
      error.kind === "http" ? error.requestId : undefined,
      true,
    );
  }

  return presentation(
    "unknown",
    {},
    error.kind === "http" ? error.requestId : undefined,
  );
}

function presentation(
  category: ErrorCategory,
  fieldErrors: FieldErrors = {},
  requestId?: string,
  retryable = false,
): PresentedAPIError {
  return {
    category,
    message: messages[category],
    retryable,
    fieldErrors,
    requestId,
  };
}
