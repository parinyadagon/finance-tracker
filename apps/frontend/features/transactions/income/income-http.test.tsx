import { selectValue } from "@/test/controls";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { createBrowserTransport } from "@/lib/api/browser";
import { server } from "@/test/mocks/server";
import { createIncome, readIncomeAccounts, readIncomeCategories, readRecentTransactions } from "@/features/transactions/api/browser";
import { IncomePageContent } from "./income-page-content";
import { IncomeIntentProvider } from "./income-intent-provider";
import { account, category, now, payload, transaction } from "@/features/transactions/model/fixtures.test-support";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

type IncomeHTTPAttempt = { key: string | null; body: string; csrf: string | null };

it("recovers a lost committed response through the real transport with the same serialized intent", async () => {
  const attempts: IncomeHTTPAttempt[] = [];
  const records = new Map<string, string>();
  let reads = 0;
  server.use(
    http.get("http://localhost/api/auth/csrf", () => HttpResponse.json({ token: "a".repeat(43) })),
    http.post("http://localhost/api/transactions/income", async ({ request }) => {
      const key = request.headers.get("Idempotency-Key");
      const body = await request.text();
      attempts.push({ key, body, csrf: request.headers.get("X-CSRF-Token") });
      records.set(key!, transaction.id);
      if (attempts.length === 1) return HttpResponse.error();
      return HttpResponse.json({ id: records.get(key!), version: 1 }, { status: 201 });
    }),
    http.get("http://localhost/api/accounts", () => { reads++; return HttpResponse.json([{ ...account, balanceMinor: "115075", hasBeenUsed: true }]); }),
    http.get("http://localhost/api/categories/income", () => HttpResponse.json([category])),
    http.get("http://localhost/api/transactions/recent", () => HttpResponse.json([transaction])),
  );
  const transport = createBrowserTransport({ fetch: globalThis.fetch, replace: vi.fn() });
  const read = async () => {
    const [accounts, categories, recent] = await Promise.all([readIncomeAccounts(transport), readIncomeCategories(transport), readRecentTransactions(transport)]);
    return { accounts, categories, recent };
  };
  const user = userEvent.setup();
  render(<IncomePageContent initialViews={{ accounts: [account], categories: [category], recent: [] }} initialNow={now} clock={() => new Date(now)}
    create={(values, key) => createIncome(values, key, transport)} read={read} />, { wrapper: IncomeIntentProvider });
  await selectValue(user, screen.getByLabelText("บัญชีปลายทาง"), account.id);
  await selectValue(user, screen.getByLabelText("หมวดรายรับ"), category.id);
  await user.type(screen.getByLabelText("จำนวนเงิน (บาท)"), "1,250.75");
  await user.type(screen.getByLabelText("หมายเหตุ (ไม่บังคับ)"), "เงินเดือน");
  await user.click(screen.getByRole("button", { name: "บันทึกรายรับ" }));
  await screen.findByText(/ยังยืนยันผลการบันทึกไม่ได้/);
  expect(attempts).toHaveLength(1); expect(reads).toBe(0);
  await user.click(screen.getByRole("button", { name: "ตรวจผล / ลองอีกครั้ง" }));
  await waitFor(() => expect(screen.getByText("฿1,150.75")).toBeVisible());
  expect(attempts).toHaveLength(2); expect(attempts[1]).toEqual(attempts[0]);
  expect(JSON.parse(attempts[0].body)).toEqual(payload);
  expect(attempts[0].csrf).toBe("a".repeat(43));
  expect(records.size).toBe(1); expect(reads).toBe(1);
});
