"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { getErrorMessage, inputClassName, primaryButtonClassName, requestJson, secondaryButtonClassName } from "@/components/discovery/management-shared";

type Role = { id: string; name: string; description: string | null; isSystem: boolean; isActive: boolean; createdAt: string; updatedAt: string; permissionCount?: number; userCount?: number };
type Permission = { id: string; key: string; description: string | null };
type RoleDetail = Role & { permissions: Permission[]; userCount: number };
type Group = { name: string; permissions: Permission[] };
type PageResult = { roles: Role[]; pagination: { page: number; totalPages: number; total: number } };

export function RoleManagement() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RoleDetail | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const permissionById = useMemo(() => new Map(groups.flatMap((group) => group.permissions.map((permission) => [permission.id, permission] as const))), [groups]);

  const fetchRoles = useCallback(async () =>
    requestJson<PageResult>(`/api/roles?page=${page}&search=${encodeURIComponent(search)}&status=${status}`, { cache: "no-store" }),
  [page, search, status]);

  const fetchRoleDetail = useCallback(async (id: string) => {
    const [roleResult, permissionResult] = await Promise.all([
      requestJson<{ role: RoleDetail }>(`/api/roles/${id}`, { cache: "no-store" }),
      requestJson<{ groups: Group[] }>("/api/permissions", { cache: "no-store" }),
    ]);
    return { role: roleResult.role, groups: permissionResult.groups };
  }, []);

  useEffect(() => {
    let active = true;
    fetchRoles()
      .then((result) => {
        if (active) {
          setRoles(result.roles);
          setTotalPages(result.pagination.totalPages);
        }
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause, "Could not load Roles."));
      });
    return () => { active = false; };
  }, [fetchRoles]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    fetchRoleDetail(selectedId)
      .then((result) => {
        if (active) {
          setDetail(result.role);
          setSelectedPermissions(result.role.permissions.map(({ id: permissionId }) => permissionId));
          setGroups(result.groups);
        }
      })
      .catch((cause) => {
        if (active) setError(getErrorMessage(cause, "Could not load Role details."));
      });
    return () => { active = false; };
  }, [fetchRoleDetail, selectedId]);

  async function loadRoles() {
    const result = await fetchRoles();
    setRoles(result.roles);
    setTotalPages(result.pagination.totalPages);
  }

  async function loadDetail(id: string) {
    const result = await fetchRoleDetail(id);
    setDetail(result.role);
    setSelectedPermissions(result.role.permissions.map(({ id: permissionId }) => permissionId));
    setGroups(result.groups);
  }

  async function action(run: () => Promise<void>, message: string) {
    setBusy(true); setError(null); setNotice(null);
    try { await run(); setNotice(message); }
    catch (cause) { setError(getErrorMessage(cause, "Role administration request failed.")); }
    finally { setBusy(false); }
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget; const values = new FormData(form);
    await action(async () => {
      const result = await requestJson<{ role: Role }>("/api/roles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: values.get("name"), description: values.get("description") }) });
      setCreating(false); setSelectedId(result.role.id); setPage(1); await loadRoles(); form.reset();
    }, "Role created.");
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!detail) return;
    const values = new FormData(event.currentTarget);
    await action(async () => {
      await requestJson(`/api/roles/${detail.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: values.get("name"), description: values.get("description") }) });
      setEditing(false); await Promise.all([loadRoles(), loadDetail(detail.id)]);
    }, "Role details updated.");
  }

  async function setActive(next: boolean) {
    if (!detail || !window.confirm(`${next ? "Enable" : "Disable"} ${detail.name}? Inactive Roles grant no permissions.`)) return;
    await action(async () => {
      await requestJson(`/api/roles/${detail.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: next }) });
      await Promise.all([loadRoles(), loadDetail(detail.id)]);
    }, next ? "Role enabled." : "Role disabled. Its assigned Users lose permissions from this Role on their next request.");
  }

  async function savePermissions() {
    if (!detail) return;
    const oldIds = new Set(detail.permissions.map(({ id }) => id)); const newIds = new Set(selectedPermissions);
    const added = [...newIds].filter((id) => !oldIds.has(id)).map((id) => permissionById.get(id)?.key).filter(Boolean) as string[];
    const removed = [...oldIds].filter((id) => !newIds.has(id)).map((id) => permissionById.get(id)?.key).filter(Boolean) as string[];
    if (!added.length && !removed.length) { setNotice("No permission changes to save."); return; }
    const summary = [`${added.length} added`, `${removed.length} removed`].join(" · ");
    if (!window.confirm(`Save ${summary} for ${detail.name}? The new permissions take effect on the next request.`)) return;
    await action(async () => {
      await requestJson(`/api/roles/${detail.id}/permissions`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ permissionIds: selectedPermissions }) });
      await loadDetail(detail.id); await loadRoles();
    }, `Permissions updated: ${summary}.`);
  }

  const currentIds = useMemo(() => new Set(detail?.permissions.map(({ id }) => id) ?? []), [detail]);

  return <PageContainer>
    <PageHeader eyebrow="Admin" title="Role Administration" description="Create internal Roles and assign existing catalog Permissions. Changes are checked and audited on the server." />
    {error ? <p role="alert" className="mt-5 rounded-lg bg-red-50 dark:bg-red-950 p-3 text-sm text-red-800 dark:text-red-300">{error}</p> : null}
    {notice ? <p role="status" className="mt-5 rounded-lg bg-emerald-50 dark:bg-emerald-950 p-3 text-sm text-emerald-900 dark:text-emerald-200">{notice}</p> : null}
    <div className="mt-6 grid gap-6 xl:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className="space-y-4">
        <section className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <h2 className="font-semibold">Roles</h2>
          <label className="block text-sm">Search<input className={inputClassName} onChange={(event) => { setSearch(event.target.value); setPage(1); }} value={search} /></label>
          <label className="block text-sm">Status<select className={inputClassName} onChange={(event) => { setStatus(event.target.value); setPage(1); }} value={status}><option value="all">All Roles</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
          <div className="space-y-1">{roles.map((role) => <button aria-current={selectedId === role.id ? "page" : undefined} className={`block w-full rounded-lg px-3 py-2 text-left ${selectedId === role.id ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-950 dark:text-emerald-200" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`} key={role.id} onClick={() => { setSelectedId(role.id); setEditing(false); }} type="button"><span className="font-medium">{role.name}</span><span className="block text-xs text-slate-600 dark:text-slate-400">{role.permissionCount} permissions · {role.userCount} users · {role.isActive ? "Active" : "Inactive"}</span></button>)}</div>
          {!roles.length ? <p className="text-sm text-slate-500 dark:text-slate-400">No Roles match this view.</p> : null}
          <div className="flex items-center justify-between text-xs"><button disabled={page <= 1} onClick={() => setPage(page - 1)} type="button">Previous</button><span>{page} / {Math.max(totalPages, 1)}</span><button disabled={page >= totalPages} onClick={() => setPage(page + 1)} type="button">Next</button></div>
          <button className={primaryButtonClassName} onClick={() => setCreating(!creating)} type="button">Create Role</button>
          {creating ? <form className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3" onSubmit={(event) => void create(event)}><label className="block text-sm">Name<input className={inputClassName} maxLength={64} name="name" pattern="[A-Za-z][A-Za-z0-9_]{1,63}" placeholder="REGIONAL_COORDINATOR" required /></label><label className="block text-sm">Description<textarea className={inputClassName} maxLength={2000} name="description" rows={3} /></label><button className={primaryButtonClassName} disabled={busy}>Create</button></form> : null}
        </section>
      </aside>
      <main className="min-w-0 space-y-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        {!detail ? <p className="text-slate-600 dark:text-slate-400">Select a Role to inspect its assignments.</p> : <>
          <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">{detail.name}</h2><p className="text-sm text-slate-600 dark:text-slate-400">{detail.description || "No description."}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{detail.userCount} assigned Users · {detail.isSystem ? "Seeded system Role" : "Custom Role"} · {detail.isActive ? "Active" : "Inactive"}</p></div><div className="flex gap-2">{!detail.isSystem ? <><button className={secondaryButtonClassName} onClick={() => setEditing(!editing)} type="button">Edit</button><button className={detail.isActive ? "rounded-lg border border-red-300 dark:border-red-900 px-3 py-2 text-sm text-red-800 dark:text-red-300" : secondaryButtonClassName} onClick={() => void setActive(!detail.isActive)} type="button">{detail.isActive ? "Disable" : "Enable"}</button></> : <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-sm text-slate-600 dark:text-slate-400">System managed</span>}</div></header>
          {editing && !detail.isSystem ? <form className="grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-950 p-4 sm:grid-cols-2" onSubmit={(event) => void update(event)}><label className="text-sm">Name<input className={inputClassName} defaultValue={detail.name} maxLength={64} name="name" pattern="[A-Za-z][A-Za-z0-9_]{1,63}" required /></label><label className="text-sm">Description<textarea className={inputClassName} defaultValue={detail.description ?? ""} maxLength={2000} name="description" rows={2} /></label><button className={primaryButtonClassName} disabled={busy}>Save Role</button></form> : null}
          {detail.name === "SUPER_ADMIN" ? <section className="rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950 p-4"><h3 className="font-semibold text-amber-950 dark:text-amber-200">System managed</h3><p className="mt-1 text-sm text-amber-900 dark:text-amber-200">The canonical SUPER_ADMIN permission assignment is read-only to preserve full system authority.</p><p className="mt-2 text-sm text-amber-900 dark:text-amber-200">{detail.permissions.length} catalog Permissions assigned.</p></section> : <section className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Permission assignments</h3><p className="text-sm text-slate-600 dark:text-slate-400">Only existing catalog Permissions can be assigned. Updates are effective on the next request.</p></div><button className={primaryButtonClassName} disabled={busy} onClick={() => void savePermissions()} type="button">Save Permissions</button></div>
            <div className="space-y-4">{groups.map((group) => <fieldset className="rounded-xl border border-slate-200 dark:border-slate-800 p-4" key={group.name}><legend className="px-2 font-semibold">{group.name}</legend><div className="grid gap-2 md:grid-cols-2">{group.permissions.map((permission) => <label className="flex items-start gap-2 rounded-lg p-2 hover:bg-slate-50 dark:hover:bg-slate-950" key={permission.id}><input checked={selectedPermissions.includes(permission.id)} onChange={(event) => setSelectedPermissions((current) => event.target.checked ? [...current, permission.id] : current.filter((id) => id !== permission.id))} type="checkbox" /><span><span className="block font-mono text-xs">{permission.key}</span>{permission.description ? <span className="block text-xs text-slate-600 dark:text-slate-400">{permission.description}</span> : null}</span></label>)}</div></fieldset>)}</div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Selected {selectedPermissions.length} · currently assigned {currentIds.size}</p>
          </section>}
        </>}
      </main>
    </div>
  </PageContainer>;
}
