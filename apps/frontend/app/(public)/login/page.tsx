import { redirect } from "next/navigation";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import { readCurrentSession } from "@/features/auth/api/server";
import { LoginPageContent } from "@/features/auth/login/login-page-content";
import { loadLoginPageState } from "@/features/auth/login/page-state";

export default async function LoginPage() {
  const state = await loadLoginPageState(readCurrentSession);
  if (state.kind === "authenticated") {
    redirect("/onboarding");
  }
  if (state.kind === "unavailable") {
    return <RouteUnavailable requestId={state.requestId} />;
  }
  return <LoginPageContent />;
}
