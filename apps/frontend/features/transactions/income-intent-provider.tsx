"use client";

import type { IncomeViews } from "./api";
import type { IncomeFormInput, IncomeFormValues } from "./schema";
import { createTransactionIntent } from "./transaction-intent";

const intent = createTransactionIntent<IncomeFormValues, IncomeFormInput, Pick<IncomeViews, "accounts" | "categories">>();
export const IncomeIntentProvider = intent.Provider;
export const useIncomeIntent = intent.useIntent;
