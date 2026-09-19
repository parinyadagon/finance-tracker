import { describe, expect, it } from "vitest";

import { APIError } from "@/lib/api/error";

import { loadLoginPageState } from "./page-state";

describe("Login page state", () => {
  it("redirects an authenticated visitor", async () => {
    await expect(
      loadLoginPageState(() =>
        Promise.resolve({ username: "alice", email: "alice@example.com" }),
      ),
    ).resolves.toEqual({ kind: "authenticated" });
  });

  it.each([
    APIError.http(401, "UNAUTHENTICATED"),
    APIError.protocol(401),
  ])("shows the form only for an explicit 401", async (error) => {
    await expect(
      loadLoginPageState(() => Promise.reject(error)),
    ).resolves.toEqual({ kind: "ready" });
  });

  it("shows a safe unavailable state for a server failure", async () => {
    await expect(
      loadLoginPageState(() =>
        Promise.reject(
          APIError.http(503, "INTERNAL_ERROR", {}, "request-safe"),
        ),
      ),
    ).resolves.toEqual({ kind: "unavailable", requestId: "request-safe" });
  });

  it("does not hide programming errors", async () => {
    const error = new Error("implementation defect");
    await expect(
      loadLoginPageState(() => Promise.reject(error)),
    ).rejects.toBe(error);
  });
});
