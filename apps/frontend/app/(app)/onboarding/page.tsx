import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function OnboardingPage() {
  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">เตรียมเริ่มต้นใช้งาน</h1>
        </CardTitle>
        <CardDescription>บัญชีของคุณพร้อมใช้งานแล้ว</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">
          ขั้นตอนตั้งค่าหมวดหมู่และบัญชีการเงินจะเพิ่มในงาน Onboarding ถัดไป
        </p>
      </CardContent>
    </Card>
  );
}
