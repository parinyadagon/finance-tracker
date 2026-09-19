import { describe, expect, it, vi } from "vitest";

import { readSignUpAvailability } from "./server";

describe("server Sign Up API", () => {
  it("uses the shared server transport and validates availability", async () => {
    const requestJSON = vi.fn().mockResolvedValue({ enabled: false });
    await expect(readSignUpAvailability({ requestJSON })).resolves.toEqual({
      enabled: false,
    });
    expect(requestJSON).toHaveBeenCalledWith("/api/auth/sign-up", {
      validate: expect.any(Function),
    });
  });
});
