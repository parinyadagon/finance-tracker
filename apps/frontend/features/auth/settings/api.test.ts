import { describe, expect, it, vi } from "vitest";

import { submitPasswordChange } from "./api";

describe("Change Password API", () => {
  it("submits only the generated password contract in required-session mode", async () => {
    const requestVoid = vi.fn().mockResolvedValue(undefined);

    await submitPasswordChange(
      { password: " password12 " },
      { requestVoid },
    );

    expect(requestVoid).toHaveBeenCalledWith("/api/auth/change-password", {
      method: "POST",
      session: "required",
      body: { password: " password12 " },
    });
  });
});
