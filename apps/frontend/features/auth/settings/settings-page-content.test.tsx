import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { AuthenticatedUserProvider } from "@/providers/authenticated-user-provider";
import { server } from "@/test/mocks/server";

import { SettingsPageContent } from "./settings-page-content";

const origin = "http://localhost";
const csrfToken = "a".repeat(43);

describe("SettingsPageContent", () => {
  it("shows a read-only profile and changes only the new password", async () => {
    let bootstrapCount = 0;
    const receivedBodies: unknown[] = [];
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/auth/change-password`, async ({ request }) => {
        receivedBodies.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(
      <AuthenticatedUserProvider
        session={{ username: "alice", email: "alice@example.com" }}
      >
        <SettingsPageContent navigate={navigate} />
      </AuthenticatedUserProvider>,
    );

    expect(screen.getByRole("heading", { name: "การตั้งค่า" })).toBeVisible();
    expect(screen.getByRole("link", { name: "จัดการบัญชีการเงิน" })).toHaveAttribute("href", "/settings/accounts");
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toHaveValue("alice");
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toHaveAttribute("readonly");
    expect(screen.getByLabelText("อีเมล")).toHaveValue("alice@example.com");
    expect(screen.getByLabelText("อีเมล")).toHaveAttribute("readonly");
    expect(screen.queryByLabelText(/รหัสผ่านปัจจุบัน/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/ยืนยันรหัสผ่าน/)).not.toBeInTheDocument();
    expect(screen.queryByText(/กู้|รีเซ็ต/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    const password = screen.getByLabelText("รหัสผ่านใหม่");
    await user.type(password, " password12 ");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));

    expect(receivedBodies).toEqual([{ password: " password12 " }]);
    expect(navigate).toHaveBeenLastCalledWith("/login");

    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    await user.type(screen.getByLabelText("รหัสผ่านใหม่"), " password12 ");
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    expect(bootstrapCount).toBe(2);
  });

  it("associates and focuses the client-side password error", async () => {
    const user = userEvent.setup();
    render(
      <AuthenticatedUserProvider
        session={{ username: "alice", email: "alice@example.com" }}
      >
        <SettingsPageContent navigate={vi.fn()} />
      </AuthenticatedUserProvider>,
    );

    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));
    const password = screen.getByLabelText("รหัสผ่านใหม่");
    await user.type(password, "ก".repeat(11));
    await user.click(screen.getByRole("button", { name: "เปลี่ยนรหัสผ่าน" }));

    const error = await screen.findByText("รหัสผ่านต้องมีอย่างน้อย 12 ตัวอักษร");
    expect(error).toHaveAttribute("id", "settings-new-password-error");
    expect(password).toHaveAttribute(
      "aria-describedby",
      "settings-new-password-help settings-new-password-error",
    );
    expect(password).toHaveFocus();
  });
});
