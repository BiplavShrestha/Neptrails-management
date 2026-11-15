import { AuthError } from "./errors";

export function requireSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");

  if (!origin || origin === "null") {
    throw new AuthError(
      "NOT_AUTHORIZED",
      "Request origin is not allowed.",
      403,
    );
  }

  const allowedOrigins = new Set<string>();

  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (configuredUrl) {
    try {
      allowedOrigins.add(new URL(configuredUrl).origin);
    } catch {
      // Invalid configuration must not expand the allowlist.
    }
  } else {
    try {
      allowedOrigins.add(new URL(request.url).origin);
    } catch {
      // An invalid request URL is rejected below.
    }
  }

  let normalizedOrigin: string;
  try {
    normalizedOrigin = new URL(origin).origin;
  } catch {
    throw new AuthError(
      "NOT_AUTHORIZED",
      "Request origin is not allowed.",
      403,
    );
  }

  if (!allowedOrigins.has(normalizedOrigin)) {
    throw new AuthError(
      "NOT_AUTHORIZED",
      "Request origin is not allowed.",
      403,
    );
  }
}
