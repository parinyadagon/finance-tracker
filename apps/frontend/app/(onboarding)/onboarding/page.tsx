import { OnboardingPageContent } from "@/features/onboarding/server";

export default function OnboardingPage() {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  return <OnboardingPageContent today={today} />;
}
