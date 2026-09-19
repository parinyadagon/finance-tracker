import { describe, expect, it, vi } from "vitest";

import { submitLogin, type LoginBrowserTransport } from "./api";

describe("Login API", () => {
  it("submits only the generated Login contract through shared transport", async () => {
    const requestJSON = vi.fn().mockResolvedValue({
      username: "alice",
      email: "alice@example.com",
    });

    await submitLogin(
      { identifier: "alice", password: "password1234" },
      { requestJSON },
    );

    expect(requestJSON).toHaveBeenCalledWith("/api/auth/login", {
      method: "POST",
      session: "public",
      body: { identifier: "alice", password: "password1234" },
      validate: expect.any(Function),
    });
  });

  it("rejects a malformed success response", async () => {
    const transport: LoginBrowserTransport = {
      async requestJSON(_path, request) {
        const payload = { username: "alice", token: "secret" };
        if (!request.validate(payload)) throw new Error("invalid payload");
        return payload;
      },
    };
    await expect(
      submitLogin(
        { identifier: "alice", password: "password1234" },
        transport,
      ),
    ).rejects.toThrow("invalid payload");
  });
});
