import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell/app-shell";
import {
  buildNavigation,
  toAppShellUser,
} from "@/components/app-shell/navigation";
import { requireAppUser } from "@/server/auth/page-access";

type AppLayoutProps = Readonly<{
  children: ReactNode;
}>;

export default async function AppLayout({ children }: AppLayoutProps) {
  const user = await requireAppUser();

  return (
    <AppShell
      canSearchDiscoveries={user.permissions.includes("DISCOVERY_VIEW")}
      navigation={buildNavigation(user.permissions, user.roles)}
      user={toAppShellUser(user)}
    >
      {children}
    </AppShell>
  );
}
