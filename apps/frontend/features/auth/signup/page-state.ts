import type {
  CurrentSessionResponse,
  SignUpAvailabilityResponse,
} from "@/lib/api/generated/auth";
import { isAPIError } from "@/lib/api/error";

type AuthenticatedSignUpPage = { kind: "authenticated" };

type EnabledSignUpPage = { kind: "enabled" };

type DisabledSignUpPage = { kind: "disabled" };

type UnavailableSignUpPage = { kind: "unavailable"; requestId?: string };

export type SignUpPageState =
  | AuthenticatedSignUpPage
  | EnabledSignUpPage
  | DisabledSignUpPage
  | UnavailableSignUpPage;

type ReadSession = () => Promise<CurrentSessionResponse>;
type ReadAvailability = () => Promise<SignUpAvailabilityResponse>;

export async function loadSignUpPageState(
  readSession: ReadSession,
  readAvailability: ReadAvailability,
): Promise<SignUpPageState> {
  try {
    await readSession();
    return { kind: "authenticated" };
  } catch (error) {
    if (
      !isAPIError(error) ||
      !(
        (error.kind === "http" || error.kind === "protocol") &&
        error.status === 401
      )
    ) {
      return unavailableOrThrow(error);
    }
  }

  try {
    const availability = await readAvailability();
    return { kind: availability.enabled ? "enabled" : "disabled" };
  } catch (error) {
    return unavailableOrThrow(error);
  }
}

function unavailableOrThrow(error: unknown): SignUpPageState {
  if (!isAPIError(error)) {
    throw error;
  }
  return {
    kind: "unavailable",
    requestId: error.kind === "http" ? error.requestId : undefined,
  };
}
