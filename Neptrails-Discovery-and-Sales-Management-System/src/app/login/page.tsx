import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/login-form";
import { NeptrailsLogo } from "@/components/brand/neptrails-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { getCurrentSession } from "@/server/auth/current-user";

export default async function LoginPage() {
  const session = await getCurrentSession();

  if (session) {
    redirect(session.user.mustChangePassword ? "/change-password" : "/app");
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950 px-6 py-24 text-slate-950 dark:text-slate-100">
      <div className="absolute right-6 top-6"><ThemeSwitcher /></div>
      <section className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
        <NeptrailsLogo />
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">
          Discovery &amp; Sales
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
          Sign in with your internal account.
        </p>
        <LoginForm />
      </section>
    </main>
  );
}
