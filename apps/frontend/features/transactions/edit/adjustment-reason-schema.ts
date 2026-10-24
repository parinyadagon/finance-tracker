import { z } from "zod";
import { reasonSchema } from "@/features/transactions/reconciliation/schema";

export const adjustmentReasonSchema = z.object({ reason: reasonSchema });
export type AdjustmentReasonDraft = z.input<typeof adjustmentReasonSchema>;
