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
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 px-4 py-10">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>
            ไม่พบหน้าที่ต้องการ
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
