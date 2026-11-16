import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "./config";

type CookieOptions = {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: string;
  expires: Date;
  maxAge: number;
};

export type CookieResponse = {
  cookies: {
    set(name: string, value: string, options: CookieOptions): unknown;
  };
};

export function getSessionCookieOptions(
  expiresAt: Date,
  nodeEnvironment = process.env.NODE_ENV,
): CookieOptions {
  return {
    httpOnly: true,
    secure: nodeEnvironment === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function setSessionCookie(
  response: CookieResponse,
  rawToken: string,
  expiresAt: Date,
): void {
  response.cookies.set(
    SESSION_COOKIE_NAME,
    rawToken,
    getSessionCookieOptions(expiresAt),
  );
}

export function clearSessionCookie(response: CookieResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...getSessionCookieOptions(new Date(0)),
    maxAge: 0,
  });
}
