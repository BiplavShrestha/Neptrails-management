"use client";

import { useEffect, useState } from "react";

import {
  getErrorMessage,
  requestJson,
} from "@/components/discovery/management-shared";

const STORAGE_KEY = "neptrails-discovery-pending-undo";
const EVENT_NAME = "neptrails:deletion-undo";

export type DeletionUndoPayload = {
  deletionRecordId: string;
  label: string;
  undoUntil: string;
};

export type DeletionApiResponse = {
  deletion: {
    deletionRecordId: string;
    displayName: string;
    undoUntil: string;
  };
};

export function announceDeletionUndo(payload: DeletionUndoPayload) {
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: payload }));
}

export function DeletionUndoBanner() {
  const [pending, setPending] = useState<DeletionUndoPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    const stored = parsePayload(window.sessionStorage.getItem(STORAGE_KEY));
    let initialTimer: number | undefined;
    if (stored && new Date(stored.undoUntil).getTime() > Date.now()) {
      initialTimer = window.setTimeout(() => setPending(stored), 0);
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
    function receive(event: Event) {
      const payload = (event as CustomEvent<DeletionUndoPayload>).detail;
      setError(null);
      setRestored(false);
      setPending(payload);
    }
    window.addEventListener(EVENT_NAME, receive);
    return () => {
      if (initialTimer !== undefined) window.clearTimeout(initialTimer);
      window.removeEventListener(EVENT_NAME, receive);
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const remaining = new Date(pending.undoUntil).getTime() - Date.now();
    const timer = window.setTimeout(() => {
      setPending(null);
      window.sessionStorage.removeItem(STORAGE_KEY);
    }, Math.max(remaining, 0));
    return () => window.clearTimeout(timer);
  }, [pending]);

  if (!pending && !restored) return null;

  async function undo() {
    if (!pending) return;
    setRestoring(true);
    setError(null);
    try {
      await requestJson(
        `/api/deleted-items/${encodeURIComponent(pending.deletionRecordId)}/restore`,
        { method: "POST" },
      );
      window.sessionStorage.removeItem(STORAGE_KEY);
      setPending(null);
      setRestored(true);
      window.setTimeout(() => window.location.reload(), 700);
    } catch (restoreError) {
      setError(getErrorMessage(restoreError, "Unable to restore the deleted record."));
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[70] w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-slate-700 bg-slate-950 p-4 text-white shadow-2xl"
      role="status"
    >
      {restored ? (
        <p className="font-semibold">Restored successfully.</p>
      ) : (
        <>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-semibold">Deleted</p>
              <p className="mt-1 text-sm text-slate-300">{pending?.label}</p>
            </div>
            <button
              className="rounded-lg bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-950 dark:text-slate-100 disabled:opacity-50"
              disabled={restoring}
              onClick={() => void undo()}
              type="button"
            >
              {restoring ? "Restoring…" : "Undo"}
            </button>
          </div>
          {error ? <p className="mt-3 text-sm text-red-300">{error}</p> : null}
        </>
      )}
    </div>
  );
}

function parsePayload(value: string | null): DeletionUndoPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<DeletionUndoPayload>;
    return typeof parsed.deletionRecordId === "string" &&
      typeof parsed.label === "string" &&
      typeof parsed.undoUntil === "string"
      ? (parsed as DeletionUndoPayload)
      : null;
  } catch {
    return null;
  }
}
