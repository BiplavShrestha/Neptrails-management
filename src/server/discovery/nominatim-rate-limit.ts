import {
  NOMINATIM_MIN_INTERVAL_MS,
  NOMINATIM_PUBLIC_WINDOW_LIMIT,
  NOMINATIM_PUBLIC_WINDOW_MS,
} from "./nominatim";

export function getNextNominatimRequestAt(input: {
  now: Date;
  recentRequestTimes: readonly Date[];
  lastRequestAt?: Date | null;
  isPublicService: boolean;
  suspendedUntil: Date | null;
}): Date {
  const nowMs = input.now.getTime();
  const recent = input.recentRequestTimes
    .map((value) => value.getTime())
    .filter((value) => Number.isFinite(value) && value <= nowMs)
    .sort((left, right) => right - left);
  const last = Math.max(
    recent[0] ?? Number.NEGATIVE_INFINITY,
    input.lastRequestAt?.getTime() ?? Number.NEGATIVE_INFINITY,
  );

  let nextAt = !Number.isFinite(last)
    ? nowMs
    : Math.max(nowMs, last + NOMINATIM_MIN_INTERVAL_MS);

  if (input.isPublicService) {
    const windowStart = nowMs - NOMINATIM_PUBLIC_WINDOW_MS;
    const inWindow = recent.filter((requestedAt) => requestedAt > windowStart);
    if (inWindow.length >= NOMINATIM_PUBLIC_WINDOW_LIMIT) {
      const oldestInWindow = inWindow[inWindow.length - 1]!;
      nextAt = Math.max(nextAt, oldestInWindow + NOMINATIM_PUBLIC_WINDOW_MS);
    }
  }

  if (input.suspendedUntil) {
    nextAt = Math.max(nextAt, input.suspendedUntil.getTime());
  }
  return new Date(nextAt);
}
