import { expect, type Page, type Route, type TestInfo } from "@playwright/test";
import { resolveAPIRequestTarget } from "./request-target";

// Commit against the real API, lose only its response, then recover by reading.
// Called with the new accountless user in the existing Auth scenario.
type RecoveredAccount = { id: string; name: string; openingBalanceMinor: string };

export async function verifyOnboardingLostResponse(page: Page, info: TestInfo) {
  const endpoint = "**/api/onboarding/complete";
  const target = resolveAPIRequestTarget(new URL(page.url()).origin);
  let mutationCount = 0;
  let committedStatus: number | undefined;
  let committedId: string | undefined;
  const handler = async (route: Route) => {
    if (route.request().method() !== "POST") { await route.continue(); return; }
    mutationCount++;
    const response = await route.fetch({
      url: `${target.baseURL}/api/onboarding/complete`,
      headers: { ...await route.request().allHeaders(), Host: target.host },
    });
    committedStatus = response.status();
    if (committedStatus === 201) committedId = (await response.json()).id;
    await route.abort("failed");
  };
  await page.route(endpoint, handler);
  try {
    const historyLength = await page.evaluate(() => history.length);
    await page.getByRole("button", { name: "สร้างบัญชีแรก", exact: true }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("ยังยืนยันผลการสร้างบัญชีไม่ได้");
    expect(committedStatus).toBe(201);
    await expect(page.getByLabel("ชื่อบัญชี", { exact: true })).toHaveValue("บัญชีทดสอบ");
    await expect(page.getByLabel("ยอดตั้งต้น (บาท)", { exact: true })).toHaveValue("-1,250.75");
    await page.getByRole("main").screenshot({ path: info.outputPath("onboarding-unknown-outcome.png") });
    await page.getByRole("button", { name: "ลองอีกครั้ง", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    const accounts = await page.evaluate(async () => {
      const response = await fetch("/api/accounts", { cache: "no-store" });
      if (!response.ok) throw new Error(`Account status read failed: ${response.status}`);
      return response.json() as Promise<RecoveredAccount[]>;
    });
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({ id: committedId, name: "บัญชีทดสอบ", openingBalanceMinor: "-125075" });
    expect(mutationCount).toBe(1);
  } finally { if (!page.isClosed()) await page.unroute(endpoint, handler); }
}
