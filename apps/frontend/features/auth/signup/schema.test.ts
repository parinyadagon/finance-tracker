import { describe, expect, it } from "vitest";

import { signUpFormSchema } from "./schema";

const valid = {
  username: "Alice_01",
  email: "  Cafe\u0301@example.com  ",
  password: " password123 ",
  confirmPassword: " password123 ",
};

describe("Sign Up form schema", () => {
  it("normalizes username and email without trimming the password", () => {
    expect(signUpFormSchema.parse(valid)).toEqual({
      username: "alice_01",
      email: "Café@example.com",
      password: " password123 ",
      confirmPassword: " password123 ",
    });
  });

  it.each([
    ["eleven characters", "ก".repeat(11), false],
    ["twelve characters", "ก".repeat(12), true],
    ["128 characters", "🙂".repeat(128), true],
    ["129 characters", "🙂".repeat(129), false],
  ])("validates password at %s", (_name, password, accepted) => {
    const result = signUpFormSchema.safeParse({
      ...valid,
      password,
      confirmPassword: password,
    });
    expect(result.success).toBe(accepted);
  });

  it.each(["admin", "root", "support", "api", "1alice", "ab", "alice-name"])(
    "rejects username %s",
    (username) => {
      expect(signUpFormSchema.safeParse({ ...valid, username }).success).toBe(
        false,
      );
    },
  );

  it("rejects a confirmation that differs from the untrimmed password", () => {
    const result = signUpFormSchema.safeParse({
      ...valid,
      confirmPassword: "password123",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === "confirmPassword")).toBe(true);
    }
  });
});
