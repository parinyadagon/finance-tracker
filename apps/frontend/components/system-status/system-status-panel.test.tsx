import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { server } from "@/test/mocks/server";

import { SystemStatusPanel } from "./system-status-panel";

describe("SystemStatusPanel", () => {
  it.each([
    ["2026-09-16T18:30:00.000Z", "17 ก.ย. 2026 01:30:00"],
    ["2026-12-31T18:59:00.000Z", "1 ม.ค. 2027 01:59:00"],
  ])("shows %s using the Bangkok day and Gregorian year", (checkedAt, expected) => {
    const { container } = render(<SystemStatusPanel initialHealth={{ api: { state: "available" }, database: { state: "available" }, checkedAt }} />);
    const time = container.querySelector("time")!;
    expect(time).toHaveTextContent(expected);
    expect(time).toHaveAttribute("datetime", checkedAt);
  });

  it("refreshes through the HTTP boundary and renders only safe failure details", async () => {
    let releaseLiveness!: () => void;
    const livenessGate = new Promise<void>((resolve) => { releaseLiveness = resolve; });
    server.use(
      http.get("http://localhost/api/health/live", async () => {
        await livenessGate;
        return HttpResponse.json({ status: "ok" });
      }),
      http.get("http://localhost/api/health/ready", () =>
        HttpResponse.json(
          {
            code: "SERVICE_NOT_READY",
            message: "database password and host must stay private",
            fieldErrors: {},
            requestId: "request-safe-123",
          },
          {
            status: 503,
            headers: { "X-Request-ID": "request-safe-123" },
          },
        ),
      ),
    );
    const user = userEvent.setup();
    render(
      <SystemStatusPanel
        initialHealth={{
          api: { state: "available" },
          database: { state: "available" },
          checkedAt: "2026-09-17T00:00:00.000Z",
        }}
      />,
    );

    const refresh = screen.getByRole("button", { name: "ตรวจอีกครั้ง" });
    await user.click(refresh);
    expect(
      screen.getByRole("button", { name: /กำลังตรวจสถานะ/ }),
    ).toBeDisabled();
    releaseLiveness();

    expect(await screen.findByTestId("api-status")).toHaveTextContent(
      "พร้อมใช้งาน",
    );
    await waitFor(() => {
      expect(screen.getByTestId("database-status")).toHaveTextContent(
        "ไม่พร้อมใช้งาน",
      );
    });
    expect(screen.getByText(/request-safe-123/)).toBeInTheDocument();
    expect(
      screen.queryByText(/database password and host/),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ตรวจอีกครั้ง" }),
    ).toBeEnabled();
  });
});
