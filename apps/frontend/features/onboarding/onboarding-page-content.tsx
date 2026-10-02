"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { AccountSummaryResponse, CompleteOnboardingRequest } from "@/lib/api/generated/ledger";
import { isAPIError } from "@/lib/api/error";
import { presentAPIError } from "@/lib/api/error-presenter";

import { completeOnboarding, prepareOnboarding, readBrowserAccounts } from "./api/browser";
import { onboardingFormSchema, type OnboardingFormInput, type OnboardingFormValues } from "./schema";

type Failure = { message: string; requestId?: string; uncertain?: boolean };

const fieldMessages: Record<string, Record<string, string>> = {
  name: { invalid: "ชื่อบัญชีต้องมี 1–80 ตัวอักษร", duplicate: "ชื่อบัญชีนี้ถูกใช้แล้ว" },
  type: { invalid: "กรุณาเลือกประเภทบัญชี" },
  openingBalanceMinor: { invalid: "ยอดตั้งต้นไม่ถูกต้อง" },
  trackingStartDate: { invalid: "วันที่เริ่มติดตามไม่ถูกต้อง" },
};

export function OnboardingPageContent({
  prepare = prepareOnboarding,
  submit = completeOnboarding,
  readAccounts = readBrowserAccounts,
  navigate = (path) => window.location.replace(path),
  today,
}: {
  prepare?: () => Promise<void>;
  submit?: (values: CompleteOnboardingRequest) => Promise<unknown>;
  readAccounts?: () => Promise<AccountSummaryResponse[]>;
  navigate?: (path: string) => void;
  today: string;
}) {
  const preparePromise = useRef<Promise<void> | undefined>(undefined);
  const [preparation, setPreparation] = useState<"loading" | "ready" | "failed">("loading");
  const [prepareFailure, setPrepareFailure] = useState<Failure>();
  const [failure, setFailure] = useState<Failure>();
  const [focusTarget, setFocusTarget] = useState<{ field: keyof OnboardingFormInput }>();
  const { register, control, handleSubmit, setError, setFocus, formState: { errors, isSubmitting } } =
    useForm<OnboardingFormInput, unknown, OnboardingFormValues>({
      resolver: zodResolver(onboardingFormSchema),
      defaultValues: { name: "", type: "" as OnboardingFormInput["type"], openingBalance: "0.00", trackingStartDate: today },
    });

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

  return (
    <Card>
      <CardHeader>
        <CardTitle><h1 className="text-page-title font-semibold">สร้างบัญชีการเงินแรก</h1></CardTitle>
        <CardDescription>เตรียมบัญชีสำหรับติดตามยอดเงินของคุณ</CardDescription>
      </CardHeader>
      <CardContent>
        {preparation === "loading" && <p role="status" className="flex items-center gap-2"><Spinner aria-label="กำลังเตรียม" />กำลังเตรียมหมวดหมู่เริ่มต้น</p>}
        {preparation === "failed" && (
          <Alert variant="destructive">
            <AlertTitle>เตรียมข้อมูลไม่สำเร็จ</AlertTitle>
            <AlertDescription>
              <p>{prepareFailure?.message}</p>
              {prepareFailure?.requestId && <p>รหัสอ้างอิง: {prepareFailure.requestId}</p>}
              <Button type="button" variant="outline" className="mt-3" onClick={() => void retryPreparation()}>ลองอีกครั้ง</Button>
            </AlertDescription>
          </Alert>
        )}
        {preparation === "ready" && (
          <form onSubmit={submitHandler} noValidate>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)}>
                <FieldLabel htmlFor="onboarding-name">ชื่อบัญชี</FieldLabel>
                <Input id="onboarding-name" autoComplete="off" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "onboarding-name-error" : undefined} {...register("name")} />
                <FieldError id="onboarding-name-error" errors={[errors.name]} />
              </Field>
              <Controller name="type" control={control} render={({ field }) => (
                <Field data-invalid={Boolean(errors.type)}>
                  <FieldTitle id="onboarding-type-label">ประเภทบัญชี</FieldTitle>
                  <ToggleGroup aria-labelledby="onboarding-type-label" aria-describedby={errors.type ? "onboarding-type-error" : undefined} aria-invalid={Boolean(errors.type)} value={field.value ? [field.value] : []} onValueChange={(values) => field.onChange(values[0] ?? "")} variant="outline" className="flex-wrap">
                    <ToggleGroupItem id="onboarding-type-cash" value="cash">เงินสด</ToggleGroupItem>
                    <ToggleGroupItem value="bank">ธนาคาร</ToggleGroupItem>
                    <ToggleGroupItem value="e_wallet">กระเป๋าเงิน</ToggleGroupItem>
                  </ToggleGroup>
                  <FieldError id="onboarding-type-error" errors={[errors.type]} />
                </Field>
              )} />
              <Field data-invalid={Boolean(errors.openingBalance)}>
                <FieldLabel htmlFor="onboarding-balance">ยอดตั้งต้น (บาท)</FieldLabel>
                <Input id="onboarding-balance" type="text" inputMode="decimal" aria-invalid={Boolean(errors.openingBalance)} aria-describedby="onboarding-balance-help onboarding-balance-error" {...register("openingBalance")} />
                <FieldDescription id="onboarding-balance-help">กรอกได้ทั้งยอดบวก ศูนย์ และยอดติดลบ เช่น -1,250.75</FieldDescription>
                <FieldError id="onboarding-balance-error" errors={[errors.openingBalance]} />
              </Field>
              <Field data-invalid={Boolean(errors.trackingStartDate)}>
                <FieldLabel htmlFor="onboarding-date">วันที่เริ่มติดตาม</FieldLabel>
                <Controller name="trackingStartDate" control={control} render={({ field }) => <DatePicker id="onboarding-date" label="วันที่เริ่มติดตาม" aria-invalid={Boolean(errors.trackingStartDate)} aria-describedby={errors.trackingStartDate ? "onboarding-date-error" : undefined}  {...field} disabled={isSubmitting} />} />
                <FieldError id="onboarding-date-error" errors={[errors.trackingStartDate]} />
              </Field>
              {failure && (
                <Alert variant="destructive">
                  <AlertTitle>สร้างบัญชีไม่สำเร็จ</AlertTitle>
                  <AlertDescription>
                    <p>{failure.message}</p>
                    {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
                    <Button type="button" variant="outline" className="mt-3" disabled={isSubmitting} onClick={() => void retrySubmit()}>ลองอีกครั้ง</Button>
                  </AlertDescription>
                </Alert>
              )}
              <Button className="w-full" type="submit" disabled={isSubmitting}>{isSubmitting && <Spinner aria-label="กำลังสร้างบัญชี" />}{isSubmitting ? "กำลังสร้างบัญชี" : "สร้างบัญชีแรก"}</Button>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
