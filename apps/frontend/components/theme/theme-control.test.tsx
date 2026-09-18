import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { ThemeProvider } from "@/providers/theme-provider";

import { ThemeControl } from "./theme-control";

describe("ThemeControl", () => {
  beforeEach(() => {
    document.documentElement.dataset.theme = "system";
    document.cookie = "finance_theme=; Max-Age=0; Path=/";
  });

  it("changes the rendered theme and persists the browser preference", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider initialTheme="system">
        <ThemeControl />
      </ThemeProvider>,
    );

    expect(
      screen.getByRole("button", { name: "ใช้ธีมตามระบบ" }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: "ใช้ธีมมืด" }));

    expect(document.documentElement).toHaveAttribute("data-theme", "dark");
    expect(document.cookie).toContain("finance_theme=dark");
    expect(
      screen.getByRole("button", { name: "ใช้ธีมมืด" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
