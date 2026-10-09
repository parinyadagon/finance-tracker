"use client";

import { LogOutIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

type LogoutViewProps = {
  isSubmitting: boolean; failure?: LogoutFailure; onLogout: () => void;
};

type LogoutFailure = { message: string; requestId?: string };

export function LogoutView({ isSubmitting, failure, onLogout }: LogoutViewProps) {
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="ออกจากระบบ"
        title="ออกจากระบบ"
        disabled={isSubmitting}
        onClick={onLogout}
      >
        {isSubmitting ? (
          <Spinner aria-label="กำลังออกจากระบบ" />
        ) : (
          <LogOutIcon aria-hidden="true" />
        )}
      </Button>
      {failure && (
        <Alert
          className="fixed right-4 top-20 z-50 w-[min(24rem,calc(100vw-2rem))] md:top-4"
          variant="destructive"
        >
          <AlertTitle>ออกจากระบบไม่สำเร็จ</AlertTitle>
          <AlertDescription>
            <p>{failure.message} คุณสามารถลองใหม่ได้</p>
            {failure.requestId && <p>รหัสอ้างอิง: {failure.requestId}</p>}
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
