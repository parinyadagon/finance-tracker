import { expect, test } from "@playwright/test";

const expectedDatabaseStatus = process.env.EXPECTED_DATABASE_STATUS ?? "available";

test("แสดงสถานะ API และ PostgreSQL และตรวจซ้ำได้", async ({ page }) => {
  await page.goto("/system-status");

  await expect(page.getByRole("heading", { name: "สถานะระบบ" })).toBeVisible();
  await expect(page.getByTestId("api-status")).toHaveText("พร้อมใช้งาน");
  await expect(page.getByTestId("database-status")).toHaveText(
    expectedDatabaseStatus === "available" ? "พร้อมใช้งาน" : "ไม่พร้อมใช้งาน",
  );
  await expect(page.getByText(/ตรวจล่าสุด:/)).toBeVisible();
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
