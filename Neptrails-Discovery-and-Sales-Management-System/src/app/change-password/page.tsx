import { redirect } from "next/navigation";

import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { LogoutButton } from "@/components/auth/logout-button";
import { NeptrailsLogo } from "@/components/brand/neptrails-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { getCurrentSession } from "@/server/auth/current-user";

export default async function ChangePasswordPage() {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login");
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950 px-6 py-24 text-slate-950 dark:text-slate-100">
      <div className="absolute right-6 top-6"><ThemeSwitcher /></div>
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
        <NeptrailsLogo />
        <p className="mt-5 text-sm font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-300">
          Account security
        </p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">
          {session.user.mustChangePassword
            ? "Change your temporary password"
            : "Change your password"}
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">
          {session.user.mustChangePassword
            ? "You must choose a new password before using the application."
            : "Enter your current password, then choose a new password."}
        </p>
        <ChangePasswordForm />
        <div className="mt-6 border-t border-slate-200 dark:border-slate-800 pt-6">
          <LogoutButton />
        </div>
      </section>
    </main>
  );
}
