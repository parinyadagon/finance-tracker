import { describe, expect, it } from "vitest";

import { APIError, readAPIError } from "./error";
import { presentAPIError } from "./error-presenter";

function errorResponse(
  payload: unknown,
  status = 400,
  requestId = "request-123",
) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "X-Request-ID": requestId,
    },
  });
}

describe("readAPIError", () => {
  it("retains only a validated latest account on a version conflict", async () => {
    const currentAccount = { id: "account-1", name: "เงินสด", type: "cash", openingBalanceMinor: "0", balanceMinor: "50000", trackingStartDate: "2026-09-24", version: 2, hasBeenUsed: true };
    const error = await readAPIError(errorResponse({
      code: "RESOURCE_CONFLICT", message: "raw backend message", fieldErrors: {}, requestId: "request-123",
      currentVersion: 2, currentAccount: { ...currentAccount, secret: "must not retain" },
    }, 409));

    expect(error).toMatchObject({ kind: "http", currentAccount });
    expect(JSON.stringify(error)).not.toContain("secret");
    expect(JSON.stringify(error)).not.toContain("raw backend message");
  });

  it("ignores malformed conflict details", async () => {
    const error = await readAPIError(errorResponse({
      code: "RESOURCE_CONFLICT", message: "raw backend message", fieldErrors: {}, requestId: "request-123",
      currentVersion: 2, currentAccount: { id: "account-1", version: 2, name: "sensitive" },
    }, 409));
    expect(error).toMatchObject({ kind: "http", status: 409 });
    expect(error).not.toHaveProperty("currentAccount", expect.anything());
    expect(JSON.stringify(error)).not.toContain("sensitive");
  });

  it("returns a safe typed HTTP error for a valid envelope", async () => {
    const error = await readAPIError(
      errorResponse({
        code: "VALIDATION_ERROR",
        message: "raw backend message",
        fieldErrors: { email: ["รูปแบบอีเมลไม่ถูกต้อง"] },
        requestId: "request-123",
      }),
    );

    expect(error).toMatchObject({
      kind: "http",
      status: 400,
      code: "VALIDATION_ERROR",
      fieldErrors: { email: ["รูปแบบอีเมลไม่ถูกต้อง"] },
      requestId: "request-123",
    });
    expect(error.message).not.toContain("raw backend message");
    expect(JSON.stringify(error)).not.toContain("raw backend message");
  });

  it.each([
    ["malformed envelope", { message: "sensitive" }, "request-123"],
    [
      "request ID mismatch",
      {
        code: "INTERNAL_ERROR",
        message: "sensitive",
        fieldErrors: {},
        requestId: "different-request",
      },
      "request-123",
    ],
  ])("returns a protocol error for %s", async (_name, payload, requestId) => {
    const error = await readAPIError(errorResponse(payload, 500, requestId));

    expect(error).toMatchObject({ kind: "protocol", status: 500 });
    expect(error).not.toHaveProperty("requestId");
    expect(JSON.stringify(error)).not.toContain("sensitive");
  });
});

describe("presentAPIError", () => {
  it.each([
    [
      APIError.http(422, "VALIDATION_ERROR", { email: ["required"] }, "req-1"),
      "validation",
      "ข้อมูลบางรายการไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง",
      false,
    ],
    [
      APIError.http(401, "UNAUTHENTICATED"),
      "authentication",
      "ไม่สามารถยืนยันตัวตนได้ กรุณาตรวจสอบข้อมูลแล้วลองใหม่",
      false,
    ],
    [
      APIError.http(403, "FORBIDDEN"),
      "forbidden",
      "คุณไม่มีสิทธิ์ดำเนินการนี้",
      false,
    ],
    [
      APIError.http(429, "RATE_LIMITED"),
      "rate-limited",
      "มีการลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่",
      true,
    ],
    [
      APIError.network(),
      "unavailable",
      "ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง",
      true,
    ],
    [
      APIError.http(503, "INTERNAL_ERROR"),
      "unavailable",
      "ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง",
      true,
    ],
    [
      APIError.protocol(502),
      "unavailable",
      "ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง",
      true,
    ],
    [
      APIError.protocol(),
      "unknown",
      "ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง",
      false,
    ],
  ])(
    "presents recovery category %#",
    (error, category, message, retryable) => {
      expect(presentAPIError(error)).toMatchObject({
        category,
        message,
        retryable,
      });
    },
  );

  it("preserves safe field errors and request ID", () => {
    const presented = presentAPIError(
      APIError.http(
        422,
        "VALIDATION_ERROR",
        { username: ["required"] },
        "req-2",
      ),
    );

    expect(presented.fieldErrors).toEqual({ username: ["required"] });
    expect(presented.requestId).toBe("req-2");
  });

  it("does not expose messages from unknown errors", () => {
    expect(presentAPIError(new Error("database password"))).toMatchObject({
      category: "unknown",
      message: "ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง",
    });
  });
});
