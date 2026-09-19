import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LoginPageContent } from "./login-page-content";

describe("LoginPageContent", () => {
  it("shows the Login form and Sign Up link", () => {
    render(<LoginPageContent />);
    expect(screen.getByRole("heading", { name: "เข้าสู่ระบบ" })).toBeVisible();
    expect(screen.getByLabelText("อีเมลหรือชื่อผู้ใช้")).toHaveAttribute(
      "autocomplete",
      "username",
    );
    expect(screen.getByLabelText("รหัสผ่าน")).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    expect(screen.getByRole("link", { name: "สร้างบัญชีใหม่" })).toHaveAttribute(
      "href",
      "/sign-up",
    );
  });
});
