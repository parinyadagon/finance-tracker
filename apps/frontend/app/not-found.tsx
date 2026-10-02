import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 py-6">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>
            <h1 className="text-page-title">ไม่พบหน้าที่ต้องการ</h1>
          </CardTitle>
          <CardDescription>
            ลิงก์นี้อาจไม่ถูกต้อง หรือหน้านี้อาจถูกย้ายไปแล้ว
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Link href="/" className={buttonVariants()}>กลับหน้าแรก</Link>
        </CardFooter>
      </Card>
    </main>
  );
}
