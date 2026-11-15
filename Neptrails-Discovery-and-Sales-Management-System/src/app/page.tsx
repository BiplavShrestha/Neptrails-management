import { redirect } from "next/navigation";

import { getCurrentSession } from "@/server/auth/current-user";
import { getRootDestination } from "@/server/auth/page-access";

export default async function Home() {
  const session = await getCurrentSession();

  redirect(getRootDestination(session?.user ?? null));
}
