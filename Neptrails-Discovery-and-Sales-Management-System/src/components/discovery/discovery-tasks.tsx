"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  announceDeletionUndo,
  type DeletionApiResponse,
} from "@/components/deletion/deletion-undo";

import {
  type DiscoveryTaskRecord,
  type TaskAssigneeOption,
} from "./discovery-record";
import {
  getErrorMessage,
  InlineError,
  inputClassName,
  ManagementDialog,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
  dangerButtonClassName,
} from "./management-shared";

type DiscoveryTasksProps = {
  discoveryId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canAssign: boolean;
  canComplete: boolean;
  canCancel: boolean;
  canDelete: boolean;
};

type TaskPayload = {
  title: string;
  description: string | null;
  taskType: string | null;
  assignedToId?: string | null;
  dueAt: string | null;
};

type DialogState =
  | { kind: "create" }
  | { kind: "edit" | "complete" | "cancel" | "delete"; task: DiscoveryTaskRecord }
  | null;

export function DiscoveryTasks({
  discoveryId,
  canView,
  canCreate,
  canEdit,
  canAssign,
  canComplete,
  canCancel,
  canDelete,
}: DiscoveryTasksProps) {
  const [tasks, setTasks] = useState<DiscoveryTaskRecord[]>([]);
  const [assignees, setAssignees] = useState<TaskAssigneeOption[]>([]);
  const [isLoading, setIsLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadTasks = useCallback(async (signal?: AbortSignal) => {
    const body = await requestJson<{ tasks: DiscoveryTaskRecord[] }>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/tasks`,
      { cache: "no-store", signal },
    );
    setTasks(body.tasks);
  }, [discoveryId]);

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    async function load() {
      try {
        const requests: Promise<unknown>[] = [loadTasks(controller.signal)];
        if (canAssign) {
          requests.push(
            requestJson<{ users: TaskAssigneeOption[] }>(
              "/api/discoveries/task-assignees",
              { cache: "no-store", signal: controller.signal },
            ).then((body) => setAssignees(body.users)),
          );
        }
        await Promise.all(requests);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Follow-Up Tasks."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [canAssign, canView, loadTasks]);

  if (!canView) return null;

  async function saveTask(payload: TaskPayload) {
    setIsMutating(true); setMutationError(null);
    try {
      const editing = dialog?.kind === "edit" ? dialog.task : null;
      await requestJson(
        editing
          ? `/api/discoveries/${encodeURIComponent(discoveryId)}/tasks/${encodeURIComponent(editing.id)}`
          : `/api/discoveries/${encodeURIComponent(discoveryId)}/tasks`,
        { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) },
      );
      await loadTasks(); setDialog(null);
    } catch (saveError) { setMutationError(saveError); throw saveError; }
    finally { setIsMutating(false); }
  }

  async function completeTask(completionNote: string | null) {
    if (dialog?.kind !== "complete") return;
    await runAction(`/api/discoveries/${encodeURIComponent(discoveryId)}/tasks/${encodeURIComponent(dialog.task.id)}/complete`, { completionNote });
  }

  async function cancelTask() {
    if (dialog?.kind !== "cancel") return;
    await runAction(`/api/discoveries/${encodeURIComponent(discoveryId)}/tasks/${encodeURIComponent(dialog.task.id)}/cancel`, {});
  }

  async function deleteTask() {
    if (dialog?.kind !== "delete") return;
    setIsMutating(true); setMutationError(null);
    try {
      const body = await requestJson<DeletionApiResponse>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}/tasks/${encodeURIComponent(dialog.task.id)}/delete`,
        { method: "POST" },
      );
      announceDeletionUndo({ deletionRecordId: body.deletion.deletionRecordId, label: body.deletion.displayName, undoUntil: body.deletion.undoUntil });
      await loadTasks(); setDialog(null);
    } catch (deleteError) { setMutationError(deleteError); }
    finally { setIsMutating(false); }
  }

  async function runAction(url: string, body: object) {
    setIsMutating(true); setMutationError(null);
    try {
      await requestJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      await loadTasks(); setDialog(null);
    } catch (actionError) { setMutationError(actionError); throw actionError; }
    finally { setIsMutating(false); }
  }

  return <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Follow-Up Tasks</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Operational tasks for this Discovery. Overdue is computed from pending status and due time.</p></div>{canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "create" }); }} type="button">Create Task</button> : null}</div>
    {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
    {isLoading ? <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-400">Loading Tasks…</p> : tasks.length === 0 ? <p className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-400">No Follow-Up Tasks.</p> : <div className="mt-5 overflow-x-auto"><table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-950 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400"><tr><th className="px-4 py-3">Task</th><th className="px-4 py-3">Assignee</th><th className="px-4 py-3">Due</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Actions</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{tasks.map((task) => <tr className="align-top" key={task.id}><td className="px-4 py-4"><p className="font-semibold text-slate-950 dark:text-slate-100">{task.title}</p>{task.taskType ? <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{task.taskType}</p> : null}{task.description ? <p className="mt-2 max-w-md whitespace-pre-wrap text-slate-600 dark:text-slate-400">{task.description}</p> : null}{task.completionNote ? <p className="mt-2 rounded bg-slate-50 dark:bg-slate-950 px-2 py-1 text-xs text-slate-600 dark:text-slate-400">Completion: {task.completionNote}</p> : null}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{task.assignedTo?.name ?? "Unassigned"}</td><td className="px-4 py-4 text-slate-700 dark:text-slate-300">{task.dueAt ? formatDateTime(task.dueAt) : "—"}{task.isOverdue ? <span className="mt-1 block font-semibold text-red-700 dark:text-red-300">Overdue</span> : null}</td><td className="px-4 py-4"><TaskStatus status={task.status} /></td><td className="px-4 py-4"><div className="flex flex-wrap gap-2">{task.status === "PENDING" && canEdit ? <button className={secondaryButtonClassName} onClick={() => openTaskDialog("edit", task)} type="button">Edit</button> : null}{task.status === "PENDING" && canComplete ? <button className={primaryButtonClassName} onClick={() => openTaskDialog("complete", task)} type="button">Complete</button> : null}{task.status === "PENDING" && canCancel ? <button className={secondaryButtonClassName} onClick={() => openTaskDialog("cancel", task)} type="button">Cancel</button> : null}{canDelete ? <button className={dangerButtonClassName} onClick={() => openTaskDialog("delete", task)} type="button">Delete</button> : null}</div></td></tr>)}</tbody></table></div>}
    {dialog?.kind === "create" || dialog?.kind === "edit" ? <ManagementDialog busy={isMutating} description="Task status is controlled by the dedicated Complete and Cancel actions." onClose={() => { if (!isMutating) setDialog(null); }} title={dialog.kind === "edit" ? "Edit Task" : "Create Task"}><TaskForm assignees={assignees} busy={isMutating} canAssign={canAssign} error={mutationError} initial={dialog.kind === "edit" ? dialog.task : undefined} onCancel={() => setDialog(null)} onSave={saveTask} /></ManagementDialog> : null}
    {dialog?.kind === "complete" ? <ManagementDialog busy={isMutating} description="Completion records the current time and optional completion note." onClose={() => { if (!isMutating) setDialog(null); }} title="Complete Task"><CompleteTaskForm busy={isMutating} error={mutationError} onCancel={() => setDialog(null)} onComplete={completeTask} /></ManagementDialog> : null}
    {dialog?.kind === "cancel" ? <ManagementDialog busy={isMutating} description="Cancellation is a terminal state. Create a new Task if more work is needed later." onClose={() => { if (!isMutating) setDialog(null); }} title="Cancel Task"><div className="mt-5"><p className="text-sm text-slate-700 dark:text-slate-300">Cancel <strong>{dialog.task.title}</strong>?</p>{mutationError ? <div className="mt-4"><InlineError message={getErrorMessage(mutationError, "Unable to cancel Task.")} /></div> : null}<div className="mt-6 flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={isMutating} onClick={() => setDialog(null)} type="button">Keep Task</button><button className={primaryButtonClassName} disabled={isMutating} onClick={() => { void cancelTask().catch(() => undefined); }} type="button">{isMutating ? "Cancelling…" : "Confirm cancellation"}</button></div></div></ManagementDialog> : null}
    {dialog?.kind === "delete" ? <ManagementDialog busy={isMutating} description="This immediately moves the Task to Deleted Items. It remains recoverable for 30 days." onClose={() => { if (!isMutating) setDialog(null); }} title="Move Task to Deleted Items?"><div className="mt-5"><p className="text-sm text-slate-700 dark:text-slate-300">Delete <strong>{dialog.task.title}</strong>? Its current status and completion details will be preserved for restore.</p>{mutationError ? <div className="mt-4"><InlineError message={getErrorMessage(mutationError, "Unable to delete Task.")} /></div> : null}<div className="mt-6 flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={isMutating} onClick={() => setDialog(null)} type="button">Cancel</button><button className={dangerButtonClassName} disabled={isMutating} onClick={() => void deleteTask()} type="button">{isMutating ? "Deleting…" : "Move to Deleted Items"}</button></div></div></ManagementDialog> : null}
  </section>;

  function openTaskDialog(kind: "edit" | "complete" | "cancel" | "delete", task: DiscoveryTaskRecord) { setMutationError(null); setDialog({ kind, task }); }
}

function TaskForm({ assignees, busy, canAssign, error, initial, onCancel, onSave }: { assignees: TaskAssigneeOption[]; busy: boolean; canAssign: boolean; error: unknown; initial?: DiscoveryTaskRecord; onCancel: () => void; onSave: (payload: TaskPayload) => Promise<void> }) {
  const [title, setTitle] = useState(initial?.title ?? ""); const [description, setDescription] = useState(initial?.description ?? ""); const [taskType, setTaskType] = useState(initial?.taskType ?? "Follow Up"); const [assignedToId, setAssignedToId] = useState(initial?.assignedToId ?? ""); const [dueAt, setDueAt] = useState(initial?.dueAt ? toDateTimeLocal(initial.dueAt) : ""); const [localError, setLocalError] = useState<string | null>(null);
  const availableAssignees = initial?.assignedTo && !assignees.some(({ id }) => id === initial.assignedTo!.id) ? [...assignees, initial.assignedTo] : assignees;
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(null); try { if (!title.trim()) throw new Error("Title is required."); const dueDate = dueAt ? new Date(dueAt) : null; if (dueDate && Number.isNaN(dueDate.getTime())) throw new Error("Due Date/Time is invalid."); await onSave({ title: title.trim(), description: blankToNull(description), taskType: blankToNull(taskType), ...(canAssign ? { assignedToId: assignedToId || null } : {}), dueAt: dueDate?.toISOString() ?? null }); } catch (submitError) { setLocalError(getErrorMessage(submitError, "Enter valid Task details.")); } }
  return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to save Task.")} /> : null}<FormField label="Title"><input className={inputClassName} disabled={busy} maxLength={500} onChange={(event) => setTitle(event.target.value)} required value={title} /></FormField><div className="grid gap-4 sm:grid-cols-2"><FormField label="Task Type"><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setTaskType(event.target.value)} value={taskType} /></FormField><FormField label="Due Date/Time"><input className={inputClassName} disabled={busy} onChange={(event) => setDueAt(event.target.value)} type="datetime-local" value={dueAt} /></FormField></div>{canAssign ? <FormField label="Assignee"><select className={inputClassName} disabled={busy} onChange={(event) => setAssignedToId(event.target.value)} value={assignedToId}><option value="">Unassigned</option>{availableAssignees.map((user) => <option key={user.id} value={user.id}>{user.name} — {user.email}</option>)}</select></FormField> : null}<FormField label="Description"><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20000} onChange={(event) => setDescription(event.target.value)} value={description} /></FormField><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save Task" : "Create Task"}</button></div></form>;
}

function CompleteTaskForm({ busy, error, onCancel, onComplete }: { busy: boolean; error: unknown; onCancel: () => void; onComplete: (note: string | null) => Promise<void> }) { const [note, setNote] = useState(""); const [localError, setLocalError] = useState<string | null>(null); async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(null); try { await onComplete(blankToNull(note)); } catch (submitError) { setLocalError(getErrorMessage(submitError, "Unable to complete Task.")); } } return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to complete Task.")} /> : null}<FormField label="Completion Note (optional)"><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20000} onChange={(event) => setNote(event.target.value)} value={note} /></FormField><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Completing…" : "Complete Task"}</button></div></form>; }
function TaskStatus({ status }: { status: DiscoveryTaskRecord["status"] }) { const className = status === "COMPLETED" ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300" : status === "CANCELLED" ? "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300" : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"; return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>{status.charAt(0) + status.slice(1).toLocaleLowerCase()}</span>; }
function FormField({ children, label }: { children: React.ReactNode; label: string }) { return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>; }
function blankToNull(value: string): string | null { return value.trim() || null; }
function formatDateTime(value: string): string { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
function toDateTimeLocal(value: string): string { const date = new Date(value); if (Number.isNaN(date.getTime())) return ""; const offset = date.getTimezoneOffset() * 60_000; return new Date(date.getTime() - offset).toISOString().slice(0, 16); }
