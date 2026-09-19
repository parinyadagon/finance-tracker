import { describe, expect, it } from "vitest";

import { loginFormSchema } from "./schema";

describe("Login form schema", () => {
  it("normalizes the identifier without changing the password", () => {
    expect(
      loginFormSchema.parse({
        identifier: "  USE\u0301R@Example.COM  ",
        password: " password with spaces ",
      }),
    ).toEqual({
      identifier: "USÉR@Example.COM",
      password: " password with spaces ",
    });
  });

  it("requires both credentials", () => {
    const result = loginFormSchema.safeParse({ identifier: " ", password: "" });
    expect(result.success).toBe(false);
  });
});
