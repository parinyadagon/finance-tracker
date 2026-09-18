import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import { loadSignUpPageState } from "./page-state";

describe("Sign Up page state", () => {
  it("redirects an authenticated visitor without reading availability", async () => {
    const readAvailability = vi.fn();
    await expect(
      loadSignUpPageState(
        () => Promise.resolve({ username: "alice", email: "alice@example.com" }),
        readAvailability,
      ),
    ).resolves.toEqual({ kind: "authenticated" });
    expect(readAvailability).not.toHaveBeenCalled();
  });

  it.each([
    [true, "enabled"],
    [false, "disabled"],
  ] as const)("returns %s availability as %s", async (enabled, kind) => {
    await expect(
      loadSignUpPageState(
        () => Promise.reject(APIError.http(401, "UNAUTHENTICATED")),
        () => Promise.resolve({ enabled }),
      ),
    ).resolves.toEqual({ kind });
  });

  it("returns a safe unavailable state for transport failures", async () => {
    await expect(
      loadSignUpPageState(
        () =>
          Promise.reject(
            APIError.http(503, "INTERNAL_ERROR", {}, "request-safe"),
          ),
        vi.fn(),
      ),
    ).resolves.toEqual({ kind: "unavailable", requestId: "request-safe" });
  });

  it("does not hide programming errors", async () => {
    const error = new Error("implementation defect");
    await expect(
      loadSignUpPageState(() => Promise.reject(error), vi.fn()),
    ).rejects.toBe(error);
  });
});
