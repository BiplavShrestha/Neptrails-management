"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CURRENT_GUIDE_STAGES, isCurrentGuideStage, MAX_QUESTION_LENGTH, MAX_STAGE_QUESTIONS, type CurrentGuideStage, type GuideQuestion, type GuideStage, type StageGuideCommand, type StageGuideResponse } from "@/lib/discovery-stage-guide";
import { formatDiscoveryStatus } from "./discovery-record";
import { ApiRequestError, getErrorMessage, InlineError, inputClassName, ManagementDialog, primaryButtonClassName, requestJson, secondaryButtonClassName } from "./management-shared";

type Editor = { action: "add" | "edit" | "delete"; question?: GuideQuestion; version: number };

export function DiscoveryStageQuestions({ stage }: { stage: GuideStage }) {
  const hasActiveGuide = isCurrentGuideStage(stage);
  const [guide, setGuide] = useState<StageGuideResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<{ id: string; until: string } | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const closeBrowser = useCallback(() => setBrowsing(false), []);
  const url = `/api/discovery-stage-guides/${encodeURIComponent(stage)}`;

  const reload = useCallback(async (signal?: AbortSignal) => {
    const result = await requestJson<StageGuideResponse>(url, { cache: "no-store", signal });
    if (!signal?.aborted) { setGuide(result); setError(null); }
    return result;
  }, [url]);

  useEffect(() => {
    if (editor || busy || browsing) return;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState === "hidden") return;
      void reload(controller.signal).catch((cause) => {
        if (!controller.signal.aborted) setError(getErrorMessage(cause, "Unable to load shared questions."));
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(refresh, 30_000);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); window.clearInterval(interval); };
  }, [reload, editor, busy, browsing]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), Math.max(0, Date.parse(undo.until) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [undo]);

  function openEditor(action: Editor["action"], question?: GuideQuestion) {
    if (!guide) return;
    setMutationError(null); setConflict(false); setNotice("");
    setEditor({ action, question, version: guide.version });
  }

  async function mutate(command: StageGuideCommand) {
    setBusy(true); setMutationError(null); setConflict(false); setError(null);
    try {
      const result = await requestJson<StageGuideResponse>(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
      });
      setGuide(result); setEditor(null);
      setNotice(`Questions updated for all hotels in ${formatDiscoveryStatus(stage)}.`);
      if (command.action === "delete") {
        const removed = result.deletedQuestions.find((q) => q.id === command.id);
        if (removed) setUndo({ id: removed.id, until: removed.undoUntil });
      } else { setUndo(null); }
    } catch (cause) {
      setMutationError(getErrorMessage(cause, "Unable to save shared questions."));
      setConflict(cause instanceof ApiRequestError && cause.code === "STAGE_GUIDE_CHANGED");
    } finally { setBusy(false); }
  }

  async function reloadAfterConflict() {
    setBusy(true);
    try {
      const latest = await reload();
      setEditor((current) => current ? { ...current, version: latest.version } : null);
      setConflict(false); setMutationError(null);
      setNotice("Latest questions loaded. Review the list before saving your draft.");
    } catch (cause) { setMutationError(getErrorMessage(cause, "Unable to reload questions.")); }
    finally { setBusy(false); }
  }

  return <div className="mt-6 border-t border-slate-200 dark:border-slate-800 pt-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-base font-semibold text-slate-950 dark:text-slate-100">{hasActiveGuide ? "Questions to ask" : "Historical question guide"} · {formatDiscoveryStatus(stage)}</h3>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{hasActiveGuide ? "A shared call guide for every hotel in this stage." : "This is a legacy status. Existing records remain readable, but this stage is no longer used for active work."}</p></div>
      <div className="flex flex-wrap gap-2">
        <button className={secondaryButtonClassName} disabled={busy} onClick={() => setBrowsing(true)} type="button">View other stages</button>
        {hasActiveGuide && guide?.canEdit ? <button className={primaryButtonClassName} disabled={busy || guide.questions.length >= MAX_STAGE_QUESTIONS} onClick={() => openEditor("add")} type="button">Add question</button> : null}
      </div>
    </div>
    {error ? <div className="mt-4"><InlineError message={error} /><button className={`${secondaryButtonClassName} mt-2`} onClick={() => { void reload().catch((cause) => setError(getErrorMessage(cause, "Unable to load questions."))); }} type="button">Retry</button></div> : null}
    {!guide && !error ? <p role="status" className="mt-4 text-sm text-slate-500 dark:text-slate-400">Loading questions…</p> : null}
    {guide ? <StageQuestionList questions={guide.questions} onEdit={guide.canEdit ? (q) => openEditor("edit", q) : undefined} onDelete={guide.canEdit ? (q) => openEditor("delete", q) : undefined} busy={busy} /> : null}
    {guide && !hasActiveGuide ? <p className="mt-4 rounded-xl bg-amber-50 dark:bg-amber-950 p-5 text-sm text-amber-900 dark:text-amber-200" role="status">An administrator must review or explicitly restore this record through Migration Review before it can enter the current workflow.</p> : null}
    {notice ? <p className="mt-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">{notice}</p> : null}
    {undo && guide ? <div className="mt-3 flex items-center gap-3 text-sm"><span>Question deleted from this stage.</span><button className={secondaryButtonClassName} disabled={busy} onClick={() => void mutate({ action: "restore", id: undo.id, expectedVersion: guide.version })} type="button">Undo</button></div> : null}
    {!editor && mutationError ? <div className="mt-3"><InlineError message={mutationError} />{conflict ? <button className={`${secondaryButtonClassName} mt-2`} disabled={busy} onClick={() => void reloadAfterConflict()} type="button">Reload questions</button> : null}</div> : null}
    {guide && guide.deletedQuestions.length > 0 ? <details className="mt-4 rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
      <summary className="cursor-pointer text-sm font-medium text-slate-700 dark:text-slate-300">Deleted questions ({guide.deletedQuestions.length})</summary>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Undo is available for 10 seconds. Users with recovery permission can restore questions for 30 days.</p>
      <ul className="mt-3 space-y-3">{guide.deletedQuestions.map((q) => <li className="flex items-start justify-between gap-4 text-sm" key={q.id}><div><p className="whitespace-pre-wrap break-words text-slate-600 dark:text-slate-400">{q.text}</p><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Recover before {new Date(q.recoverUntil).toLocaleDateString()}</p></div>{q.canRestore ? <button className={secondaryButtonClassName} disabled={busy} onClick={() => void mutate({ action: "restore", id: q.id, expectedVersion: guide.version })} type="button">Restore</button> : null}</li>)}</ul>
    </details> : null}
    {editor ? <ManagementDialog busy={busy} title={editor.action === "add" ? "Add shared question" : editor.action === "edit" ? "Edit shared question" : "Delete shared question"} description={`This change applies to every hotel in ${formatDiscoveryStatus(stage)}.`} onClose={() => { if (!busy) setEditor(null); }}>
      <QuestionEditor editor={editor} busy={busy} error={mutationError} conflict={conflict} onCancel={() => setEditor(null)} onReload={() => void reloadAfterConflict()} onSave={mutate} />
    </ManagementDialog> : null}
    {browsing ? <StageQuestionsBrowser currentStage={stage} onClose={closeBrowser} /> : null}
  </div>;
}

function StageQuestionsBrowser({ currentStage, onClose }: { currentStage: GuideStage; onClose: () => void }) {
  const [stage, setStage] = useState<CurrentGuideStage>(() => CURRENT_GUIDE_STAGES.find((option) => option !== currentStage)!);
  return <ManagementDialog title="Questions for other stages" description="Browse questions for any active stage, including stages this hotel has not reached. Viewing questions keeps the hotel’s status unchanged." onClose={onClose}>
    <p className="mt-4 text-sm text-slate-600 dark:text-slate-400">Hotel’s current status: <span className="font-semibold">{formatDiscoveryStatus(currentStage)}</span></p>
    <label className="mt-4 block text-sm font-medium text-slate-800 dark:text-slate-200">Stage to view
      <select className={inputClassName} value={stage} onChange={(event) => setStage(event.target.value as CurrentGuideStage)}>
        {CURRENT_GUIDE_STAGES.map((option) => <option value={option} key={option}>{formatDiscoveryStatus(option)}{option === currentStage ? " (current status)" : ""}</option>)}
      </select>
    </label>
    <StageQuestionsPreview key={stage} stage={stage} />
  </ManagementDialog>;
}

function StageQuestionsPreview({ stage }: { stage: CurrentGuideStage }) {
  const [guide, setGuide] = useState<StageGuideResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void requestJson<StageGuideResponse>(`/api/discovery-stage-guides/${encodeURIComponent(stage)}`, { cache: "no-store", signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setGuide(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(getErrorMessage(cause, "Unable to load questions.")); });
    return () => controller.abort();
  }, [stage, attempt]);
  return <div className="mt-5" aria-live="polite">
    <h3 className="text-base font-semibold text-slate-950 dark:text-slate-100">Questions to ask · {formatDiscoveryStatus(stage)}</h3>
    {error ? <div className="mt-3"><InlineError message={error} /><button className={`${secondaryButtonClassName} mt-2`} onClick={() => { setError(null); setAttempt((value) => value + 1); }} type="button">Retry</button></div> : null}
    {!guide && !error ? <p role="status" className="mt-4 text-sm text-slate-500 dark:text-slate-400">Loading questions…</p> : null}
    {guide ? <StageQuestionList questions={guide.questions} /> : null}
  </div>;
}

export function StageQuestionList({ questions, onEdit, onDelete, busy = false }: { questions: GuideQuestion[]; onEdit?: (question: GuideQuestion) => void; onDelete?: (question: GuideQuestion) => void; busy?: boolean }) {
  if (!questions.length) return <p className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-950 p-5 text-sm text-slate-600 dark:text-slate-400">No questions for this stage yet.</p>;
  return <ol className="mt-4 space-y-3">{questions.map((question, index) => <li className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3" key={question.id}>
    <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800 dark:text-slate-200"><span className="mr-2 font-semibold text-emerald-800 dark:text-emerald-300">{index + 1}.</span>{question.text}</p>
    {onEdit || onDelete ? <div className="flex gap-2">{onEdit ? <button aria-label={`Edit question ${index + 1}`} className={secondaryButtonClassName} disabled={busy} onClick={() => onEdit(question)} type="button">Edit</button> : null}{onDelete ? <button aria-label={`Delete question ${index + 1}`} className={`${secondaryButtonClassName} text-red-700 dark:text-red-300`} disabled={busy} onClick={() => onDelete(question)} type="button">Delete</button> : null}</div> : null}
  </li>)}</ol>;
}

function QuestionEditor({ editor, busy, error, conflict, onCancel, onReload, onSave }: { editor: Editor; busy: boolean; error: string | null; conflict: boolean; onCancel: () => void; onReload: () => void; onSave: (command: StageGuideCommand) => Promise<void> }) {
  const [text, setText] = useState(editor.question?.text ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    const expectedVersion = editor.version;
    void onSave(editor.action === "add" ? { action: "add", text: text.trim(), expectedVersion }
      : editor.action === "edit" ? { action: "edit", id: editor.question!.id, text: text.trim(), expectedVersion }
      : { action: "delete", id: editor.question!.id, expectedVersion });
  }
  return <form className="mt-4 space-y-4" onSubmit={submit}>
    {error ? <InlineError message={error} /> : null}
    {conflict ? <button className={secondaryButtonClassName} disabled={busy} onClick={onReload} type="button">Reload questions and keep draft</button> : null}
    {editor.action === "delete" ? <><p className="whitespace-pre-wrap break-words rounded-lg bg-slate-50 dark:bg-slate-950 p-4 text-sm">{editor.question!.text}</p><p className="text-sm text-slate-600 dark:text-slate-400">This removes the question from every hotel in this stage. You can Undo for 10 seconds; recovery remains available for 30 days.</p></>
      : <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">Question<textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={MAX_QUESTION_LENGTH} onChange={(event) => setText(event.target.value)} required value={text} /><span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">{text.length}/{MAX_QUESTION_LENGTH} characters</span></label>}
    <div className="flex justify-end gap-3"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy || conflict || (editor.action !== "delete" && !text.trim())} type="submit">{busy ? "Saving…" : editor.action === "delete" ? "Delete for this stage" : "Save for this stage"}</button></div>
  </form>;
}
