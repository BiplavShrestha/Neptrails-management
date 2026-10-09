"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";

type LogoutResponse = {
  ok?: boolean;
  error?: {
    message?: string;
  };
};

export function LogoutButton() {
  const router = useRouter();
  const errorId = useId();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function logout() {
    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as
        | LogoutResponse
        | null;

      if (!response.ok || body?.ok !== true) {
        setErrorMessage(
          body?.error?.message ?? "Unable to sign out. Please try again.",
        );
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      setErrorMessage("Unable to sign out. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col items-stretch gap-1">
      <button
        aria-describedby={errorMessage ? errorId : undefined}
        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:opacity-60"
        disabled={isSubmitting}
        onClick={logout}
        type="button"
      >
        {isSubmitting ? "Signing out…" : "Sign out"}
      </button>
      {errorMessage ? (
        <p
          aria-live="polite"
          className="max-w-56 text-xs leading-4 text-red-600"
          id={errorId}
          role="alert"
        >
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
