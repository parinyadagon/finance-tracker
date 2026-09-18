import { describe, expect, it, vi } from "vitest";

import { readSignUpAvailability, submitSignUp } from "./api";

describe("Sign Up API", () => {
  it("reads availability through the shared transport", async () => {
    const requestJSON = vi.fn().mockResolvedValue({ enabled: true });

    await expect(readSignUpAvailability({ requestJSON })).resolves.toEqual({
      enabled: true,
    });
    expect(requestJSON).toHaveBeenCalledWith("/api/auth/sign-up", {
      method: "GET",
      session: "public",
      validate: expect.any(Function),
    });
  });

  it("never sends confirmPassword to the Backend", async () => {
    const requestJSON = vi.fn().mockResolvedValue({
      username: "alice",
      email: "alice@example.com",
    });

    await submitSignUp(
      {
        username: "alice",
        email: "alice@example.com",
        password: "password1234",
        confirmPassword: "password1234",
      },
      { requestJSON },
    );

    expect(requestJSON).toHaveBeenCalledWith("/api/auth/sign-up", {
      method: "POST",
      session: "public",
      body: {
        username: "alice",
        email: "alice@example.com",
        password: "password1234",
      },
      validate: expect.any(Function),
    });
  });
});
