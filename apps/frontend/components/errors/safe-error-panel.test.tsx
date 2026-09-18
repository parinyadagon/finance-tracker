import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { SafeErrorPanel } from "./safe-error-panel";

describe("SafeErrorPanel", () => {
  it("shows only safe recovery information and retries on user intent", async () => {
    const retry = vi.fn();
    const user = userEvent.setup();

    render(
      <SafeErrorPanel
        title="เปิดหน้านี้ไม่ได้"
        message="ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่อีกครั้ง"
        requestId="request-safe-123"
        onRetry={retry}
      />,
    );

    expect(screen.getByRole("heading", { name: "เปิดหน้านี้ไม่ได้" })).toBeVisible();
    expect(screen.getByText("Request ID:")).toHaveTextContent("request-safe-123");
    expect(screen.queryByText(/database password/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "ลองอีกครั้ง" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
