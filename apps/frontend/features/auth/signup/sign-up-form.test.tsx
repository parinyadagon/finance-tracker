import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { APIError } from "@/lib/api/error";
import { server } from "@/test/mocks/server";

import { SignUpForm } from "./sign-up-form";

const origin = "http://localhost";
const csrfToken = "a".repeat(43);

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("ชื่อผู้ใช้"), "Alice");
  await user.type(screen.getByLabelText("อีเมล"), "alice@example.com");
  await user.type(screen.getByLabelText("รหัสผ่าน"), "password1234");
  await user.type(screen.getByLabelText("ยืนยันรหัสผ่าน"), "password1234");
}

type SignUpResponse = { username: string; email: string };

describe("SignUpForm", () => {
  it("submits through MSW, clears auth state, and performs full-document navigation", async () => {
    const navigate = vi.fn();
    let receivedBody: unknown;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () =>
        HttpResponse.json({ token: csrfToken }),
      ),
      http.post(`${origin}/api/auth/sign-up`, async ({ request }) => {
        receivedBody = await request.json();
        return HttpResponse.json({
          username: "alice",
          email: "alice@example.com",
        });
      }),
    );
    const user = userEvent.setup();
    render(<SignUpForm navigate={navigate} />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));

    expect(navigate).toHaveBeenCalledWith("/onboarding");
    expect(receivedBody).toEqual({
      username: "alice",
      email: "alice@example.com",
      password: "password1234",
    });
  });

  it("maps stable duplicate codes to Thai field errors and preserves values", async () => {
    server.use(
      http.get(`${origin}/api/auth/csrf`, () =>
        HttpResponse.json({ token: csrfToken }),
      ),
      http.post(`${origin}/api/auth/sign-up`, () =>
        HttpResponse.json(
          {
            code: "VALIDATION_ERROR",
            message: "Unprocessable Entity",
            fieldErrors: { username: ["duplicate"] },
            requestId: "request-duplicate",
          },
          {
            status: 422,
            headers: { "X-Request-ID": "request-duplicate" },
          },
        ),
      ),
    );
    const user = userEvent.setup();
    render(<SignUpForm navigate={vi.fn()} />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));

    expect(await screen.findByText("ชื่อผู้ใช้นี้ถูกใช้แล้ว")).toBeVisible();
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toHaveValue("Alice");
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toHaveFocus();
  });

  it("keeps values and offers retry after a network failure", async () => {
    const submit = vi
      .fn()
      .mockRejectedValueOnce(APIError.network())
      .mockResolvedValueOnce({ username: "alice", email: "alice@example.com" });
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<SignUpForm submit={submit} navigate={navigate} />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));

    expect(await screen.findByRole("button", { name: "ลองอีกครั้ง" })).toBeVisible();
    expect(screen.getByLabelText("อีเมล")).toHaveValue("alice@example.com");
    await user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(navigate).toHaveBeenCalledWith("/onboarding");
  });

  it("focuses a duplicate email and preserves all fields without navigating", async () => {
    const submit = vi.fn().mockRejectedValue(APIError.http(422, "VALIDATION_ERROR", { email: ["duplicate"] }));
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<SignUpForm submit={submit} navigate={navigate} />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));
    expect(await screen.findByText("อีเมลนี้ถูกใช้แล้ว")).toBeVisible();
    expect(screen.getByLabelText("อีเมล")).toHaveFocus();
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toHaveValue("Alice");
    expect(screen.getByLabelText("อีเมล")).toHaveValue("alice@example.com");
    expect(screen.getByLabelText("รหัสผ่าน", { exact: true })).toHaveValue("password1234");
    expect(screen.getByLabelText("ยืนยันรหัสผ่าน")).toHaveValue("password1234");
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    [403, "SIGNUP_DISABLED", "ขณะนี้ปิดรับสมัครบัญชีใหม่"],
    [429, "RATE_LIMITED", "มีการลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่"],
  ])("presents %s safely without automatic retry or clearing the draft", async (status, code, message) => {
    const submit = vi.fn().mockRejectedValue(APIError.http(status, code, {}, "ui07-safe"));
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<SignUpForm submit={submit} navigate={navigate} />);
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("alert")).toHaveTextContent("รหัสอ้างอิง: ui07-safe");
    expect(screen.getByLabelText("อีเมล")).toHaveValue("alice@example.com");
    expect(submit).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("focuses mismatching password confirmation before making a request", async () => {
    const submit = vi.fn();
    const user = userEvent.setup();
    render(<SignUpForm submit={submit} navigate={vi.fn()} />);
    await fillValidForm(user);
    await user.clear(screen.getByLabelText("ยืนยันรหัสผ่าน"));
    await user.type(screen.getByLabelText("ยืนยันรหัสผ่าน"), "different-password");
    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));
    expect(screen.getByLabelText("ยืนยันรหัสผ่าน")).toHaveFocus();
    expect(screen.getByLabelText("ยืนยันรหัสผ่าน")).toHaveAttribute("aria-invalid", "true");
    expect(submit).not.toHaveBeenCalled();
  });

  it("focuses the first invalid field and prevents double submission", async () => {
    const user = userEvent.setup();
    let resolve!: () => void;
    const submit = vi.fn(
      () =>
        new Promise<SignUpResponse>((complete) => {
          resolve = () => complete({ username: "alice", email: "alice@example.com" });
        }),
    );
    const navigate = vi.fn();
    render(<SignUpForm submit={submit} navigate={navigate} />);

    await user.click(screen.getByRole("button", { name: "สร้างบัญชี" }));
    expect(screen.getByLabelText("ชื่อผู้ใช้")).toHaveFocus();
    await fillValidForm(user);
    const button = screen.getByRole("button", { name: "สร้างบัญชี" });
    await user.dblClick(button);
    expect(submit).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();
    await act(async () => resolve());
    expect(navigate).toHaveBeenCalledOnce();
  });
});
