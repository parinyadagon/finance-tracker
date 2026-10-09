"use client";

import { useRef, useState } from "react";

import { clearBrowserSessionState } from "@/lib/api/browser";
import { presentAPIError } from "@/lib/api/error-presenter";

import { LogoutView } from "./logout-view";

import { submitLogout } from "./api";

type LogoutButtonProps = {
  submit?: () => Promise<void>;
  navigate?: (path: string) => void;
};

type LogoutFailure = {
    message: string;
    requestId?: string;
  };

export function LogoutButton({
  submit = submitLogout,
  navigate = (path) => window.location.replace(path),
}: LogoutButtonProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [failure, setFailure] = useState<LogoutFailure>();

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

  return <LogoutView isSubmitting={isSubmitting} failure={failure} onLogout={() => void logout()} />;
}
