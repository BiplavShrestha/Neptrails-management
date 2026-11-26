"use client";

import { useEffect, useSyncExternalStore } from "react";

function subscribe() {
  return () => {};
}

function clientSnapshot() {
  return true;
}

function serverSnapshot() {
  return false;
}

export function useHydrated() {
  return useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot);
}

export function readViewState<T>(key: string, fallback: T, parse: (value: unknown) => T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const saved = window.sessionStorage.getItem(key);
    return saved ? parse(JSON.parse(saved)) : fallback;
  } catch {
    return fallback;
  }
}

export function viewFields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

export function viewText(value: unknown, fallback = "", limit = 500): string {
  return typeof value === "string" && value.length <= limit ? value : fallback;
}

export function viewPage(value: unknown, fallback = 1): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 100_000
    ? value
    : fallback;
}

export function viewChoice<T extends string>(value: unknown, choices: readonly T[], fallback: T): T {
  return typeof value === "string" && choices.includes(value as T) ? value as T : fallback;
}

export function viewDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? "" : value;
}

export function writeViewState(key: string, value: unknown) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The view remains usable when browser storage is unavailable.
  }
}

export function useRememberedScroll(key: string, ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    const scrollKey = `${key}:scroll`;
    let saved = 0;
    try {
      saved = Number(window.sessionStorage.getItem(scrollKey)) || 0;
    } catch {
      return;
    }

    const save = () => {
      try { window.sessionStorage.setItem(scrollKey, String(Math.max(0, window.scrollY))); } catch {}
    };
    let restored = false;
    const frame = window.requestAnimationFrame(() => {
      if (saved > 0 && window.scrollY < 2) window.scrollTo(0, saved);
      window.addEventListener("scroll", save, { passive: true });
      restored = true;
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", save);
      if (restored) save();
    };
  }, [key, ready]);
}
