"use client";

import type { ExpenseViews } from "@/features/transactions/api/browser";
import type { ExpenseFormInput, ExpenseFormValues } from "./expense-schema";
import { createTransactionIntent } from "@/features/transactions/model/transaction-intent";

const intent = createTransactionIntent<ExpenseFormValues, ExpenseFormInput, Pick<ExpenseViews, "accounts" | "categories">>();
export const ExpenseIntentProvider = intent.Provider;
export const useExpenseIntent = intent.useIntent;
