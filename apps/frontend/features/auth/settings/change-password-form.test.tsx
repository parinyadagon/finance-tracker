import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";
import { subscribeBrowserSessionReset } from "@/lib/api/browser";

import { ChangePasswordForm } from "./change-password-form";

describe("ChangePasswordForm", () => {
  it("resets user-scoped state before navigating after password change", async () => {
    const events: string[] = [];
    const unsubscribe = subscribeBrowserSessionReset(() => events.push("reset"));
    try {
      const user = userEvent.setup();
      render(<ChangePasswordForm submit={vi.fn().mockResolvedValue(undefined)} navigate={() => events.push("navigate")} />);
      await user.type(screen.getByLabelText("รหัสผ่านใหม่"), "password1234");
      await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
      expect(events).toEqual(["reset", "navigate"]);
    } finally { unsubscribe(); }
  });
  it("maps a Backend password validation error to the password field", async () => {
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(
      <ChangePasswordForm
        submit={() =>
          Promise.reject(
            APIError.http(422, "VALIDATION_ERROR", {
              password: ["invalid"],
            }),
          )
        }
        navigate={navigate}
      />,
    );

    const password = screen.getByLabelText("รหัสผ่านใหม่");
    await user.type(password, "password1234");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));

    expect(
      await screen.findByText("รหัสผ่านต้องมีความยาว 12–128 ตัวอักษร"),
    ).toBeVisible();
    expect(password).toHaveFocus();
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByText("invalid")).not.toBeInTheDocument();
  });

  it.each([
    [
      "server failure",
      APIError.http(503, "INTERNAL_ERROR", {}, "request-safe"),
      "request-safe",
    ],
    ["network failure", APIError.network(), undefined],
    ["unknown failure", new Error("VERY_SECRET_PASSWORD"), undefined],
  ])("presents %s without claiming rollback or exposing secrets", async (
    _name,
    failure,
    requestId,
  ) => {
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(
      <ChangePasswordForm
        submit={() => Promise.reject(failure)}
        navigate={navigate}
      />,
    );

    await user.type(screen.getByLabelText("รหัสผ่านใหม่"), "password1234");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("ยังยืนยันผลการเปลี่ยนรหัสผ่านไม่ได้");
    expect(alert).not.toHaveTextContent(/rollback|ย้อนกลับ|VERY_SECRET/i);
    if (requestId) {
      expect(alert).toHaveTextContent(`รหัสอ้างอิง: ${requestId}`);
    } else {
      expect(alert).not.toHaveTextContent("รหัสอ้างอิง:");
    }
    expect(navigate).not.toHaveBeenCalled();
  });
});
