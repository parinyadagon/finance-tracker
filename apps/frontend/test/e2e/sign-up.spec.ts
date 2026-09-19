import { expect, test, type Page } from "@playwright/test";

test.describe.configure({ mode: "serial" });

const signUpMode = process.env.SIGNUP_E2E_MODE ?? "enabled";
if (!["enabled", "disabled", "skip"].includes(signUpMode)) {
  throw new Error("SIGNUP_E2E_MODE must be enabled, disabled, or skip");
}

const suffix = Date.now().toString(36);
const password = "password1234";

async function submit(page: Page, username: string, email: string) {
  await page.getByLabel("ชื่อผู้ใช้").fill(username);
  await page.getByLabel("อีเมล").fill(email);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByLabel("ยืนยันรหัสผ่าน").fill(password);
  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/auth/sign-up") &&
      candidate.request().method() === "POST",
  );
  await page.getByRole("button", { name: "สร้างบัญชี" }).click();
  return response;
}

test.describe("enabled public Sign Up", () => {
  test.skip(signUpMode !== "enabled", "enabled Sign Up scenarios are not selected");

  test("renders Sign Up at mobile, tablet, and desktop sizes", async ({ page }) => {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/sign-up");
      await expect(
        page.getByRole("heading", { name: "สร้างบัญชีใหม่" }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: "สร้างบัญชี" })).toBeVisible();
    }
  });

  test("rejects missing CSRF and an untrusted Origin", async ({ page, request }) => {
    const payload = {
      username: `csrf_${suffix}`,
      email: `csrf-${suffix}@example.com`,
      password,
    };
    await page.goto("/sign-up");
    const missingCSRF = await page.evaluate(async (body) => {
      const response = await fetch("/api/auth/sign-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return { status: response.status, payload: await response.json() };
    }, payload);
    expect(missingCSRF.status).toBe(403);
    expect(missingCSRF.payload.code).toBe("CSRF_INVALID");

    const untrusted = await request.post(
      "https://127.0.0.1/api/auth/sign-up",
      {
        data: payload,
        headers: {
          Host: "preview.finance-tracker.localhost",
          Origin: "https://attacker.invalid",
        },
      },
    );
    expect(untrusted.status()).toBe(403);
    expect((await untrusted.json()).code).toBe("REQUEST_ORIGIN_INVALID");
  });

  test("completes registration, handles duplicates, and rate limits attempt six", async ({
    context,
    page,
  }) => {
    const username = `e2e_${suffix}`;
    const email = `e2e-${suffix}@example.com`;

    await page.goto("/sign-up");
    const success = await submit(page, username, email);
    expect(success.status()).toBe(201);
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(page.getByText("บัญชีของคุณพร้อมใช้งานแล้ว")).toBeVisible();

    const session = (await context.cookies()).find((cookie) =>
      cookie.name.endsWith("finance_session"),
    );
    expect(session).toMatchObject({
      name: "__Host-finance_session",
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      path: "/",
    });
    expect(session?.expires ?? 0).toBeGreaterThan(
      Date.now() / 1000 + 29 * 86400,
    );

    await page.goto("/sign-up");
    await expect(page).toHaveURL(/\/onboarding$/);
    await context.clearCookies();

    await page.goto("/sign-up");
    const duplicateUsername = await submit(
      page,
      username,
      `other-${suffix}@example.com`,
    );
    expect(duplicateUsername.status()).toBe(422);
    await expect(page.getByText("ชื่อผู้ใช้นี้ถูกใช้แล้ว")).toBeVisible();

    await page.reload();
    const duplicateEmail = await submit(page, `mail_${suffix}`, email);
    expect(duplicateEmail.status()).toBe(422);
    await expect(page.getByText("อีเมลนี้ถูกใช้แล้ว")).toBeVisible();

    for (const index of [4, 5]) {
      await page.reload();
      const allowed = await submit(
        page,
        `user${index}_${suffix}`,
        `user${index}-${suffix}@example.com`,
      );
      expect(allowed.status()).toBe(201);
      await expect(page).toHaveURL(/\/onboarding$/);
      await context.clearCookies();
      await page.goto("/sign-up");
    }

    const limited = await submit(
      page,
      `limited_${suffix}`,
      `limited-${suffix}@example.com`,
    );
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
    await expect(page.getByText("มีการลองหลายครั้งเกินไป")).toBeVisible();
  });
});

test.describe("disabled public Sign Up", () => {
  test.skip(
    signUpMode !== "disabled",
    "disabled Sign Up scenario is not selected",
  );

  test("shows the disabled state before a form", async ({ page }) => {
    await page.goto("/sign-up");
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: "ขณะนี้ปิดรับสมัครบัญชีใหม่" }),
    ).toBeVisible();
    await expect(page.getByLabel("ชื่อผู้ใช้")).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "ไปหน้าเข้าสู่ระบบ" }),
    ).toBeVisible();
  });
});
