"use client";

import type { IncomeViews } from "@/features/transactions/api/browser";
import type { IncomeFormInput, IncomeFormValues } from "./income-schema";
import { createTransactionIntent } from "@/features/transactions/model/transaction-intent";

const intent = createTransactionIntent<IncomeFormValues, IncomeFormInput, Pick<IncomeViews, "accounts" | "categories">>();
export const IncomeIntentProvider = intent.Provider;
export const useIncomeIntent = intent.useIntent;
