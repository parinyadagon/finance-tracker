"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { useController, useForm } from "react-hook-form";

import type { AccountSummaryResponse, CompleteOnboardingRequest } from "@/lib/api/generated/ledger";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { completeOnboarding, prepareOnboarding, readBrowserAccounts } from "@/features/onboarding/api/browser";
import { onboardingFormSchema, type OnboardingFormInput, type OnboardingFormValues } from "./schema";

import { OnboardingFormView } from "./onboarding-form-view";

type Failure = { message: string; requestId?: string; uncertain?: boolean };

const fieldMessages: Record<string, Record<string, string>> = {
  name: { invalid: "ชื่อบัญชีต้องมี 1–80 ตัวอักษร", duplicate: "ชื่อบัญชีนี้ถูกใช้แล้ว" },
  type: { invalid: "กรุณาเลือกประเภทบัญชี" },
  openingBalanceMinor: { invalid: "ยอดตั้งต้นไม่ถูกต้อง" },
  trackingStartDate: { invalid: "วันที่เริ่มติดตามไม่ถูกต้อง" },
};

type OnboardingPageContentProps = {
  prepare?: () => Promise<void>;
  submit?: (values: CompleteOnboardingRequest) => Promise<unknown>;
  readAccounts?: () => Promise<AccountSummaryResponse[]>;
  navigate?: (path: string) => void;
  today: string;
};

type OnboardingFocusTarget = { field: keyof OnboardingFormInput };

export function OnboardingPageContent({
  prepare = prepareOnboarding,
  submit = completeOnboarding,
  readAccounts = readBrowserAccounts,
  navigate = (path) => window.location.replace(path),
  today,
}: OnboardingPageContentProps) {
  const preparePromise = useRef<Promise<void> | undefined>(undefined);
  const [preparation, setPreparation] = useState<"loading" | "ready" | "failed">("loading");
  const [prepareFailure, setPrepareFailure] = useState<Failure>();
  const [failure, setFailure] = useState<Failure>();
  const [focusTarget, setFocusTarget] = useState<OnboardingFocusTarget>();
  const { register, control, handleSubmit, setError, setFocus, formState: { errors, isSubmitting } } =
    useForm<OnboardingFormInput, unknown, OnboardingFormValues>({
      resolver: zodResolver(onboardingFormSchema),
      defaultValues: { name: "", type: "" as OnboardingFormInput["type"], openingBalance: "0.00", trackingStartDate: today },
    });

  // Preserve RHF registration order so its delayed error focus follows the original form.
  const nameField = register("name");
  const openingBalanceField = register("openingBalance");
  const typeField = useController({ name: "type", control }).field;
  const trackingStartDateField = useController({ name: "trackingStartDate", control }).field;

  useEffect(() => {
    if (!isSubmitting && focusTarget) setFocus(focusTarget.field);
  }, [isSubmitting, focusTarget, setFocus]);

  useEffect(() => {
    let active = true;
    preparePromise.current ??= prepare();
    preparePromise.current.then(
      () => { if (active) setPreparation("ready"); },
      (error) => {
        if (!active) return;
        const presented = presentAPIError(error);
        setPrepareFailure({ message: presented.message, requestId: presented.requestId });
        setPreparation("failed");
      },
    );
    return () => { active = false; };
  }, [prepare]);

  async function retryPreparation() {
    if (preparation === "loading") return;
    setPreparation("loading");
    setPrepareFailure(undefined);
    preparePromise.current = prepare();
    try {
      await preparePromise.current;
      setPreparation("ready");
    } catch (error) {
      const presented = presentAPIError(error);
      setPrepareFailure({ message: presented.message, requestId: presented.requestId });
      setPreparation("failed");
    }
  }

  async function refreshCompletion(): Promise<boolean> {
    const accounts = await readAccounts();
    if (accounts.length === 0) return false;
    navigate("/");
    return true;
  }

  function focusField(field: keyof OnboardingFormInput) {
    if (field === "type") {
      document.getElementById("onboarding-type-cash")?.focus();
    } else {
      setFocus(field);
    }
  }

  async function onSubmit(values: OnboardingFormValues) {
    setFocusTarget(undefined);
    setFailure(undefined);
    try {
      await submit(values);
      navigate("/");
    } catch (error) {
      if (isAPIError(error) && error.kind === "http" && error.status === 409) {
        try {
          if (await refreshCompletion()) return;
        } catch (refreshError) {
          const presented = presentAPIError(refreshError);
          setFailure({ message: "ยังตรวจสอบสถานะบัญชีไม่ได้ กรุณาลองอีกครั้ง", requestId: presented.requestId, uncertain: true });
          return;
        }
      }
      if (isAPIError(error) && error.kind === "http") {
        let firstInvalid: keyof OnboardingFormInput | undefined;
        for (const [serverField, formField] of [
          ["name", "name"], ["type", "type"], ["openingBalanceMinor", "openingBalance"], ["trackingStartDate", "trackingStartDate"],
        ] as const) {
          const code = error.fieldErrors[serverField]?.[0];
          if (!code) continue;
          firstInvalid ??= formField;
          setError(formField, { type: "server", message: fieldMessages[serverField]?.[code] ?? "ข้อมูลไม่ถูกต้อง" });
        }
        if (firstInvalid) {
          if (firstInvalid === "type") focusField(firstInvalid);
          else setFocusTarget({ field: firstInvalid });
          return;
        }
      }
      const presented = presentAPIError(error);
      const uncertain = isAPIError(error) && (error.kind === "network" || error.kind === "protocol");
      setFailure({
        message: uncertain ? "ยังยืนยันผลการสร้างบัญชีไม่ได้ กรุณาตรวจสถานะแล้วลองอีกครั้ง" : presented.message,
        requestId: presented.requestId,
        uncertain,
      });
    }
  }

  async function retrySubmit() {
    if (failure?.uncertain) {
      try {
        if (await refreshCompletion()) return;
      } catch (error) {
        const presented = presentAPIError(error);
        setFailure({ message: "ยังตรวจสอบสถานะบัญชีไม่ได้ กรุณาลองอีกครั้ง", requestId: presented.requestId, uncertain: true });
        return;
      }
    }
    await submitHandler();
  }

  const submitHandler = handleSubmit(onSubmit, (invalid) => {
    for (const field of ["name", "type", "openingBalance", "trackingStartDate"] as const) {
      if (invalid[field]) {
        focusField(field);
        return;
      }
    }
  });

  return <OnboardingFormView
    preparation={preparation} prepareFailure={prepareFailure} failure={failure}
    errors={errors} isSubmitting={isSubmitting}
    fields={{ name: nameField, openingBalance: openingBalanceField, type: typeField, trackingStartDate: trackingStartDateField }}
    onSubmit={submitHandler} onRetryPreparation={() => void retryPreparation()} onRetrySubmit={() => void retrySubmit()}
  />;
}
