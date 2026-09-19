import { redirect } from "next/navigation";

import { RouteUnavailable } from "@/components/errors/route-unavailable";
import {
  readCurrentSession,
  readSignUpAvailability,
} from "@/features/auth/api/server";
import { loadSignUpPageState } from "@/features/auth/signup/page-state";
import { SignUpPageContent } from "@/features/auth/signup/sign-up-page-content";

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
