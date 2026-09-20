import { redirect } from "next/navigation";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import {
  loadSignUpPageState,
  readCurrentSession,
  readSignUpAvailability,
  SignUpPageContent,
} from "@/features/auth/server";

export default async function SignUpPage() {
  const state = await loadSignUpPageState(
    readCurrentSession,
    readSignUpAvailability,
  );

  if (state.kind === "authenticated") {
    redirect("/onboarding");
  }
  if (state.kind === "unavailable") {
    return <RouteUnavailable requestId={state.requestId} />;
  }
  return <SignUpPageContent enabled={state.kind === "enabled"} />;
}
