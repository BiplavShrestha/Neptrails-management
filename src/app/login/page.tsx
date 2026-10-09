import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/login-form";
import { getCurrentSession } from "@/server/auth/current-user";

export default async function LoginPage() {
  const session = await getCurrentSession();

  if (session) {
    redirect(session.user.mustChangePassword ? "/change-password" : "/app");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-12 text-slate-950">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-700">
          NepTrails
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">
          Discovery &amp; Sales
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Sign in with your internal account.
        </p>
        <LoginForm />
      </section>
    </main>
  );
}
