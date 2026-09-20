import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";

import { ChangePasswordForm } from "./change-password-form";

describe("ChangePasswordForm", () => {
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
});
