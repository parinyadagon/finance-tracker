"use client";

import type { ExpenseViews } from "./api";
import type { ExpenseFormInput, ExpenseFormValues } from "./expense-schema";
import { createTransactionIntent } from "./transaction-intent";

const intent = createTransactionIntent<ExpenseFormValues, ExpenseFormInput, Pick<ExpenseViews, "accounts" | "categories">>();
export const ExpenseIntentProvider = intent.Provider;
export const useExpenseIntent = intent.useIntent;
