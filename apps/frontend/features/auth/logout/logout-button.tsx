"use client";

import { LogOutIcon } from "lucide-react";
import { useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { clearBrowserSessionState } from "@/lib/api/browser";
import { presentAPIError } from "@/lib/api/error-presenter";

import { submitLogout } from "./api";

export function LogoutButton({
  submit = submitLogout,
  navigate = (path) => window.location.replace(path),
}: {
  submit?: () => Promise<void>;
  navigate?: (path: string) => void;
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [failure, setFailure] = useState<{
    message: string;
    requestId?: string;
  }>();

  const logout = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setIsSubmitting(true);
    setFailure(undefined);
    try {
      await submit();
      clearBrowserSessionState();
      navigate("/login");
    } catch (error) {
      const presented = presentAPIError(error);
      setFailure({
        message: presented.message,
        requestId: presented.requestId,
      });
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="ออกจากระบบ"
        title="ออกจากระบบ"
        disabled={isSubmitting}
        onClick={() => void logout()}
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
