import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { LoginForm } from "./login-form";

export function LoginPageContent() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-page-title font-semibold">เข้าสู่ระบบ</h1>
        </CardTitle>
        <CardDescription>
          กลับมาจัดการรายรับ รายจ่าย และเป้าหมายทางการเงินของคุณ
        </CardDescription>
      </CardHeader>
      <CardContent>
        <LoginForm />
      </CardContent>
      <CardFooter className="justify-center text-sm text-muted-foreground">
        ยังไม่มีบัญชี?
        <Link className="ml-1 font-medium text-foreground underline" href="/sign-up">
          สร้างบัญชีใหม่
        </Link>
      </CardFooter>
    </Card>
  );
}
