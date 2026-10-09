"use client";

import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { readBrowserSystemHealth } from "@/lib/api/browser";
import type { Availability, HealthStatus, SystemHealth } from "@/lib/api/health";

const statusText: Record<Availability, string> = {
  available: "พร้อมใช้งาน",
  unavailable: "ไม่พร้อมใช้งาน",
  unknown: "ไม่ทราบสถานะ",
};

function badgeVariant(state: Availability) {
  if (state === "available") {
    return "default" as const;
  }
  if (state === "unavailable") {
    return "destructive" as const;
  }
  return "outline" as const;
}

type StatusRowProps = {
  label: string;
  status: HealthStatus;
  description: string;
  testId: string;
};

function StatusRow({
  label,
  status,
  description,
  testId,
}: StatusRowProps) {
  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        <dt className="font-medium">{label}</dt>
        <dd className="text-xs text-muted-foreground">{description}</dd>
        {status.requestId ? (
          <dd className="text-xs text-muted-foreground">
            Request ID: <code>{status.requestId}</code>
          </dd>
        ) : null}
      </div>
      <dd>
        <Badge data-testid={testId} variant={badgeVariant(status.state)}>
          {statusText[status.state]}
        </Badge>
      </dd>
    </div>
  );
}

function formatCheckedAt(value: string): string {
  return new Intl.DateTimeFormat("th-TH", {
    calendar: "gregory",
    numberingSystem: "latn",
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "Asia/Bangkok",
  }).format(new Date(value));
}

type SystemStatusPanelProps = { initialHealth: SystemHealth };

export function SystemStatusPanel({ initialHealth }: SystemStatusPanelProps) {
  const [health, setHealth] = useState(initialHealth);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    try {
      setHealth(await readBrowserSystemHealth());
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <Card className="w-full max-w-2xl" data-testid="system-status-page">
      <CardHeader>
        <CardTitle>
          <h1 className="text-page-title font-semibold">สถานะระบบ</h1>
        </CardTitle>
        <CardDescription>
          ตรวจเส้นทางจาก Next.js ไปยัง Go API และ PostgreSQL
        </CardDescription>
        <CardAction>
          <Badge variant="secondary">Foundation</Badge>
        </CardAction>
      </CardHeader>
      <CardContent aria-live="polite" aria-busy={refreshing}>
        <dl className="flex flex-col divide-y">
          <StatusRow
            label="Go API"
            status={health.api}
            description={
              health.api.state === "available"
                ? "Liveness endpoint ตอบสนองตาม health contract"
                : "ติดต่อ API ไม่ได้หรือได้รับ response ที่ไม่ถูกต้อง"
            }
            testId="api-status"
          />
          <StatusRow
            label="PostgreSQL"
            status={health.database}
            description={
              health.database.state === "available"
                ? "Readiness endpoint ยืนยันว่าเชื่อมต่อฐานข้อมูลได้"
                : health.database.state === "unavailable"
                  ? "API ทำงาน แต่ PostgreSQL ยังไม่พร้อม"
                  : "ต้องให้ API ตอบสนองก่อนจึงจะตรวจฐานข้อมูลได้"
            }
            testId="database-status"
          />
        </dl>
      </CardContent>
      <CardFooter className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          ตรวจล่าสุด: <time dateTime={health.checkedAt}>{formatCheckedAt(health.checkedAt)}</time>
        </p>
        <Button type="button" onClick={refresh} disabled={refreshing}>
          {refreshing ? (
            <Spinner data-icon="inline-start" aria-label="กำลังตรวจสถานะ" />
          ) : null}
          {refreshing ? "กำลังตรวจ..." : "ตรวจอีกครั้ง"}
        </Button>
      </CardFooter>
    </Card>
  );
}
