"use client";

import type { SubmitEventHandler } from "react";
import type { ControllerRenderProps, FieldErrors, UseFormRegisterReturn } from "react-hook-form";
import type { OnboardingFormInput } from "./schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type Failure = { message: string; requestId?: string; uncertain?: boolean };
type OnboardingFieldBindings = {
    name: UseFormRegisterReturn<"name">;
    openingBalance: UseFormRegisterReturn<"openingBalance">;
    type: ControllerRenderProps<OnboardingFormInput, "type">;
    trackingStartDate: ControllerRenderProps<OnboardingFormInput, "trackingStartDate">;
  };

type OnboardingFormViewProps = {
  preparation: "loading" | "ready" | "failed";
  prepareFailure?: Failure;
  failure?: Failure;
  errors: FieldErrors<OnboardingFormInput>;
  isSubmitting: boolean;
  fields: OnboardingFieldBindings;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
  onRetryPreparation: () => void;
  onRetrySubmit: () => void;
};

export function OnboardingFormView({ preparation, prepareFailure, failure, errors, isSubmitting, fields, onSubmit, onRetryPreparation, onRetrySubmit }: OnboardingFormViewProps) {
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
              <Button type="button" variant="outline" className="mt-3" onClick={onRetryPreparation}>ลองอีกครั้ง</Button>
            </AlertDescription>
          </Alert>
        )}
        {preparation === "ready" && (
          <form onSubmit={onSubmit} noValidate>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)}>
                <FieldLabel htmlFor="onboarding-name">ชื่อบัญชี</FieldLabel>
                <Input id="onboarding-name" autoComplete="off" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "onboarding-name-error" : undefined} {...fields.name} />
                <FieldError id="onboarding-name-error" errors={[errors.name]} />
              </Field>
              <Field data-invalid={Boolean(errors.type)}>
                <FieldTitle id="onboarding-type-label">ประเภทบัญชี</FieldTitle>
                <ToggleGroup aria-labelledby="onboarding-type-label" aria-describedby={errors.type ? "onboarding-type-error" : undefined} aria-invalid={Boolean(errors.type)} value={fields.type.value ? [fields.type.value] : []} onValueChange={(values) => fields.type.onChange(values[0] ?? "")} variant="outline" className="flex-wrap">
                  <ToggleGroupItem id="onboarding-type-cash" value="cash">เงินสด</ToggleGroupItem>
                  <ToggleGroupItem value="bank">ธนาคาร</ToggleGroupItem>
                  <ToggleGroupItem value="e_wallet">กระเป๋าเงิน</ToggleGroupItem>
                </ToggleGroup>
                <FieldError id="onboarding-type-error" errors={[errors.type]} />
              </Field>
              <Field data-invalid={Boolean(errors.openingBalance)}>
                <FieldLabel htmlFor="onboarding-balance">ยอดตั้งต้น (บาท)</FieldLabel>
                <Input id="onboarding-balance" type="text" inputMode="decimal" aria-invalid={Boolean(errors.openingBalance)} aria-describedby="onboarding-balance-help onboarding-balance-error" {...fields.openingBalance} />
                <FieldDescription id="onboarding-balance-help">กรอกได้ทั้งยอดบวก ศูนย์ และยอดติดลบ เช่น -1,250.75</FieldDescription>
                <FieldError id="onboarding-balance-error" errors={[errors.openingBalance]} />
              </Field>
              <Field data-invalid={Boolean(errors.trackingStartDate)}>
                <FieldLabel htmlFor="onboarding-date">วันที่เริ่มติดตาม</FieldLabel>
                <DatePicker id="onboarding-date" label="วันที่เริ่มติดตาม" aria-invalid={Boolean(errors.trackingStartDate)} aria-describedby={errors.trackingStartDate ? "onboarding-date-error" : undefined}  {...fields.trackingStartDate} disabled={isSubmitting} />
                <FieldError id="onboarding-date-error" errors={[errors.trackingStartDate]} />
              </Field>
              {failure && (
                <Alert variant="destructive">
                  <AlertTitle>สร้างบัญชีไม่สำเร็จ</AlertTitle>
                  <AlertDescription>
                    <p>{failure.message}</p>
                    {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
                    <Button type="button" variant="outline" className="mt-3" disabled={isSubmitting} onClick={onRetrySubmit}>ลองอีกครั้ง</Button>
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
