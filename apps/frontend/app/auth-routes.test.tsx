import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APIError } from "@/lib/api/error";
import LoginPage from "@/app/(public)/login/page";
import SignUpPage from "@/app/(public)/sign-up/page";

const { redirect, refresh, readCurrentSession, readSignUpAvailability } = vi.hoisted(() => ({
  redirect: vi.fn((path: string): never => { throw new Error(`redirect:${path}`); }),
  refresh: vi.fn(), readCurrentSession: vi.fn(), readSignUpAvailability: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect, useRouter: () => ({ refresh }) }));
vi.mock("@/features/auth/server", async () => ({
  readCurrentSession, readSignUpAvailability,
  ...(await vi.importActual("@/features/auth/login/page-state")),
  ...(await vi.importActual("@/features/auth/signup/page-state")),
  ...(await vi.importActual("@/features/auth/login/login-page-content")),
  ...(await vi.importActual("@/features/auth/signup/sign-up-page-content")),
}));
beforeEach(() => {
  vi.clearAllMocks();
  readCurrentSession.mockRejectedValue(APIError.http(401, "UNAUTHENTICATED"));
  readSignUpAvailability.mockResolvedValue({ enabled: true });
});

describe("public Auth routes", () => {
  for (const [name, page, heading] of [["Login", LoginPage, "เข้าสู่ระบบ"], ["Sign Up", SignUpPage, "สร้างบัญชีใหม่"]] as const) {
    it(`${name} redirects an existing session into the account gate`, async () => {
      readCurrentSession.mockResolvedValue({ username: "alice", email: "alice@example.com" });
      await expect(page()).rejects.toThrow("redirect:/onboarding");
      expect(readSignUpAvailability).not.toHaveBeenCalled();
    });
    it.each([APIError.http(401, "UNAUTHENTICATED"), APIError.protocol(401)])(`${name} renders the form only after an explicit 401`, async error => {
      readCurrentSession.mockRejectedValue(error);
      render(await page());
      expect(screen.getByRole("heading", { name: heading })).toBeVisible();
      expect(screen.getByLabelText("รหัสผ่าน", { exact: true })).toHaveAttribute("type", "password");
      expect(redirect).not.toHaveBeenCalled();
    });
    it(`${name} presents session read failure safely and retries only on request`, async () => {
      readCurrentSession.mockRejectedValue(APIError.http(503, "INTERNAL_ERROR", { session: ["private backend detail"] }, "auth-read-safe"));
      render(await page());
      expect(screen.getByRole("heading", { name: "เปิดหน้านี้ไม่ได้" })).toBeVisible();
      expect(screen.getByText(/auth-read-safe/)).toBeVisible();
      expect(screen.queryByLabelText("รหัสผ่าน", { exact: true })).not.toBeInTheDocument();
      expect(screen.queryByText(/private backend detail|INTERNAL_ERROR/)).not.toBeInTheDocument();
      expect(refresh).not.toHaveBeenCalled();
      await userEvent.setup().click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
      expect(refresh).toHaveBeenCalledOnce();
      expect(readSignUpAvailability).not.toHaveBeenCalled();
    });
    it(`${name} preserves unexpected implementation errors`, async () => {
      const error = new Error("unexpected defect");
      readCurrentSession.mockRejectedValue(error);
      await expect(page()).rejects.toBe(error);
    });
  }
  it("renders disabled registration without exposing a Sign Up form", async () => {
    readSignUpAvailability.mockResolvedValue({ enabled: false });
    render(await SignUpPage());
    expect(screen.getByRole("alert")).toHaveTextContent("ขณะนี้ปิดรับสมัครบัญชีใหม่");
    expect(screen.queryByLabelText("ชื่อผู้ใช้")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ไปหน้าเข้าสู่ระบบ" })).toHaveAttribute("href", "/login");
  });
  it("keeps the Sign Up form unavailable when availability cannot be read", async () => {
    readSignUpAvailability.mockRejectedValue(APIError.http(503, "INTERNAL_ERROR", {}, "availability-safe"));
    render(await SignUpPage());
    expect(screen.getByRole("heading", { name: "เปิดหน้านี้ไม่ได้" })).toBeVisible();
    expect(screen.getByText(/availability-safe/)).toBeVisible();
    expect(screen.queryByLabelText("ชื่อผู้ใช้")).not.toBeInTheDocument();
  });
});
