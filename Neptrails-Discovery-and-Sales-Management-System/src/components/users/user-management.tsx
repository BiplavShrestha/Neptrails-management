"use client";

import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { LoadingSkeleton, PageLoadingSkeleton } from "@/components/app-shell/loading-states";
import { readViewState, useHydrated, useRememberedScroll, viewChoice, viewFields, viewPage, viewText, writeViewState } from "@/lib/view-state";

const MINIMUM_PASSWORD_LENGTH = 12;
const DEFAULT_PAGE_SIZE = 20;

const inputClassName =
  "mt-2 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-950 dark:text-slate-100 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:focus:ring-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-100 dark:disabled:bg-slate-800";
const secondaryButtonClassName =
  "rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-slate-200 transition hover:bg-slate-50 dark:hover:bg-slate-950 disabled:cursor-not-allowed disabled:opacity-50";
const primaryButtonClassName =
  "rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50";
const dangerButtonClassName =
  "rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50";

type ManagedRole = {
  id: string;
  name: string;
  isActive: boolean;
};

type ManagedUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: ManagedRole[];
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

type UserListResponse = {
  users: ManagedUser[];
  pagination: Pagination;
};

type RolesResponse = {
  roles: ManagedRole[];
};

type UserResponse = {
  user: ManagedUser;
};

type SuccessResponse = {
  success: true;
};

type ApiErrorResponse = {
  error?: {
    code?: string;
    message?: string;
  };
};

type StatusFilter = "all" | "active" | "inactive";
type SortBy = "name" | "email" | "createdAt" | "lastLoginAt" | "isActive";
type SortOrder = "asc" | "desc";
type UserDialogKind = "edit" | "roles" | "toggle" | "reset";
type DialogState =
  | { kind: "create" }
  | { kind: UserDialogKind; user: ManagedUser }
  | null;

type UserManagementProps = {
  actorId: string;
  permissions: string[];
};

const EMPTY_PAGINATION: Pagination = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  total: 0,
  totalPages: 0,
};

export function UserManagement({ actorId, permissions }: UserManagementProps) {
  const viewKey = `neptrails:view:${actorId}:users`;
  const hydrated = useHydrated();
  const [rememberedView] = useState(() => readViewState(viewKey, { page: 1, pageSize: DEFAULT_PAGE_SIZE, searchDraft: "", search: "", status: "all" as StatusFilter, roleId: "", sortBy: "createdAt" as SortBy, sortOrder: "desc" as SortOrder }, (value) => {
    const saved = viewFields(value);
    return { page: viewPage(saved.page), pageSize: saved.pageSize === 10 || saved.pageSize === 20 || saved.pageSize === 50 ? saved.pageSize : DEFAULT_PAGE_SIZE, searchDraft: viewText(saved.searchDraft), search: viewText(saved.search), status: viewChoice(saved.status, ["all", "active", "inactive"], "all"), roleId: viewText(saved.roleId), sortBy: viewChoice(saved.sortBy, ["createdAt", "name", "email", "lastLoginAt", "isActive"], "createdAt"), sortOrder: viewChoice(saved.sortOrder, ["asc", "desc"], "desc") };
  }));
  const permissionSet = useMemo(() => new Set(permissions), [permissions]);
  const canCreate = permissionSet.has("USER_CREATE");
  const canEdit = permissionSet.has("USER_EDIT");
  const canDisable = permissionSet.has("USER_DISABLE");
  const canResetPassword = permissionSet.has("USER_PASSWORD_RESET");
  const canManageSuperAdmin = permissionSet.has("ROLE_MANAGE");

  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [pagination, setPagination] =
    useState<Pagination>(EMPTY_PAGINATION);
  const [roleOptions, setRoleOptions] = useState<ManagedRole[]>([]);
  const [page, setPage] = useState(rememberedView.page);
  const [pageSize, setPageSize] = useState(rememberedView.pageSize);
  const [searchDraft, setSearchDraft] = useState(rememberedView.searchDraft);
  const [search, setSearch] = useState(rememberedView.search);
  const [status, setStatus] = useState<StatusFilter>(rememberedView.status);
  const [roleId, setRoleId] = useState(rememberedView.roleId);
  const [sortBy, setSortBy] = useState<SortBy>(rememberedView.sortBy);
  const [sortOrder, setSortOrder] = useState<SortOrder>(rememberedView.sortOrder);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingRoles, setIsLoadingRoles] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [roleError, setRoleError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [loadingUserId, setLoadingUserId] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated) writeViewState(viewKey, { page, pageSize, searchDraft, search, status, roleId, sortBy, sortOrder });
  }, [hydrated, viewKey, page, pageSize, searchDraft, search, status, roleId, sortBy, sortOrder]);
  useRememberedScroll(viewKey, hydrated && !isLoading && !isLoadingRoles);

  useEffect(() => {
    const controller = new AbortController();

    async function loadRoles() {
      setIsLoadingRoles(true);
      setRoleError(null);

      try {
        const body = await requestJson<RolesResponse>("/api/users/roles", {
          cache: "no-store",
          signal: controller.signal,
        });
        setRoleOptions(body.roles);
      } catch (error) {
        if (!controller.signal.aborted) {
          setRoleError(getErrorMessage(error, "Unable to load Roles."));
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingRoles(false);
        }
      }
    }

    void loadRoles();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      pageSize: String(pageSize),
      status,
      sortBy,
      sortOrder,
    });
    if (search) query.set("search", search);
    if (roleId) query.set("roleId", roleId);

    async function loadUsers() {
      setIsLoading(true);
      setPageError(null);

      try {
        const body = await requestJson<UserListResponse>(
          `/api/users?${query.toString()}`,
          { cache: "no-store", signal: controller.signal },
        );

        if (
          body.pagination.totalPages > 0 &&
          page > body.pagination.totalPages
        ) {
          setPage(body.pagination.totalPages);
          return;
        }

        setUsers(body.users);
        setPagination(body.pagination);
      } catch (error) {
        if (!controller.signal.aborted) {
          setPageError(getErrorMessage(error, "Unable to load Users."));
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    void loadUsers();
    return () => controller.abort();
  }, [page, pageSize, refreshKey, roleId, search, sortBy, sortOrder, status]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchDraft.trim());
  }

  function resetFilters() {
    setSearchDraft("");
    setSearch("");
    setStatus("all");
    setRoleId("");
    setSortBy("createdAt");
    setSortOrder("desc");
    setPage(1);
  }

  async function openUserDialog(kind: UserDialogKind, summary: ManagedUser) {
    setLoadingUserId(summary.id);
    setPageError(null);
    setDialogError(null);

    try {
      const body = await requestJson<UserResponse>(
        `/api/users/${encodeURIComponent(summary.id)}`,
        { cache: "no-store" },
      );
      setDialog({ kind, user: body.user });
    } catch (error) {
      setPageError(
        getErrorMessage(error, "Unable to load the selected User."),
      );
    } finally {
      setLoadingUserId(null);
    }
  }

  function openCreateDialog() {
    setDialogError(null);
    setDialog({ kind: "create" });
  }

  function closeDialog() {
    if (!isMutating) {
      setDialog(null);
      setDialogError(null);
    }
  }

  async function runMutation<T>(
    url: string,
    method: "POST" | "PATCH" | "PUT",
    payload?: unknown,
  ): Promise<T | null> {
    setIsMutating(true);
    setDialogError(null);
    setNotice(null);

    try {
      return await requestJson<T>(url, {
        method,
        ...(payload === undefined
          ? {}
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }),
      });
    } catch (error) {
      setDialogError(
        getErrorMessage(error, "The requested User change could not be saved."),
      );
      return null;
    } finally {
      setIsMutating(false);
    }
  }

  function finishMutation(message: string, options: { firstPage?: boolean } = {}) {
    setDialog(null);
    setDialogError(null);
    setNotice(message);
    if (options.firstPage) setPage(1);
    setRefreshKey((value) => value + 1);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const temporaryPassword = String(form.get("temporaryPassword") ?? "");
    const confirmTemporaryPassword = String(
      form.get("confirmTemporaryPassword") ?? "",
    );

    if (temporaryPassword.length < MINIMUM_PASSWORD_LENGTH) {
      setDialogError(
        `Temporary password must be at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    if (temporaryPassword !== confirmTemporaryPassword) {
      setDialogError("Temporary password and confirmation must match.");
      return;
    }

    const phone = String(form.get("phone") ?? "").trim();
    const result = await runMutation<UserResponse>("/api/users", "POST", {
      name: String(form.get("name") ?? ""),
      email: String(form.get("email") ?? ""),
      phone: phone || null,
      temporaryPassword,
      roleIds: form.getAll("roleIds").map(String),
    });

    if (result) {
      formElement.reset();
      finishMutation(`Created ${result.user.name}.`, { firstPage: true });
    }
  }

  async function handleProfileUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || dialog.kind !== "edit") return;

    const target = dialog.user;
    const form = new FormData(event.currentTarget);
    const phone = String(form.get("phone") ?? "").trim();
    const result = await runMutation<UserResponse>(
      `/api/users/${encodeURIComponent(target.id)}`,
      "PATCH",
      {
        name: String(form.get("name") ?? ""),
        email: String(form.get("email") ?? ""),
        phone: phone || null,
      },
    );

    if (result) finishMutation(`Updated ${result.user.name}.`);
  }

  async function handleRoleUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || dialog.kind !== "roles") return;

    const target = dialog.user;
    const form = new FormData(event.currentTarget);
    const result = await runMutation<UserResponse>(
      `/api/users/${encodeURIComponent(target.id)}/roles`,
      "PUT",
      { roleIds: form.getAll("roleIds").map(String) },
    );

    if (result) finishMutation(`Updated Roles for ${result.user.name}.`);
  }

  async function handleToggleUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || dialog.kind !== "toggle") return;

    const target = dialog.user;
    const action = target.isActive ? "disable" : "enable";
    const result = await runMutation<UserResponse>(
      `/api/users/${encodeURIComponent(target.id)}/${action}`,
      "POST",
    );

    if (result) {
      finishMutation(
        `${result.user.name} was ${result.user.isActive ? "enabled" : "disabled"}.`,
      );
    }
  }

  async function handlePasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog || dialog.kind !== "reset") return;

    const target = dialog.user;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const temporaryPassword = String(form.get("temporaryPassword") ?? "");
    const confirmTemporaryPassword = String(
      form.get("confirmTemporaryPassword") ?? "",
    );

    if (temporaryPassword.length < MINIMUM_PASSWORD_LENGTH) {
      setDialogError(
        `Temporary password must be at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    if (temporaryPassword !== confirmTemporaryPassword) {
      setDialogError("Temporary password and confirmation must match.");
      return;
    }

    const result = await runMutation<SuccessResponse>(
      `/api/users/${encodeURIComponent(target.id)}/reset-password`,
      "POST",
      { temporaryPassword },
    );

    if (result) {
      formElement.reset();
      finishMutation(`Reset the password for ${target.name}.`);
    }
  }

  const displayedTotalPages = Math.max(1, pagination.totalPages);

  if (!hydrated) return <PageLoadingSkeleton label="Restoring Users view…" />;

  return (
    <main className="bg-slate-50 dark:bg-slate-950 px-4 py-6 text-slate-950 dark:text-slate-100 sm:px-6 sm:py-8 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-300">
              Administration
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight">
              User Management
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">
              Create internal staff accounts, assign active Roles, and manage
              account access.
            </p>
          </div>
          {canCreate ? (
            <button
              className={primaryButtonClassName}
              onClick={openCreateDialog}
              type="button"
            >
              Create User
            </button>
          ) : null}
        </header>

        {notice ? (
          <div
            aria-live="polite"
            className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300"
            role="status"
          >
            {notice}
          </div>
        ) : null}

        {pageError ? (
          <div
            aria-live="polite"
            className="mt-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-800 dark:text-red-300"
            role="alert"
          >
            {pageError}
          </div>
        ) : null}

        <section className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <form
            className="grid gap-4 md:grid-cols-2 xl:grid-cols-6"
            onSubmit={applySearch}
          >
            <label className="md:col-span-2 xl:col-span-2">
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Search</span>
              <input
                className={inputClassName}
                maxLength={100}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Name, email, or phone"
                type="search"
                value={searchDraft}
              />
            </label>

            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Status</span>
              <select
                className={inputClassName}
                onChange={(event) => {
                  setStatus(event.target.value as StatusFilter);
                  setPage(1);
                }}
                value={status}
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>

            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Role</span>
              <select
                className={inputClassName}
                disabled={isLoadingRoles}
                onChange={(event) => {
                  setRoleId(event.target.value);
                  setPage(1);
                }}
                value={roleId}
              >
                <option value="">All Roles</option>
                {roleOptions.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Sort by</span>
              <select
                className={inputClassName}
                onChange={(event) => {
                  setSortBy(event.target.value as SortBy);
                  setPage(1);
                }}
                value={sortBy}
              >
                <option value="createdAt">Created date</option>
                <option value="name">Name</option>
                <option value="email">Email</option>
                <option value="lastLoginAt">Last login</option>
                <option value="isActive">Status</option>
              </select>
            </label>

            <label>
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">Order</span>
              <select
                className={inputClassName}
                onChange={(event) => {
                  setSortOrder(event.target.value as SortOrder);
                  setPage(1);
                }}
                value={sortOrder}
              >
                <option value="asc">Ascending</option>
                <option value="desc">Descending</option>
              </select>
            </label>

            <div className="flex flex-wrap items-end gap-2 md:col-span-2 xl:col-span-6">
              <button className={primaryButtonClassName} type="submit">
                Apply search
              </button>
              <button
                className={secondaryButtonClassName}
                onClick={resetFilters}
                type="button"
              >
                Reset filters
              </button>
            </div>
          </form>

          {roleError ? (
            <p className="mt-4 text-sm text-amber-700 dark:text-amber-300" role="alert">
              {roleError} Role filtering and assignment may be unavailable.
            </p>
          ) : null}
        </section>

        <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <div>
              <h2 className="font-semibold">Internal Users</h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {pagination.total} {pagination.total === 1 ? "User" : "Users"}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
              Rows
              <select
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5 text-slate-900 dark:text-slate-100"
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(1);
                }}
                value={pageSize}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
              </select>
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-950 text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold" scope="col">
                    User
                  </th>
                  <th className="px-5 py-3 font-semibold" scope="col">
                    Status
                  </th>
                  <th className="px-5 py-3 font-semibold" scope="col">
                    Roles
                  </th>
                  <th className="px-5 py-3 font-semibold" scope="col">
                    Password
                  </th>
                  <th className="px-5 py-3 font-semibold" scope="col">
                    Last login
                  </th>
                  <th className="px-5 py-3 font-semibold" scope="col">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {isLoading ? (
                  <tr>
                    <td className="px-5 py-10 text-center text-slate-600 dark:text-slate-400" colSpan={6}>
                      <LoadingSkeleton label="Loading Users…" rows={3} />
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td className="px-5 py-10 text-center text-slate-600 dark:text-slate-400" colSpan={6}>
                      No Users match the current filters.
                    </td>
                  </tr>
                ) : (
                  users.map((user) => {
                    const targetsSuperAdmin = isSuperAdmin(user);
                    const canTarget =
                      !targetsSuperAdmin || canManageSuperAdmin;
                    const isSelf = user.id === actorId;
                    const showEdit = canEdit && canTarget;
                    const showRoles = canEdit && canTarget && !isSelf;
                    const showToggle =
                      canDisable &&
                      canTarget &&
                      !(isSelf && user.isActive);
                    const showReset =
                      canResetPassword && canTarget && !isSelf;
                    const hasActions =
                      showEdit || showRoles || showToggle || showReset;
                    const rowIsLoading = loadingUserId === user.id;

                    return (
                      <tr className="align-top" key={user.id}>
                        <td className="px-5 py-4">
                          <p className="font-semibold text-slate-950 dark:text-slate-100">
                            {user.name}
                            {isSelf ? (
                              <span className="ml-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                You
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-1 text-slate-600 dark:text-slate-400">{user.email}</p>
                          {user.phone ? (
                            <p className="mt-1 text-slate-500 dark:text-slate-400">{user.phone}</p>
                          ) : null}
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge isActive={user.isActive} />
                        </td>
                        <td className="px-5 py-4">
                          <RoleBadges roles={user.roles} />
                        </td>
                        <td className="px-5 py-4 text-slate-600 dark:text-slate-400">
                          {user.mustChangePassword
                            ? "Change required"
                            : "Current"}
                        </td>
                        <td className="whitespace-nowrap px-5 py-4 text-slate-600 dark:text-slate-400">
                          {formatDate(user.lastLoginAt, "Never")}
                        </td>
                        <td className="px-5 py-4">
                          {hasActions ? (
                            <div className="flex min-w-48 flex-wrap gap-2">
                              {showEdit ? (
                                <RowActionButton
                                  disabled={rowIsLoading}
                                  label="Edit"
                                  onClick={() => void openUserDialog("edit", user)}
                                />
                              ) : null}
                              {showRoles ? (
                                <RowActionButton
                                  disabled={rowIsLoading}
                                  label="Roles"
                                  onClick={() => void openUserDialog("roles", user)}
                                />
                              ) : null}
                              {showToggle ? (
                                <RowActionButton
                                  disabled={rowIsLoading}
                                  label={user.isActive ? "Disable" : "Enable"}
                                  onClick={() => void openUserDialog("toggle", user)}
                                />
                              ) : null}
                              {showReset ? (
                                <RowActionButton
                                  disabled={rowIsLoading}
                                  label="Reset password"
                                  onClick={() => void openUserDialog("reset", user)}
                                />
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-slate-400">No actions</span>
                          )}
                          {rowIsLoading ? (
                            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                              Loading…
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-5 py-4">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Page {Math.min(page, displayedTotalPages)} of {displayedTotalPages}
            </p>
            <div className="flex gap-2">
              <button
                className={secondaryButtonClassName}
                disabled={isLoading || page <= 1}
                onClick={() => setPage((value) => Math.max(1, value - 1))}
                type="button"
              >
                Previous
              </button>
              <button
                className={secondaryButtonClassName}
                disabled={
                  isLoading ||
                  pagination.totalPages === 0 ||
                  page >= pagination.totalPages
                }
                onClick={() => setPage((value) => value + 1)}
                type="button"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      </div>

      {dialog?.kind === "create" ? (
        <Modal
          description="Create an internal account with a temporary password. The User must change it after signing in."
          isBusy={isMutating}
          onClose={closeDialog}
          title="Create User"
        >
          <form className="space-y-5" onSubmit={handleCreate}>
            <TextField autoFocus label="Name" maxLength={200} name="name" />
            <TextField
              autoComplete="email"
              label="Email"
              maxLength={320}
              name="email"
              type="email"
            />
            <TextField label="Phone (optional)" maxLength={100} name="phone" />
            <PasswordFields disabled={isMutating} />
            <RoleChecklist
              disabled={isMutating || isLoadingRoles}
              roles={roleOptions}
              selectedRoleIds={[]}
            />
            <DialogError message={dialogError} />
            <FormActions
              isBusy={isMutating}
              onCancel={closeDialog}
              submitLabel="Create User"
              submittingLabel="Creating…"
            />
          </form>
        </Modal>
      ) : null}

      {dialog?.kind === "edit" ? (
        <Modal
          description="Update permitted profile fields. Passwords, Roles, and security state are managed separately."
          isBusy={isMutating}
          onClose={closeDialog}
          title={`Edit ${dialog.user.name}`}
        >
          <form className="space-y-5" onSubmit={handleProfileUpdate}>
            <TextField
              autoFocus
              defaultValue={dialog.user.name}
              label="Name"
              maxLength={200}
              name="name"
            />
            <TextField
              autoComplete="email"
              defaultValue={dialog.user.email}
              label="Email"
              maxLength={320}
              name="email"
              type="email"
            />
            <TextField
              defaultValue={dialog.user.phone ?? ""}
              label="Phone (optional)"
              maxLength={100}
              name="phone"
            />
            <DialogError message={dialogError} />
            <FormActions
              isBusy={isMutating}
              onCancel={closeDialog}
              submitLabel="Save profile"
              submittingLabel="Saving…"
            />
          </form>
        </Modal>
      ) : null}

      {dialog?.kind === "roles" ? (
        <Modal
          description="Select the complete active Role set for this User. Clearing every selection removes all Role assignments."
          isBusy={isMutating}
          onClose={closeDialog}
          title={`Roles for ${dialog.user.name}`}
        >
          <form className="space-y-5" onSubmit={handleRoleUpdate}>
            <RoleChecklist
              disabled={isMutating || isLoadingRoles}
              roles={roleOptions}
              selectedRoleIds={dialog.user.roles.map((role) => role.id)}
            />
            <DialogError message={dialogError} />
            <FormActions
              isBusy={isMutating}
              onCancel={closeDialog}
              submitLabel="Save Roles"
              submittingLabel="Saving…"
            />
          </form>
        </Modal>
      ) : null}

      {dialog?.kind === "toggle" ? (
        <Modal
          description={
            dialog.user.isActive
              ? "Disabling this User prevents authentication and revokes all active Sessions. The account and its history are preserved."
              : "Enabling this User allows authentication again. Previously revoked Sessions remain revoked."
          }
          isBusy={isMutating}
          onClose={closeDialog}
          title={`${dialog.user.isActive ? "Disable" : "Enable"} ${dialog.user.name}?`}
        >
          <form onSubmit={handleToggleUser}>
            <DialogError message={dialogError} />
            <FormActions
              danger={dialog.user.isActive}
              isBusy={isMutating}
              onCancel={closeDialog}
              submitLabel={dialog.user.isActive ? "Disable User" : "Enable User"}
              submittingLabel={dialog.user.isActive ? "Disabling…" : "Enabling…"}
            />
          </form>
        </Modal>
      ) : null}

      {dialog?.kind === "reset" ? (
        <Modal
          description="All Sessions for this User will be revoked. The User will be required to change this temporary password after the next login."
          isBusy={isMutating}
          onClose={closeDialog}
          title={`Reset password for ${dialog.user.name}`}
        >
          <form className="space-y-5" onSubmit={handlePasswordReset}>
            <PasswordFields autoFocus disabled={isMutating} />
            <DialogError message={dialogError} />
            <FormActions
              isBusy={isMutating}
              onCancel={closeDialog}
              submitLabel="Reset password"
              submittingLabel="Resetting…"
            />
          </form>
        </Modal>
      ) : null}
    </main>
  );
}

type TextFieldProps = {
  autoComplete?: string;
  autoFocus?: boolean;
  defaultValue?: string;
  label: string;
  maxLength: number;
  name: string;
  type?: "email" | "text";
};

function TextField({
  autoComplete,
  autoFocus,
  defaultValue,
  label,
  maxLength,
  name,
  type = "text",
}: TextFieldProps) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>
      <input
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        className={inputClassName}
        defaultValue={defaultValue}
        maxLength={maxLength}
        name={name}
        required={!label.includes("optional")}
        type={type}
      />
    </label>
  );
}

type PasswordFieldsProps = {
  autoFocus?: boolean;
  disabled: boolean;
};

function PasswordFields({ autoFocus, disabled }: PasswordFieldsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Temporary password
        </span>
        <input
          autoComplete="new-password"
          autoFocus={autoFocus}
          className={inputClassName}
          disabled={disabled}
          minLength={MINIMUM_PASSWORD_LENGTH}
          name="temporaryPassword"
          required
          type="password"
        />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
          Confirm temporary password
        </span>
        <input
          autoComplete="new-password"
          className={inputClassName}
          disabled={disabled}
          minLength={MINIMUM_PASSWORD_LENGTH}
          name="confirmTemporaryPassword"
          required
          type="password"
        />
      </label>
      <p className="text-sm text-slate-600 dark:text-slate-400 sm:col-span-2">
        Use at least {MINIMUM_PASSWORD_LENGTH} characters. The password is sent
        only with this protected request and is never shown by the application.
      </p>
    </div>
  );
}

type RoleChecklistProps = {
  disabled: boolean;
  roles: ManagedRole[];
  selectedRoleIds: string[];
};

function RoleChecklist({
  disabled,
  roles,
  selectedRoleIds,
}: RoleChecklistProps) {
  const selected = new Set(selectedRoleIds);

  return (
    <fieldset disabled={disabled}>
      <legend className="text-sm font-medium text-slate-800 dark:text-slate-200">Active Roles</legend>
      {roles.length === 0 ? (
        <p className="mt-2 rounded-lg bg-slate-50 dark:bg-slate-950 px-3 py-3 text-sm text-slate-600 dark:text-slate-400">
          No assignable active Roles are available.
        </p>
      ) : (
        <div className="mt-2 grid gap-2 rounded-lg border border-slate-200 dark:border-slate-800 p-3 sm:grid-cols-2">
          {roles.map((role) => (
            <label
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-950"
              key={role.id}
            >
              <input
                defaultChecked={selected.has(role.id)}
                name="roleIds"
                type="checkbox"
                value={role.id}
              />
              {role.name}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

type ModalProps = {
  children: ReactNode;
  description: string;
  isBusy: boolean;
  onClose: () => void;
  title: string;
};

function Modal({ children, description, isBusy, onClose, title }: ModalProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !isBusy) onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isBusy, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      role="presentation"
    >
      <section
        aria-describedby="user-dialog-description"
        aria-labelledby="user-dialog-title"
        aria-modal="true"
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl"
        role="dialog"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              className="text-xl font-semibold tracking-tight"
              id="user-dialog-title"
            >
              {title}
            </h2>
            <p
              className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400"
              id="user-dialog-description"
            >
              {description}
            </p>
          </div>
          <button
            aria-label="Close dialog"
            className="rounded-lg px-2 py-1 text-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-50"
            disabled={isBusy}
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>
        <div className="mt-6">{children}</div>
      </section>
    </div>
  );
}

type FormActionsProps = {
  danger?: boolean;
  isBusy: boolean;
  onCancel: () => void;
  submitLabel: string;
  submittingLabel: string;
};

function FormActions({
  danger = false,
  isBusy,
  onCancel,
  submitLabel,
  submittingLabel,
}: FormActionsProps) {
  return (
    <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5">
      <button
        className={secondaryButtonClassName}
        disabled={isBusy}
        onClick={onCancel}
        type="button"
      >
        Cancel
      </button>
      <button
        className={danger ? dangerButtonClassName : primaryButtonClassName}
        disabled={isBusy}
        type="submit"
      >
        {isBusy ? submittingLabel : submitLabel}
      </button>
    </div>
  );
}

function DialogError({ message }: { message: string | null }) {
  return message ? (
    <p
      aria-live="polite"
      className="rounded-lg bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-700 dark:text-red-300"
      role="alert"
    >
      {message}
    </p>
  ) : null;
}

function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      className={
        isActive
          ? "inline-flex rounded-full bg-emerald-100 dark:bg-emerald-950 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
          : "inline-flex rounded-full bg-slate-200 dark:bg-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300"
      }
    >
      {isActive ? "Active" : "Inactive"}
    </span>
  );
}

function RoleBadges({ roles }: { roles: ManagedRole[] }) {
  if (roles.length === 0) {
    return <span className="text-slate-400">None</span>;
  }

  return (
    <div className="flex max-w-xs flex-wrap gap-1.5">
      {roles.map((role) => (
        <span
          className={
            role.isActive
              ? "rounded-full bg-sky-50 px-2 py-1 text-xs font-medium text-sky-800"
              : "rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400 line-through"
          }
          key={role.id}
        >
          {role.name}
        </span>
      ))}
    </div>
  );
}

type RowActionButtonProps = {
  disabled: boolean;
  label: string;
  onClick: () => void;
};

function RowActionButton({ disabled, label, onClick }: RowActionButtonProps) {
  return (
    <button
      className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-950 disabled:cursor-not-allowed disabled:opacity-50"
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      {label}
    </button>
  );
}

function isSuperAdmin(user: ManagedUser): boolean {
  return user.roles.some(
    (role) => role.name === "SUPER_ADMIN" && role.isActive,
  );
}

function formatDate(value: string | null, fallback: string): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = (await response.json().catch(() => null)) as
    | ApiErrorResponse
    | T
    | null;

  if (!response.ok) {
    const errorBody = body as ApiErrorResponse | null;
    throw new Error(
      errorBody?.error?.message ?? "The request could not be completed.",
    );
  }

  return body as T;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
