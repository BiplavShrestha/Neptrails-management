import { AuthError } from "./errors";

const PRODUCTION_APP_ORIGIN = "https://management.neptrails.com";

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
  if (process.env.VERCEL_ENV === "preview") {
    // Preview deployment and branch domains change independently of Production.
    // Vercel supplies these exact hostnames at runtime, without a scheme.
    addVercelPreviewOrigin(allowedOrigins, process.env.VERCEL_URL);
    addVercelPreviewOrigin(allowedOrigins, process.env.VERCEL_BRANCH_URL);
  } else {
    allowedOrigins.add(PRODUCTION_APP_ORIGIN);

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

  if (process.env.VERCEL_ENV === "preview") {
    try {
      // Two Preview aliases may be trusted, but a write must still come from
      // the same origin as the exact host receiving the request.
      if (normalizedOrigin === new URL(request.url).origin) {
        return;
      }
    } catch {
      // An invalid request URL is rejected below.
    }
    throw new AuthError(
      "NOT_AUTHORIZED",
      "Request origin is not allowed.",
      403,
    );
  }
}

function addVercelPreviewOrigin(allowedOrigins: Set<string>, hostname: string | undefined): void {
  if (!hostname) return;

  try {
    const url = new URL(`https://${hostname}`);
    if (url.host === hostname && url.pathname === "/" && !url.username && !url.password) {
      allowedOrigins.add(url.origin);
    }
  } catch {
    // Malformed deployment hostnames must not expand the allowlist.
  }
}
