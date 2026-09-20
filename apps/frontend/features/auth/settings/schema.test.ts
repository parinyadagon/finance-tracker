import { describe, expect, it } from "vitest";

import { changePasswordFormSchema } from "./schema";

describe("Change Password form schema", () => {
  it("matches Backend Unicode boundaries without trimming the password", () => {
    for (const [password, accepted] of [
      ["ก".repeat(11), false],
      ["ก".repeat(12), true],
      ["🙂".repeat(128), true],
      ["🙂".repeat(129), false],
    ] as const) {
      expect(changePasswordFormSchema.safeParse({ password }).success).toBe(
        accepted,
      );
    }

    const password = " password12 ";
    expect(changePasswordFormSchema.parse({ password })).toEqual({ password });
    expect(changePasswordFormSchema.parse({ password: " ".repeat(12) })).toEqual(
      { password: " ".repeat(12) },
    );
  });
});
