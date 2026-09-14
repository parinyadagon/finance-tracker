import type {
  ErrorResponse,
  HealthResponse,
} from "@/lib/api/generated/platform";

export type Availability = "available" | "unavailable" | "unknown";

export type HealthStatus = {
  state: Availability;
  requestId?: string;
};

export type SystemHealth = {
  api: HealthStatus;
  database: HealthStatus;
  checkedAt: string;
};

type ProbeResult = {
  outcome: "ok" | "not-ready" | "invalid" | "unreachable";
  requestId?: string;
};

const HEALTH_TIMEOUT_MS = 2_000;

function isSuccessPayload(value: unknown): value is HealthResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    value.status === "ok"
  );
}

function isReadinessError(
  value: unknown,
  requestId?: string,
): value is ErrorResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const envelope = value as Record<string, unknown>;
  return (
    envelope.code === "SERVICE_NOT_READY" &&
    typeof envelope.message === "string" &&
    typeof envelope.fieldErrors === "object" &&
    envelope.fieldErrors !== null &&
    typeof envelope.requestId === "string" &&
    envelope.requestId.length > 0 &&
    envelope.requestId === requestId
  );
}

function endpoint(baseUrl: string, path: string): string {
  if (!baseUrl) {
    return path;
  }

  return new URL(path, `${baseUrl.replace(/\/$/, "")}/`).toString();
}

async function readJSON(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function probe(baseUrl: string, path: string): Promise<ProbeResult> {
  try {
    const response = await fetch(endpoint(baseUrl, path), {
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    const requestId = response.headers.get("X-Request-ID") || undefined;
    const contentType = response.headers.get("Content-Type") ?? "";
    const payload = await readJSON(response);

    if (!contentType.toLowerCase().startsWith("application/json")) {
      return { outcome: "invalid", requestId };
    }

    if (response.status === 200 && isSuccessPayload(payload)) {
      return { outcome: "ok", requestId };
    }
    if (
      path === "/api/health/ready" &&
      response.status === 503 &&
      isReadinessError(payload, requestId)
    ) {
      return { outcome: "not-ready", requestId };
    }

    return { outcome: "invalid", requestId };
  } catch {
    return { outcome: "unreachable" };
  }
}

export async function readSystemHealth(baseUrl = ""): Promise<SystemHealth> {
  const [liveness, readiness] = await Promise.all([
    probe(baseUrl, "/api/health/live"),
    probe(baseUrl, "/api/health/ready"),
  ]);

  if (liveness.outcome !== "ok") {
    return {
      api: { state: "unavailable", requestId: liveness.requestId },
      database: { state: "unknown" },
      checkedAt: new Date().toISOString(),
    };
  }

  return {
    api: { state: "available" },
    database:
      readiness.outcome === "ok"
        ? { state: "available" }
        : { state: "unavailable", requestId: readiness.requestId },
    checkedAt: new Date().toISOString(),
  };
}
