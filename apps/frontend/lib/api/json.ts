import { APIError } from "./error";

export async function readSuccessJSON<T>(
  response: Response,
  validate: (value: unknown) => value is T,
): Promise<T> {
  const contentType = response.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw APIError.protocol(response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw APIError.protocol(response.status);
  }

  if (!validate(payload)) {
    throw APIError.protocol(response.status);
  }
  return payload;
}
