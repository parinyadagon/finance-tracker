import { act, render, screen, waitFor } from "@testing-library/react";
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
      await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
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

    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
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

    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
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
  it("clears the password on close and clears validation on new input", async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm />);
    const trigger = screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" });
    await user.click(trigger);
    await user.type(screen.getByLabelText("รหัสผ่านใหม่"), "short");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    expect(await screen.findByText("รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร")).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(screen.getByLabelText("รหัสผ่านใหม่")).toHaveValue("");
    await user.type(screen.getByLabelText("รหัสผ่านใหม่"), "a");
    expect(screen.queryByText("รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร")).not.toBeInTheDocument();
  });

  it("keeps an unknown outcome visible on Settings and when reopening with a blank password", async () => {
    const user = userEvent.setup();
    render(<ChangePasswordForm submit={() => Promise.reject(APIError.network())} />);
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    await user.type(screen.getByLabelText("รหัสผ่านใหม่"), "password1234");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ยังยืนยันผลการเปลี่ยนรหัสผ่านไม่ได้");
    await user.click(screen.getByRole("button", { name: "ปิด" }));
    expect(screen.getByRole("alert")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByLabelText("รหัสผ่านใหม่")).toHaveValue("");
  });

  it("locks password and dismissal during submit, retains the dialog on failure", async () => {
    let reject!: (error: unknown) => void;
    const submit = vi.fn(() => new Promise<void>((_done, fail) => { reject = fail; }));
    const user = userEvent.setup();
    render(<ChangePasswordForm submit={submit} />);
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    await user.type(screen.getByLabelText("รหัสผ่านใหม่"), "password1234");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("รหัสผ่านใหม่")).toBeDisabled();
    expect(screen.getByRole("button", { name: "ปิดหน้าต่าง" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "ปิด" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => reject(APIError.network()));
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.getByLabelText("รหัสผ่านใหม่")).toBeEnabled();
    expect(screen.getByLabelText("รหัสผ่านใหม่")).toHaveValue("password1234");
  });

});
