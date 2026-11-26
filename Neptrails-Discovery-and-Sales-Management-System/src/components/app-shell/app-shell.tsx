"use client";

import {
  BarChart3,
  Building2,
  Database,
  LayoutDashboard,
  MapPinned,
  Route,
  Megaphone,
  Menu,
  PhoneCall,
  ScrollText,
  ShieldCheck,
  Tags,
  Trash2,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { LogoutButton } from "@/components/auth/logout-button";
import { NeptrailsLogo } from "@/components/brand/neptrails-logo";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { DeletionUndoBanner } from "@/components/deletion/deletion-undo";
import { GlobalDiscoverySearch } from "@/components/app-shell/global-discovery-search";
import { AreaNotifications } from "@/components/app-shell/area-notifications";

import {
  findActiveNavigationItem,
  type AppShellUser,
  type NavigationGroup,
  type NavigationIcon,
} from "./navigation";

type AppShellProps = {
  canSearchDiscoveries: boolean;
  children: ReactNode;
  navigation: readonly NavigationGroup[];
  user: AppShellUser;
};

const NAVIGATION_ICONS: Record<NavigationIcon, LucideIcon> = {
  analytics: BarChart3,
  marketing: Megaphone,
  area: MapPinned,
  "trail-route": Route,
  audit: ScrollText,
  dashboard: LayoutDashboard,
  data: Database,
  deleted: Trash2,
  discovery: Building2,
  roles: ShieldCheck,
  sales: PhoneCall,
  type: Tags,
  users: Users,
};

export function AppShell({ canSearchDiscoveries, children, navigation, user }: AppShellProps) {
  const pathname = usePathname();
  const activeItem = findActiveNavigationItem(navigation, pathname);
  const [isMobileNavigationOpen, setIsMobileNavigationOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const mobileNavigationRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isMobileNavigationOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    const desktopMediaQuery = window.matchMedia("(min-width: 1024px)");
    const menuButton = menuButtonRef.current;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsMobileNavigationOpen(false);
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusableElements =
        mobileNavigationRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );

      if (!focusableElements?.length) {
        event.preventDefault();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    }

    function handleDesktopChange(event: MediaQueryListEvent) {
      if (event.matches) {
        setIsMobileNavigationOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    desktopMediaQuery.addEventListener("change", handleDesktopChange);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      desktopMediaQuery.removeEventListener("change", handleDesktopChange);
      menuButton?.focus();
    };
  }, [isMobileNavigationOpen]);

  function closeMobileNavigation() {
    setIsMobileNavigationOpen(false);
  }

  return (
    <div className="app-shell-frame min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-950 dark:text-slate-100">
      <DeletionUndoBanner />
      <a
        className="sr-only z-[60] rounded-lg bg-white dark:bg-slate-900 px-4 py-2 font-semibold text-slate-950 dark:text-slate-100 shadow focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
        href="#main-content"
      >
        Skip to main content
      </a>

      <aside className="app-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 lg:flex lg:flex-col">
        <SidebarContent
          navigation={navigation}
          pathname={pathname}
          user={user}
        />
      </aside>

      {isMobileNavigationOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm"
            onClick={closeMobileNavigation}
          />
          <aside
            aria-labelledby="mobile-navigation-title"
            aria-modal="true"
            className="app-sidebar relative flex h-full w-[min(18rem,88vw)] flex-col bg-white dark:bg-slate-950 shadow-2xl"
            id="mobile-navigation"
            ref={mobileNavigationRef}
            role="dialog"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 px-5 py-4">
              <p
                className="text-sm font-semibold text-slate-900 dark:text-white"
                id="mobile-navigation-title"
              >
                Navigation
              </p>
              <button
                aria-label="Close navigation"
                className="rounded-lg p-2 text-slate-600 dark:text-slate-300 transition hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                onClick={closeMobileNavigation}
                ref={closeButtonRef}
                type="button"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>
            <SidebarContent
              navigation={navigation}
              onNavigate={() => closeMobileNavigation()}
              pathname={pathname}
              showAccountActions
              user={user}
            />
          </aside>
        </div>
      ) : null}

      <div className="app-shell-main min-h-screen min-w-0 lg:pl-64">
        <header className="app-topbar sticky top-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
          <div className="app-topbar-inner flex min-h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
            <button
              aria-controls="mobile-navigation"
              aria-expanded={isMobileNavigationOpen}
              aria-label="Open navigation"
              className="rounded-lg border border-slate-200 dark:border-slate-800 p-2 text-slate-700 dark:text-slate-300 transition hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 lg:hidden"
              onClick={() => setIsMobileNavigationOpen(true)}
              ref={menuButtonRef}
              type="button"
            >
              <Menu aria-hidden="true" className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-100">
                {activeItem?.label ?? "Application"}
              </p>
              <p className="hidden truncate text-xs text-slate-500 dark:text-slate-400 sm:block">
                Neptrails Discovery and Sales Management System
              </p>
            </div>

            {canSearchDiscoveries ? <GlobalDiscoverySearch /> : null}
            {canSearchDiscoveries ? <AreaNotifications /> : null}
            <ThemeSwitcher />
            <div className="hidden min-w-0 items-center gap-4 sm:flex">
              <div className="hidden min-w-0 text-right xl:block">
                <p className="max-w-48 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {user.name}
                </p>
                <p className="max-w-48 truncate text-xs text-slate-500 dark:text-slate-400">
                  {user.email}
                </p>
              </div>
              <Link
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 transition hover:bg-slate-50 dark:hover:bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
                href="/change-password"
              >
                Change password
              </Link>
              <LogoutButton />
            </div>
          </div>
        </header>

        <div className="app-main-content min-w-0" id="main-content" tabIndex={-1}>
          {children}
        </div>
      </div>
    </div>
  );
}

type SidebarContentProps = {
  navigation: readonly NavigationGroup[];
  onNavigate?: () => void;
  pathname: string;
  showAccountActions?: boolean;
  user: AppShellUser;
};

function SidebarContent({
  navigation,
  onNavigate,
  pathname,
  showAccountActions = false,
  user,
}: SidebarContentProps) {
  const activeItemId = findActiveNavigationItem(navigation, pathname)?.id;

  return (
    <>
      <div className="border-b border-slate-200 dark:border-white/10 px-6 py-5">
        <Link
          className="block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          href="/app"
          onClick={onNavigate}
        >
          <NeptrailsLogo />
          <span className="mt-2 block text-lg font-semibold leading-6 text-slate-900 dark:text-white">
            Discovery &amp; Sales
          </span>
          <span className="mt-1 block text-xs leading-5 text-slate-500 dark:text-slate-400">
            Management System
          </span>
        </Link>
      </div>

      <nav
        aria-label="Application navigation"
        className="app-navigation flex-1 space-y-7 overflow-y-auto px-4 py-6"
      >
        {navigation.map((group) => (
          <div key={group.id}>
            <p className="px-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
              {group.label}
            </p>
            <ul className="mt-2 space-y-1">
              {group.items.map((item) => (
                <NavigationEntry
                  activeItemId={activeItemId}
                  item={item}
                  key={item.id}
                  onNavigate={onNavigate}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-200 dark:border-white/10 p-4">
        <UserSummary user={user} />
        {showAccountActions ? (
          <div className="mt-4 grid gap-2 border-t border-slate-200 dark:border-white/10 pt-4">
            <Link
              className="rounded-lg border border-slate-300 dark:border-white/15 px-3 py-2 text-center text-sm font-semibold text-slate-800 dark:text-slate-100 transition hover:bg-slate-100 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              href="/change-password"
              onClick={onNavigate}
            >
              Change password
            </Link>
            <LogoutButton />
          </div>
        ) : null}
      </div>
    </>
  );
}

type NavigationEntryProps = {
  activeItemId?: NavigationGroup["items"][number]["id"];
  item: NavigationGroup["items"][number];
  onNavigate?: () => void;
};

function NavigationEntry({
  activeItemId,
  item,
  onNavigate,
}: NavigationEntryProps) {
  const Icon = NAVIGATION_ICONS[item.icon];
  const children = item.children ?? [];
  const isActive = isItemActive(item, activeItemId);

  if (children.length > 0) {
    return (
      <li>
        <div
          className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm ${
            isActive
              ? "bg-slate-100 dark:bg-white/5 font-semibold text-slate-900 dark:text-white shadow-[inset_3px_0_0_0_#286146]"
              : "font-medium text-slate-600 dark:text-slate-300"
          }`}
        >
          <Icon
            aria-hidden="true"
            className={`h-5 w-5 shrink-0 ${isActive ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400"}`}
          />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
        </div>
        <ul
          aria-label={`${item.label} pages`}
          className="ml-5 mt-1 space-y-1 border-l border-slate-200 dark:border-white/10 pl-3"
        >
          {children.map((child) => (
            <NavigationEntry
              activeItemId={activeItemId}
              item={child}
              key={child.id}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      </li>
    );
  }

  if (!item.href) return null;

  return (
    <li>
      <Link
        aria-current={isActive ? "page" : undefined}
        className={`group flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
          isActive
            ? "bg-emerald-500/15 font-semibold text-slate-900 dark:text-white"
            : "font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white"
        }`}
        href={item.href}
        onClick={onNavigate}
      >
        <Icon
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 ${isActive ? "text-emerald-700 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-300"}`}
        />
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        <NavigationPendingIndicator />
      </Link>
    </li>
  );
}

function NavigationPendingIndicator() {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-full border-2 border-emerald-600 border-t-transparent transition-opacity ${pending ? "delay-100 opacity-100 motion-safe:animate-spin" : "opacity-0"}`} />;
}

function isItemActive(
  item: NavigationGroup["items"][number],
  activeItemId: NavigationGroup["items"][number]["id"] | undefined,
): boolean {
  return Boolean(
    item.id === activeItemId ||
      item.children?.some((child) => isItemActive(child, activeItemId)),
  );
}

function UserSummary({ user }: { user: AppShellUser }) {
  const roleNames = user.roles.map(({ name }) => name).join(", ");

  return (
    <div className="flex min-w-0 items-center gap-3">
      <div
        aria-hidden="true"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-sm font-bold text-emerald-700 dark:text-emerald-300"
      >
        {getInitials(user.name)}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{user.name}</p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</p>
        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
          {roleNames || "No active Role"}
        </p>
      </div>
    </div>
  );
}

function getInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return initials || "U";
}
