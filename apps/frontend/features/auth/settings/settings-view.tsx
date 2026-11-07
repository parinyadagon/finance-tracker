"use client";

import type { ReactNode } from "react";
import type { CurrentSessionResponse } from "@/lib/api/generated/auth";
import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";

type SettingsViewProps = {
  session: Pick<CurrentSessionResponse, "username" | "email">; changePasswordAction: ReactNode;
};

export function SettingsView({ session, changePasswordAction }: SettingsViewProps) {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-page-title font-semibold tracking-tight">การตั้งค่า</h1>
        <p className="text-sm text-muted-foreground">
          ตรวจสอบข้อมูลผู้ใช้ จัดการบัญชีการเงิน และเปลี่ยนรหัสผ่าน
        </p>
      </header>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>หมวดหมู่</CardTitle><CardDescription>จัดการหมวดรายรับ รายจ่าย และหมวดที่เก็บไว้</CardDescription></CardHeader>
          <CardContent><Link href="/settings/categories" className={buttonVariants({ variant: "outline" })}>จัดการหมวดหมู่</Link></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>บัญชีการเงิน</CardTitle>
            <CardDescription>ดู เพิ่ม และแก้บัญชีที่ใช้งาน</CardDescription>
          </CardHeader>
          <CardContent>
            <Link href="/settings/accounts" className={buttonVariants({ variant: "outline" })}>จัดการบัญชีการเงิน</Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>ข้อมูลบัญชี</CardTitle>
            <CardDescription>
              ชื่อผู้ใช้และอีเมลไม่สามารถแก้ไขได้ในขณะนี้
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="settings-username">ชื่อผู้ใช้</FieldLabel>
                <Input
                  id="settings-username"
                  value={session.username}
                  readOnly
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="settings-email">อีเมล</FieldLabel>
                <Input
                  id="settings-email"
                  type="email"
                  value={session.email}
                  readOnly
                />
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>เปลี่ยนรหัสผ่าน</CardTitle>
            <CardDescription>
              หลังเปลี่ยนสำเร็จ ทุก session จะสิ้นสุดและต้องเข้าสู่ระบบใหม่
            </CardDescription>
          </CardHeader>
          <CardContent>
            {changePasswordAction}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
