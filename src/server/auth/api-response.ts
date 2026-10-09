import { NextResponse } from "next/server";

import { AuthError } from "./errors";

export function authErrorResponse(error: unknown): NextResponse {
  if (error instanceof AuthError) {
    return noStoreJson(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      error.status,
    );
  }

  return noStoreJson(
    {
      error: {
        code: "AUTHENTICATION_UNAVAILABLE",
        message: "Authentication is temporarily unavailable.",
      },
    },
    503,
  );
}

export function noStoreJson(body: unknown, status = 200): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
