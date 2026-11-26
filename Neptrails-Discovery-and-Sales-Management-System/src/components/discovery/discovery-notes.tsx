"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  announceDeletionUndo,
  type DeletionApiResponse,
} from "@/components/deletion/deletion-undo";

import type { DiscoveryNoteRecord } from "./discovery-record";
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

type DiscoveryNotesProps = {
  discoveryId: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
};

type NotePayload = {
  noteType: string | null;
  content: string;
};

export function DiscoveryNotes({
  discoveryId,
  canView,
  canCreate,
  canEdit,
  canDelete,
}: DiscoveryNotesProps) {
  const [notes, setNotes] = useState<DiscoveryNoteRecord[]>([]);
  const [isLoading, setIsLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit" | "delete"; note: DiscoveryNoteRecord } | null
  >(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadNotes = useCallback(async (signal?: AbortSignal) => {
    const body = await requestJson<{ notes: DiscoveryNoteRecord[] }>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/notes`,
      { cache: "no-store", signal },
    );
    setNotes(body.notes);
  }, [discoveryId]);

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    async function load() {
      try {
        await loadNotes(controller.signal);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Internal Notes."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [canView, loadNotes]);

  if (!canView) return null;

  async function save(payload: NotePayload) {
    setIsMutating(true);
    setMutationError(null);
    try {
      const editing = dialog?.kind === "edit" ? dialog.note : null;
      const url = editing
        ? `/api/discoveries/${encodeURIComponent(discoveryId)}/notes/${encodeURIComponent(editing.id)}`
        : `/api/discoveries/${encodeURIComponent(discoveryId)}/notes`;
      await requestJson(url, {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await loadNotes();
      setDialog(null);
    } catch (saveError) {
      setMutationError(saveError);
      throw saveError;
    } finally {
      setIsMutating(false);
    }
  }

  async function deleteNote() {
    if (dialog?.kind !== "delete") return;
    setIsMutating(true);
    setMutationError(null);
    try {
      const body = await requestJson<DeletionApiResponse>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}/notes/${encodeURIComponent(dialog.note.id)}/delete`,
        { method: "POST" },
      );
      announceDeletionUndo({ deletionRecordId: body.deletion.deletionRecordId, label: body.deletion.displayName, undoUntil: body.deletion.undoUntil });
      await loadNotes();
      setDialog(null);
    } catch (deleteError) {
      setMutationError(deleteError);
    } finally {
      setIsMutating(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50/30 dark:bg-amber-950/30 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Internal Notes</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Visible to authorized internal staff only.</p>
        </div>
        {canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "create" }); }} type="button">Add Note</button> : null}
      </div>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-400">Loading Internal Notes…</p> : notes.length === 0 ? <p className="mt-5 rounded-xl bg-white dark:bg-slate-900 px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-400">No Internal Notes recorded.</p> : (
        <div className="mt-5 space-y-4">
          {notes.map((note) => (
            <article className="rounded-xl border border-amber-100 dark:border-amber-900 bg-white dark:bg-slate-900 p-4" key={note.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div><h3 className="font-semibold text-slate-950 dark:text-slate-100">{note.noteType || "Internal Note"}</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Created {formatDateTime(note.createdAt)} by {note.createdBy?.name ?? "Former or unavailable user"}{note.updatedAt !== note.createdAt ? ` · Updated ${formatDateTime(note.updatedAt)} by ${note.updatedBy?.name ?? "Former or unavailable user"}` : ""}</p></div>
                <div className="flex gap-2">{canEdit ? <button className={secondaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "edit", note }); }} type="button">Edit</button> : null}{canDelete ? <button className={dangerButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "delete", note }); }} type="button">Delete</button> : null}</div>
              </div>
              <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{note.content}</p>
            </article>
          ))}
        </div>
      )}
      {dialog?.kind === "create" || dialog?.kind === "edit" ? <ManagementDialog busy={isMutating} description="This content is restricted to staff with Internal Note permission." onClose={() => { if (!isMutating) setDialog(null); }} title={dialog.kind === "edit" ? "Edit Internal Note" : "Add Internal Note"}><NoteForm busy={isMutating} error={mutationError} initial={dialog.kind === "edit" ? dialog.note : undefined} onCancel={() => setDialog(null)} onSave={save} /></ManagementDialog> : null}
      {dialog?.kind === "delete" ? <ManagementDialog busy={isMutating} description="This immediately moves the Internal Note to Deleted Items. Its content remains recoverable for 30 days." onClose={() => { if (!isMutating) setDialog(null); }} title="Move Internal Note to Deleted Items?"><div className="mt-5"><p className="text-sm text-slate-700 dark:text-slate-300">Delete <strong>{dialog.note.noteType || "Internal Note"}</strong>?</p>{mutationError ? <div className="mt-4"><InlineError message={getErrorMessage(mutationError, "Unable to delete Internal Note.")} /></div> : null}<div className="mt-6 flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={isMutating} onClick={() => setDialog(null)} type="button">Cancel</button><button className={dangerButtonClassName} disabled={isMutating} onClick={() => void deleteNote()} type="button">{isMutating ? "Deleting…" : "Move to Deleted Items"}</button></div></div></ManagementDialog> : null}
    </section>
  );
}

function NoteForm({ busy, error, initial, onCancel, onSave }: { busy: boolean; error: unknown; initial?: DiscoveryNoteRecord; onCancel: () => void; onSave: (payload: NotePayload) => Promise<void> }) {
  const [noteType, setNoteType] = useState(initial?.noteType ?? "");
  const [content, setContent] = useState(initial?.content ?? "");
  const [localError, setLocalError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(null); try { if (!content.trim()) throw new Error("Content is required."); await onSave({ noteType: noteType.trim() || null, content: content.trim() }); } catch (submitError) { setLocalError(getErrorMessage(submitError, "Enter valid Internal Note details.")); } }
  return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to save Internal Note.")} /> : null}<label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Note Type (optional)</span><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setNoteType(event.target.value)} value={noteType} /></label><label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">Content</span><textarea className={`${inputClassName} min-h-40`} disabled={busy} maxLength={50_000} onChange={(event) => setContent(event.target.value)} required value={content} /></label><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save Note" : "Add Note"}</button></div></form>;
}

function formatDateTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
