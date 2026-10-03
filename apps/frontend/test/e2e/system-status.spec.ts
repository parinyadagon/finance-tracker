import { expect, test } from "@playwright/test";
import { authViewports } from "./auth-presentation-fixture";
import { measureSemanticContrast, verifyUIPresentation } from "./ui-presentation-fixture";

const expectedDatabaseStatus = process.env.EXPECTED_DATABASE_STATUS ?? "available";

for (const viewport of authViewports) {
  test(`ตรวจ presentation สถานะระบบสองธีมที่ ${viewport.width}x${viewport.height}`, async ({ page }, info) => {
    await page.goto("/system-status");
    await verifyUIPresentation(page, info, "status", [viewport]);
  });
}

test("ตรวจ contrast ของ semantic tokens ทั้งสองธีม", async ({ page, context }) => {
  await page.goto("/system-status");
  const origin = new URL(page.url()).origin;
  for (const theme of ["light", "dark"] as const) {
    await context.addCookies([{ name: "finance_theme", value: theme, url: origin, secure: true, sameSite: "Strict" }]);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const pair of await measureSemanticContrast(page)) {
      expect(pair.ratio, `${theme}: ${pair.foreground}/${pair.background}`).toBeGreaterThanOrEqual(pair.minimum);
    }
  }
});

test("แสดงสถานะ API และ PostgreSQL และตรวจซ้ำได้", async ({ page }) => {
  await page.goto("/system-status");

  await expect(page.getByRole("heading", { name: "สถานะระบบ" })).toBeVisible();
  await expect(page.getByTestId("api-status")).toHaveText("พร้อมใช้งาน");
  await expect(page.getByTestId("database-status")).toHaveText(
    expectedDatabaseStatus === "available" ? "พร้อมใช้งาน" : "ไม่พร้อมใช้งาน",
  );
  await expect(page.getByText(/ตรวจล่าสุด:/)).toBeVisible();
  const timestamp = page.locator("time");
  const gregorianYear = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Bangkok" }).format(new Date((await timestamp.getAttribute("datetime"))!));
  await expect(timestamp).toContainText(gregorianYear);
  await expect(page.locator("code")).toHaveCount(
    expectedDatabaseStatus === "available" ? 0 : 1,
  );

  const liveResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/health/live"),
  );
  const readyResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/health/ready"),
  );
  await page.getByRole("button", { name: "ตรวจอีกครั้ง" }).click();
  await Promise.all([liveResponse, readyResponse]);

  await expect(page.getByTestId("api-status")).toHaveText("พร้อมใช้งาน");
  await expect(page.getByTestId("database-status")).toHaveText(
    expectedDatabaseStatus === "available" ? "พร้อมใช้งาน" : "ไม่พร้อมใช้งาน",
  );
  await expect(page.getByRole("button", { name: "ตรวจอีกครั้ง" })).toBeEnabled();
});

test("ซ่อน response ที่ผิดรูปแบบและแสดง request ID", async ({ page }) => {
  await page.goto("/system-status");
  await page.route("**/api/health/live", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "X-Request-ID": "invalid-live-response" },
      body: JSON.stringify({ rawSecret: "must-not-be-rendered" }),
    });
  });

  await page.getByRole("button", { name: "ตรวจอีกครั้ง" }).click();

  await expect(page.getByTestId("api-status")).toHaveText("ไม่พร้อมใช้งาน");
  await expect(page.getByTestId("database-status")).toHaveText("ไม่ทราบสถานะ");
  await expect(page.getByText("Request ID:")).toContainText("invalid-live-response");
  await expect(page.getByText("must-not-be-rendered")).toHaveCount(0);
});

test("แสดงสถานะฐานข้อมูลเป็นไม่ทราบเมื่อ API ติดต่อไม่ได้", async ({ page }) => {
  await page.goto("/system-status");
  await page.route(/\/api\/health\/(?:live|ready)$/, async (route) => {
    await route.abort("failed");
  });

  await page.getByRole("button", { name: "ตรวจอีกครั้ง" }).click();

  await expect(page.getByTestId("api-status")).toHaveText("ไม่พร้อมใช้งาน");
  await expect(page.getByTestId("database-status")).toHaveText("ไม่ทราบสถานะ");
  await expect(page.locator("code")).toHaveCount(0);
});

test("ส่ง theme cookie ใน HTML แรกและรองรับ system color scheme", async ({
  context,
  page,
}) => {
  await context.addCookies([
    {
      name: "finance_theme",
      value: "dark",
      url: "https://preview.finance-tracker.localhost",
      secure: true,
      sameSite: "Strict",
    },
  ]);

  const darkResponse = await page.goto("/system-status");
  expect(await darkResponse?.text()).toContain('data-theme="dark"');
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
  ).toBe("dark");

  await context.clearCookies();
  await page.emulateMedia({ colorScheme: "dark" });
  const systemResponse = await page.goto("/system-status");
  expect(await systemResponse?.text()).toContain('data-theme="system"');
  await expect(page.locator("html")).toHaveAttribute("data-theme", "system");
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
  ).toBe("dark");
});

test("บังคับ CSP nonce และรักษาเจ้าของ response headers", async ({ page }) => {
  const policyViolations: string[] = [];
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /content security policy|refused to/i.test(message.text())
    ) {
      policyViolations.push(message.text());
    }
  });

  const firstResponse = await page.goto("/system-status");
  const firstHeaders = firstResponse?.headers() ?? {};
  const firstPolicy = firstHeaders["content-security-policy"] ?? "";
  const firstNonce = firstPolicy.match(/'nonce-([^']+)'/)?.[1];

  expect(firstNonce).toBeTruthy();
  expect(firstPolicy).toContain("frame-ancestors 'none'");
  expect(firstHeaders["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(firstHeaders["cache-control"]).toBe("private, no-store");
  expect(firstHeaders["strict-transport-security"]).toContain("max-age=31536000");

  const scriptNonces = await page.locator("script[nonce]").evaluateAll((scripts) =>
    scripts.map((script) => (script as HTMLScriptElement).nonce),
  );
  expect(scriptNonces.length).toBeGreaterThan(0);
  expect(new Set(scriptNonces)).toEqual(new Set([firstNonce]));

  const secondResponse = await page.goto("/system-status?nonce-check=2");
  const secondPolicy =
    secondResponse?.headers()["content-security-policy"] ?? "";
  expect(secondPolicy.match(/'nonce-([^']+)'/)?.[1]).not.toBe(firstNonce);

  const stylesheetHref = await page
    .locator('link[rel="stylesheet"]')
    .first()
    .getAttribute("href");
  expect(stylesheetHref).toBeTruthy();
  const stylesheetHeaders = await page.evaluate(async (href) => {
    const response = await fetch(href);
    return Object.fromEntries(response.headers.entries());
  }, stylesheetHref!);
  expect(stylesheetHeaders["content-security-policy"]).toBeUndefined();
  expect(stylesheetHeaders["cache-control"]).not.toBe("private, no-store");

  const apiHeaders = await page.evaluate(async () => {
    const response = await fetch("/api/health/live");
    return Object.fromEntries(response.headers.entries());
  });
  expect(apiHeaders["content-security-policy"]).toBeUndefined();
  expect(apiHeaders["cache-control"]).toBe("no-store");
  expect(apiHeaders["x-content-type-options"]).toBe("nosniff");
  expect(policyViolations).toEqual([]);
});
