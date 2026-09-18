import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SignUpPageContent } from "./sign-up-page-content";

describe("SignUpPageContent", () => {
  it("shows a disabled alert and Login link instead of the form", () => {
    render(<SignUpPageContent enabled={false} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "ขณะนี้ปิดรับสมัครบัญชีใหม่",
    );
    expect(screen.getByRole("link", { name: "ไปหน้าเข้าสู่ระบบ" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(screen.queryByLabelText("ชื่อผู้ใช้")).not.toBeInTheDocument();
  });

  it("shows the Thai Sign Up form when registration is enabled", () => {
    render(<SignUpPageContent enabled />);

    expect(
      screen.getByRole("heading", { name: "สร้างบัญชีใหม่" }),
    ).toBeVisible();
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toBeVisible();
    expect(screen.getByRole("link", { name: "เข้าสู่ระบบ" })).toHaveAttribute(
      "href",
      "/login",
    );
  });
});
