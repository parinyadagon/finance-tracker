"use client";

import { useAuthenticatedUser } from "@/providers/authenticated-user-provider";

import { SettingsView } from "./settings-view";
import { ChangePasswordForm } from "./change-password-form";

export function SettingsPageContent({
  navigate,
}: {
  navigate?: (path: string) => void;
}) {
  const session = useAuthenticatedUser();

  return <SettingsView session={session} changePasswordAction={<ChangePasswordForm navigate={navigate} />} />;
}
