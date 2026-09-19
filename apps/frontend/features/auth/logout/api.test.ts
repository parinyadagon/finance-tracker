import { describe, expect, it, vi } from "vitest";

import { submitLogout } from "./api";

describe("Logout API", () => {
  it("uses the shared required-session void transport", async () => {
    const requestVoid = vi.fn().mockResolvedValue(undefined);
    await submitLogout({ requestVoid });
    expect(requestVoid).toHaveBeenCalledWith("/api/auth/logout", {
      method: "POST",
      session: "required",
    });
  });
});
