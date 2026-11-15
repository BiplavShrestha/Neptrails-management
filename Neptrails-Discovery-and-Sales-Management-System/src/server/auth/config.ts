function readPositiveInteger(name: string, fallback: number): number {
  const value = process.env[name];

  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const SESSION_COOKIE_NAME =
  process.env.SESSION_COOKIE_NAME?.trim() || "discovery_session";
export const SESSION_MAX_AGE_SECONDS = readPositiveInteger(
  "SESSION_MAX_AGE_SECONDS",
  28_800,
);
export const AUTH_MAX_FAILED_ATTEMPTS = readPositiveInteger(
  "AUTH_MAX_FAILED_ATTEMPTS",
  5,
);
export const AUTH_LOCK_DURATION_SECONDS = readPositiveInteger(
  "AUTH_LOCK_DURATION_SECONDS",
  900,
);
export const DELETE_UNDO_SECONDS = readPositiveInteger(
  "DELETE_UNDO_SECONDS",
  10,
);
export const DELETE_RECOVERY_DAYS = readPositiveInteger(
  "DELETE_RECOVERY_DAYS",
  30,
);

export const SESSION_TOKEN_BYTES = 32;
export const AUTH_TRANSACTION_ATTEMPTS = 3;
