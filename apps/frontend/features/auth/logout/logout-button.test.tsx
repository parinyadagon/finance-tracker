import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { clearBrowserSessionState, subscribeBrowserSessionReset } from "@/lib/api/browser";
import { APIError } from "@/lib/api/error";
import { server } from "@/test/mocks/server";

import { LogoutButton } from "./logout-button";

const origin = "http://localhost";
const csrfToken = "a".repeat(43);

describe("LogoutButton", () => {
  it("notifies user-state reset before navigating after Logout", async () => {
    const events: string[] = [];
    const unsubscribe = subscribeBrowserSessionReset(() => events.push("reset"));
    try {
      const user = userEvent.setup();
      render(<LogoutButton submit={vi.fn().mockResolvedValue(undefined)} navigate={() => events.push("navigate")} />);
      await user.click(screen.getByRole("button", { name: "ออกจากระบบ" }));
      expect(events).toEqual(["reset", "navigate"]);
    } finally { unsubscribe(); }
  });
  it("is accessible, resets browser state, and performs full-document navigation", async () => {
    clearBrowserSessionState();
    let bootstrapCount = 0;
    let logoutCount = 0;
    server.use(
      http.get(`${origin}/api/auth/csrf`, () => {
        bootstrapCount += 1;
        return HttpResponse.json({ token: csrfToken });
      }),
      http.post(`${origin}/api/auth/logout`, () => {
        logoutCount += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(<LogoutButton navigate={navigate} />);
    const button = screen.getByRole("button", { name: "ออกจากระบบ" });

    await user.click(button);
    expect(navigate).toHaveBeenLastCalledWith("/login");
    await user.click(button);
    expect(bootstrapCount).toBe(2);
    expect(logoutCount).toBe(2);
  });

  it("prevents repeated Logout requests while pending", async () => {
    let resolve!: () => void;
    const submit = vi.fn(
      () =>
        new Promise<void>((complete) => {
          resolve = complete;
        }),
    );
    const user = userEvent.setup();
    render(<LogoutButton submit={submit} navigate={vi.fn()} />);
    const button = screen.getByRole("button", { name: "ออกจากระบบ" });
    await user.dblClick(button);
    expect(submit).toHaveBeenCalledOnce();
    expect(button).toBeDisabled();
    await act(async () => resolve());
    expect(button).toBeEnabled();
  });

  it("keeps the document in place and shows a safe retryable 5xx error", async () => {
    const navigate = vi.fn();
    const user = userEvent.setup();
    render(
      <LogoutButton
        submit={() =>
          Promise.reject(
            APIError.http(503, "INTERNAL_ERROR", {}, "request-safe"),
          )
        }
        navigate={navigate}
      />,
    );
    await user.click(screen.getByRole("button", { name: "ออกจากระบบ" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง คุณสามารถลองใหม่ได้",
    );
    expect(screen.getByRole("alert")).toHaveTextContent("request-safe");
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "ออกจากระบบ" })).toBeEnabled();
  });
});
