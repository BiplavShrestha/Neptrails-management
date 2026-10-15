"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

const MINIMUM_PASSWORD_LENGTH = 12;

type ChangePasswordResponse = {
  success?: boolean;
  error?: {
    message?: string;
  };
};

export function ChangePasswordForm() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    const confirmPassword = String(form.get("confirmPassword") ?? "");

    setErrorMessage(null);

    if (newPassword.length < MINIMUM_PASSWORD_LENGTH) {
      setErrorMessage(
        `New password must be at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
      );
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage("New password and confirmation must match.");
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const body = (await response.json()) as ChangePasswordResponse;

      if (!response.ok || body.success !== true) {
        setErrorMessage(
          body.error?.message ?? "Unable to change password. Please try again.",
        );
        return;
      }

      formElement.reset();
      router.replace("/app");
      router.refresh();
    } catch {
      setErrorMessage("Unable to change password. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      <PasswordField
        autoComplete="current-password"
        disabled={isSubmitting}
        label="Current password"
        name="currentPassword"
      />
      <PasswordField
        autoComplete="new-password"
        disabled={isSubmitting}
        label="New password"
        minLength={MINIMUM_PASSWORD_LENGTH}
        name="newPassword"
      />
      <PasswordField
        autoComplete="new-password"
        disabled={isSubmitting}
        label="Confirm new password"
        minLength={MINIMUM_PASSWORD_LENGTH}
        name="confirmPassword"
      />

      <p className="text-sm text-slate-600 dark:text-slate-400">
        Your new password must be at least {MINIMUM_PASSWORD_LENGTH} characters.
      </p>

      {errorMessage ? (
        <p
          aria-live="polite"
          className="rounded-lg bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-700 dark:text-red-300"
          role="alert"
        >
          {errorMessage}
        </p>
      ) : null}

      <button
        className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Changing password…" : "Change password"}
      </button>
    </form>
  );
}

type PasswordFieldProps = {
  autoComplete: "current-password" | "new-password";
  disabled: boolean;
  label: string;
  minLength?: number;
  name: string;
};

function PasswordField({
  autoComplete,
  disabled,
  label,
  minLength,
  name,
}: PasswordFieldProps) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-800 dark:text-slate-200" htmlFor={name}>
        {label}
      </label>
      <input
        autoComplete={autoComplete}
        className="mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2.5 text-base outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:focus:ring-emerald-900"
        disabled={disabled}
        id={name}
        minLength={minLength}
        name={name}
        required
        type="password"
      />
    </div>
  );
}
