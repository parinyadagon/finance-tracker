import { redirect } from "next/navigation";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import {
  loadLoginPageState,
  LoginPageContent,
  readCurrentSession,
} from "@/features/auth/server";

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
