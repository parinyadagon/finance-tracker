import { accountFormSchema } from "@/features/accounts/client";
import type { AccountFormInput, AccountFormValues } from "@/features/accounts/client";

// The first-account form retains its existing contract while sharing account validation.
export const onboardingFormSchema = accountFormSchema;
export type OnboardingFormInput = AccountFormInput;
export type OnboardingFormValues = AccountFormValues;
