"use client";

import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";

export const inputClassName =
  "mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-950 dark:text-slate-100 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:focus:ring-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800";
export const primaryButtonClassName =
  "rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButtonClassName =
  "rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 transition hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50";
export const dangerButtonClassName =
  "rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50";

type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string | string[]>;
  };
};

export class ApiRequestError extends Error {
  readonly code?: string;
  readonly fieldErrors?: Record<string, string | string[]>;

  constructor(body: ApiErrorBody, fallback: string) {
    super(body.error?.message ?? fallback);
    this.name = "ApiRequestError";
    this.code = body.error?.code;
    this.fieldErrors = body.error?.fieldErrors;
  }
}

export async function requestJson<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(url, options);
  let body: unknown;

  try {
    body = await response.json();
  } catch {
    body = {};
  }

  if (!response.ok) {
    throw new ApiRequestError(
      body as ApiErrorBody,
      "The request could not be completed.",
    );
  }

  return body as T;
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function getFieldError(
  error: unknown,
  field: string,
): string | null {
  if (!(error instanceof ApiRequestError)) return null;
  const value = error.fieldErrors?.[field];
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

export function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
        isActive
          ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300"
          : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
      }`}
    >
      {isActive ? "Active" : "Inactive"}
    </span>
  );
}

type PaginationControlsProps = {
  page: number;
  totalPages: number;
  total: number;
  disabled?: boolean;
  onPageChange: (page: number) => void;
};

export function PaginationControls({
  page,
  totalPages,
  total,
  disabled = false,
  onPageChange,
}: PaginationControlsProps) {
  const displayedTotalPages = Math.max(1, totalPages);

  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 dark:border-slate-800 px-4 py-4 text-sm sm:flex-row sm:items-center sm:justify-between">
      <p className="text-slate-600 dark:text-slate-400">
        {total === 0
          ? "No records"
          : `${total.toLocaleString()} record${total === 1 ? "" : "s"}`}
      </p>
      <div className="flex items-center gap-3">
        <button
          className={secondaryButtonClassName}
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          type="button"
        >
          Previous
        </button>
        <span className="min-w-24 text-center text-slate-700 dark:text-slate-300">
          Page {page} of {displayedTotalPages}
        </span>
        <button
          className={secondaryButtonClassName}
          disabled={disabled || totalPages === 0 || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          type="button"
        >
          Next
        </button>
      </div>
    </div>
  );
}

type ManagementDialogProps = {
  busy?: boolean;
  children: ReactNode;
  description?: string;
  onClose: () => void;
  title: string;
};

export function ManagementDialog({
  busy = false,
  children,
  description,
  onClose,
  title,
}: ManagementDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const returnFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) {
        onClose();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );

      if (!focusable?.length) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      returnFocus?.focus();
    };
  }, [busy, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
        onClick={busy ? undefined : onClose}
      />
      <div
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl sm:max-w-2xl sm:rounded-2xl"
        ref={panelRef}
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2
              className="text-xl font-semibold tracking-tight text-slate-950 dark:text-slate-100"
              id={titleId}
            >
              {title}
            </h2>
            {description ? (
              <p
                className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400"
                id={descriptionId}
              >
                {description}
              </p>
            ) : null}
          </div>
          <button
            aria-label="Close dialog"
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm font-semibold text-slate-700 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 disabled:opacity-50"
            disabled={busy}
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function InlineError({ message }: { message: string }) {
  return (
    <p
      aria-live="polite"
      className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-800 dark:text-red-300"
      role="alert"
    >
      {message}
    </p>
  );
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}
