"use client";

import { useAuthenticatedUser } from "@/providers/authenticated-user-provider";

import { SettingsView } from "./settings-view";
import { ChangePasswordForm } from "./change-password-form";

type SettingsPageContentProps = {
  navigate?: (path: string) => void;
};

export function SettingsPageContent({
  navigate,
}: SettingsPageContentProps) {
  const session = useAuthenticatedUser();

  return <SettingsView session={session} changePasswordAction={<ChangePasswordForm navigate={navigate} />} />;
}
