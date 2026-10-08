// @vitest-environment node
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const eslint = new ESLint();
const boundaryRules = new Set(["no-restricted-imports", "finance-boundaries/client-runtime", "finance-boundaries/dynamic-imports", "no-restricted-globals", "no-restricted-syntax"]);
async function violations(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.messages.filter((message) => message.fatal)).toEqual([]);
  return result.messages.filter((message) => boundaryRules.has(message.ruleId ?? ""));
}

describe("Frontend architecture boundaries through the real ESLint config", () => {
  beforeAll(async () => {
    // Load plugins/configuration as suite setup, outside the first case's budget.
    await eslint.calculateConfigForFile("app/probe.tsx");
  }, 30_000);

  it.each([
    ["app/probe.tsx", 'import { readAccounts } from "@/features/accounts/api/server";'],
    ["features/onboarding/probe.ts", 'export { accountFormSchema } from "@/features/accounts/schema";'],
    ["features/onboarding/probe.ts", 'import { api } from "./api/browser";'],
    ["components/probe.tsx", 'import { readBrowserAccounts } from "@/features/accounts/client";'],
    ["features/auth/probe.ts", 'import { readBrowserAccounts } from "@/features/accounts/client";'],
    ["features/accounts/probe-view.tsx", 'import { createAccount } from "./api";'],
    ["features/auth/login/probe-view.tsx", 'import { useForm } from "react-hook-form";'],
    ["features/onboarding/probe-view.tsx", 'import { onboardingFormSchema } from "./schema";'],
    ["features/accounts/probe-view.tsx", 'fetch("/api/accounts");'],
    ["features/reporting/dashboard/dashboard.tsx", 'window.fetch("/api/accounts");'],
    ["features/accounts/probe.tsx", '"use client"; import { readAccounts } from "@/features/accounts/server";'],
    ["features/accounts/client.ts", '"use client"; export { readAccounts } from "./server";'],
    ["features/accounts/probe.tsx", '"use client"; void import("@/lib/api/server");'],
    ["features/accounts/probe.tsx", '"use client"; import "server-only";'],
    ["features/accounts/probe.tsx", '"use client"; import { cookies } from "next/headers";'],
    ["features/accounts/probe-view.tsx", 'void import("@/features/accounts/api/browser");'],
    ["features/onboarding/probe.ts", 'void import("@/features/accounts/schema");'],
    ["app/probe.tsx", 'void import("@/features/accounts/api/server");'],
    ["lib/api/generated/probe.ts", 'void import("@/lib/api/browser");'],
  ])("rejects an invalid dependency in %s: %s", async (path, code) => {
    expect(await violations(path, code)).not.toHaveLength(0);
  });

  it.each([
    ["app/probe.tsx", 'import { readAccounts } from "@/features/accounts/server";'],
    ["features/onboarding/probe.ts", 'import { readBrowserAccounts } from "@/features/accounts/client";'],
    ["features/transactions/income/probe.ts", 'import { parseTransactionAmount } from "@/features/transactions/model/transaction-form-values";'],
    ["features/transactions/income/probe-view.tsx", 'import type { IncomeViews } from "@/features/transactions/api/browser";'],
    ["features/onboarding/probe-view.tsx", 'import type { OnboardingFormInput } from "./schema"; import type { FieldErrors } from "react-hook-form";'],
    ["features/accounts/probe.tsx", '"use client"; import type { readAccounts } from "./server";'],
    ["features/auth/login/probe-view.tsx", 'import { Input } from "@/components/ui/input";'],
    ["features/onboarding/probe.ts", 'void import("@/features/accounts/client");'],
    ["lib/api/generated/probe.ts", 'import type { AccountSummaryResponse } from "./ledger";'],
  ])("allows the intended dependency in %s: %s", async (path, code) => {
    expect(await violations(path, code)).toHaveLength(0);
  });
});
