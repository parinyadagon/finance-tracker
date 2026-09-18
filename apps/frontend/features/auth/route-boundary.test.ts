import { describe, expect, it } from "vitest";

import { APIError } from "@/lib/api/error";

import { classifyProtectedSessionFailure } from "./route-boundary";

describe("protected session route boundary", () => {
  it.each([
    APIError.http(401, "UNAUTHENTICATED"),
    APIError.protocol(401),
  ])("redirects only an explicit 401 to login", (error) => {
    expect(classifyProtectedSessionFailure(error)).toEqual({
      kind: "redirect-login",
    });
  });

  it("preserves the safe request ID for a recoverable API failure", () => {
    expect(
      classifyProtectedSessionFailure(
        APIError.http(503, "INTERNAL_ERROR", {}, "request-safe-123"),
      ),
    ).toEqual({
      kind: "unavailable",
      requestId: "request-safe-123",
    });
  });

  it.each([APIError.network(), APIError.protocol(500)])(
    "keeps non-authentication transport failures recoverable",
    (error) => {
      expect(classifyProtectedSessionFailure(error)).toEqual({
        kind: "unavailable",
      });
    },
  );

  it("does not hide programming failures", () => {
    const failure = new Error("unexpected implementation failure");
    expect(classifyProtectedSessionFailure(failure)).toEqual({
      kind: "unexpected",
      error: failure,
    });
  });
});
