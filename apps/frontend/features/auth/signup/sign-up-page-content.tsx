import Link from "next/link";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { SignUpForm } from "./sign-up-form";

type SignUpPageContentProps = { enabled: boolean };

export function SignUpPageContent({ enabled }: SignUpPageContentProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h1 className="text-page-title font-semibold">สร้างบัญชีใหม่</h1>
        </CardTitle>
        <CardDescription>
          เริ่มต้นจัดการรายรับ รายจ่าย และเป้าหมายทางการเงินของคุณ
        </CardDescription>
      </CardHeader>
      <CardContent>
        {enabled ? (
          <SignUpForm />
        ) : (
          <Alert>
            <AlertTitle>ขณะนี้ปิดรับสมัครบัญชีใหม่</AlertTitle>
            <AlertDescription>
              หากคุณมีบัญชีอยู่แล้ว สามารถ
              <Link className="ml-1" href="/login">
                ไปหน้าเข้าสู่ระบบ
              </Link>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
      {enabled && (
        <CardFooter className="justify-center text-sm text-muted-foreground">
          มีบัญชีแล้ว?
          <Link className="ml-1 font-medium text-foreground underline" href="/login">
            เข้าสู่ระบบ
          </Link>
        </CardFooter>
      )}
    </Card>
  );
}
