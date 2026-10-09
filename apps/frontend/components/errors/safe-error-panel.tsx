"use client";

import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";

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

type SafeErrorPanelProps = {
  message: string;
  onRetry: () => void;
  requestId?: string;
  title: string;
};

export function SafeErrorPanel({
  message,
  onRetry,
  requestId,
  title,
}: SafeErrorPanelProps) {
  return (
    <Card className="w-full max-w-lg">
      <CardHeader>
        <CardTitle>
          <h1 className="text-page-title">{title}</h1>
        </CardTitle>
        <CardDescription>{message}</CardDescription>
        <CardAction>
          <TriangleAlertIcon
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
        </CardAction>
      </CardHeader>
      <CardContent>
        {requestId ? (
          <p className="text-xs text-muted-foreground">
            Request ID: <code>{requestId}</code>
          </p>
        ) : null}
      </CardContent>
      <CardFooter>
        <Button onClick={onRetry}>
          <RefreshCwIcon data-icon="inline-start" />
          ลองอีกครั้ง
        </Button>
      </CardFooter>
    </Card>
  );
}
