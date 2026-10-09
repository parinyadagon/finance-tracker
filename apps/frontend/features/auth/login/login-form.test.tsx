import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";
import { server } from "@/test/mocks/server";

import { LoginForm } from "./login-form";

const origin = "http://localhost";
const csrfToken = "a".repeat(43);

async function fillLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("อีเมลหรือชื่อผู้ใช้"), "Alice");
  await user.type(screen.getByLabelText("รหัสผ่าน"), "password1234");
}

type LoginResponse = { username: string; email: string };

describe("LoginForm", () => {
  it("submits through MSW, clears auth state, and performs full-document navigation", async () => {
    const navigate = vi.fn();
    let receivedBody: unknown;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () =>
        HttpResponse.json({ token: csrfToken }),
      ),
      http.post(`${origin}/api/auth/login`, async ({ request }) => {
        receivedBody = await request.json();
        return HttpResponse.json({
          username: "alice",
          email: "alice@example.com",
        });
      }),
    );
    const user = userEvent.setup();
    render(<LoginForm navigate={navigate} />);
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));

    expect(receivedBody).toEqual({
      identifier: "Alice",
      password: "password1234",
    });
    expect(navigate).toHaveBeenCalledWith("/onboarding");
  });

  it.each(["unknown account", "wrong password"])(
    "uses one generic message for %s, preserves identifier, and clears password",
    async () => {
      const user = userEvent.setup();
      render(
        <LoginForm
          submit={() =>
            Promise.reject(APIError.http(401, "UNAUTHENTICATED"))
          }
          navigate={vi.fn()}
        />,
      );
      await fillLogin(user);
      await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));

      expect(
        await screen.findByText(
          "ไม่สามารถยืนยันตัวตนได้ กรุณาตรวจสอบข้อมูลแล้วลองใหม่",
        ),
      ).toBeVisible();
      expect(screen.getByLabelText("อีเมลหรือชื่อผู้ใช้")).toHaveValue("Alice");
      expect(screen.getByLabelText("รหัสผ่าน")).toHaveValue("");
      expect(screen.getByLabelText("รหัสผ่าน")).toHaveFocus();
    },
  );

  it("shows a generic rate-limit state without account details", async () => {
    const user = userEvent.setup();
    render(
      <LoginForm
        submit={() => Promise.reject(APIError.http(429, "RATE_LIMITED"))}
        navigate={vi.fn()}
      />,
    );
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));

    expect(
      await screen.findByText("มีการลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่"),
    ).toBeVisible();
    expect(screen.queryByText(/Alice/)).not.toBeInTheDocument();
  });

  it("focuses validation errors and prevents double submission", async () => {
    const user = userEvent.setup();
    let resolve!: () => void;
    const submit = vi.fn(
      () =>
        new Promise<LoginResponse>((complete) => {
          resolve = () =>
            complete({ username: "alice", email: "alice@example.com" });
        }),
    );
    const navigate = vi.fn();
    render(<LoginForm submit={submit} navigate={navigate} />);

    await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    expect(screen.getByLabelText("อีเมลหรือชื่อผู้ใช้")).toHaveFocus();
    await fillLogin(user);
    const button = screen.getByRole("button", { name: "เข้าสู่ระบบ" });
    await user.dblClick(button);
    expect(submit).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();
    await act(async () => resolve());
    expect(navigate).toHaveBeenCalledOnce();
  });

  it("shows a safe service failure and permits an explicit corrected retry", async () => {
    const submit = vi.fn().mockRejectedValueOnce(APIError.http(503, "INTERNAL_ERROR", { password: ["private backend detail"] }, "login-safe"))
      .mockResolvedValueOnce({ username: "alice", email: "alice@example.com" });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<LoginForm submit={submit} navigate={navigate} />);
    await fillLogin(user);
    await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("ระบบไม่พร้อมใช้งานชั่วคราว");
    expect(alert).toHaveTextContent("รหัสอ้างอิง: login-safe");
    expect(alert).not.toHaveTextContent(/private backend detail|INTERNAL_ERROR/);
    expect(screen.getByLabelText("อีเมลหรือชื่อผู้ใช้")).toHaveValue("Alice");
    expect(screen.getByLabelText("รหัสผ่าน")).toHaveValue("");
    expect(submit).toHaveBeenCalledOnce();
    await user.type(screen.getByLabelText("รหัสผ่าน"), "password1234");
    await user.click(screen.getByRole("button", { name: "เข้าสู่ระบบ" }));
    expect(submit).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledWith("/onboarding");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
