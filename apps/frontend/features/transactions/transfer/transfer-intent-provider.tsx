"use client";

import type { TransferViews } from "@/features/transactions/api/browser";
import type { TransferFormInput, TransferFormValues } from "./transfer-schema";
import { createTransactionIntent } from "@/features/transactions/model/transaction-intent";

const intent = createTransactionIntent<TransferFormValues, TransferFormInput, Pick<TransferViews, "accounts" | "categories">>();
export const TransferIntentProvider = intent.Provider;
export const useTransferIntent = intent.useIntent;
