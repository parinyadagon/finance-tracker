export function resolveAPIRequestTarget(browserOrigin: string) {
  const browserURL = new URL(browserOrigin);
  const requestURL = new URL(browserOrigin);

  // Chromium resolves .localhost names on Windows, but APIRequestContext may not.
  if (requestURL.hostname.endsWith(".localhost")) {
    requestURL.hostname = "127.0.0.1";
  }

  return {
    baseURL: requestURL.origin,
    host: browserURL.host,
  };
}
