"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import {
  type DiscoveryClaimRecord,
  type DiscoveryStatusValue,
} from "./discovery-record";
import {
  dangerButtonClassName,
  getErrorMessage,
  InlineError,
  inputClassName,
  ManagementDialog,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
} from "./management-shared";

type DiscoveryClaimsProps = {
  discoveryId: string;
  canView: boolean;
  canCreate: boolean;
  canApprove: boolean;
  canReject: boolean;
  onApproved: (
    owner: { ownerName: string | null; ownerPhone: string | null },
    status?: DiscoveryStatusValue,
  ) => void;
};

type ClaimPayload = {
  requestedOwnerName: string;
  requestedOwnerPhone: string | null;
  requestedOwnerEmail: string | null;
  requestedOwnerRole: string | null;
  requestNotes: string | null;
};

type DialogState =
  | { kind: "create" }
  | { kind: "approve" | "reject"; claim: DiscoveryClaimRecord }
  | null;

export function DiscoveryClaims({
  discoveryId,
  canView,
  canCreate,
  canApprove,
  canReject,
  onApproved,
}: DiscoveryClaimsProps) {
  const [claims, setClaims] = useState<DiscoveryClaimRecord[]>([]);
  const [isLoading, setIsLoading] = useState(canView);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);

  const loadClaims = useCallback(async (signal?: AbortSignal) => {
    const body = await requestJson<{ claims: DiscoveryClaimRecord[] }>(
      `/api/discoveries/${encodeURIComponent(discoveryId)}/claims`,
      { cache: "no-store", signal },
    );
    setClaims(body.claims);
  }, [discoveryId]);

  useEffect(() => {
    if (!canView) return;
    const controller = new AbortController();
    async function load() {
      try {
        await loadClaims(controller.signal);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Ownership Claims."));
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [canView, loadClaims]);

  if (!canView) return null;

  async function createClaim(payload: ClaimPayload) {
    setIsMutating(true); setMutationError(null);
    try {
      await requestJson(`/api/discoveries/${encodeURIComponent(discoveryId)}/claims`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      await loadClaims(); setDialog(null);
    } catch (saveError) { setMutationError(saveError); throw saveError; }
    finally { setIsMutating(false); }
  }

  async function approveClaim(reviewNotes: string | null, transitionToOwnershipTaken: boolean) {
    if (dialog?.kind !== "approve") return;
    setIsMutating(true); setMutationError(null);
    try {
      const result = await requestJson<{
        claim: DiscoveryClaimRecord;
        owner: { ownerName: string | null; ownerPhone: string | null };
        statusTransition: { status: DiscoveryStatusValue; changed: boolean } | null;
      }>(`/api/discoveries/${encodeURIComponent(discoveryId)}/claims/${encodeURIComponent(dialog.claim.id)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewNotes, transitionToOwnershipTaken }),
      });
      onApproved(result.owner, result.statusTransition?.changed ? result.statusTransition.status : undefined);
      await loadClaims(); setDialog(null);
    } catch (approveError) { setMutationError(approveError); throw approveError; }
    finally { setIsMutating(false); }
  }

  async function rejectClaim(rejectionReason: string, reviewNotes: string | null) {
    if (dialog?.kind !== "reject") return;
    setIsMutating(true); setMutationError(null);
    try {
      await requestJson(`/api/discoveries/${encodeURIComponent(discoveryId)}/claims/${encodeURIComponent(dialog.claim.id)}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rejectionReason, reviewNotes }),
      });
      await loadClaims(); setDialog(null);
    } catch (rejectError) { setMutationError(rejectError); throw rejectError; }
    finally { setIsMutating(false); }
  }

  function openReview(kind: "approve" | "reject", claim: DiscoveryClaimRecord) {
    setMutationError(null); setDialog({ kind, claim });
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Ownership Claims</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Internal manual ownership claims. Approval updates the read-only owner fields.</p></div>
        {canCreate ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setDialog({ kind: "create" }); }} type="button">Create Claim</button> : null}
      </div>
      {error ? <div className="mt-4"><InlineError message={error} /></div> : null}
      {isLoading ? <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-400">Loading Ownership Claims…</p> : claims.length === 0 ? <p className="mt-5 rounded-xl bg-slate-50 dark:bg-slate-950 px-4 py-6 text-center text-sm text-slate-600 dark:text-slate-400">No Ownership Claims recorded.</p> : (
        <div className="mt-5 space-y-4">
          {claims.map((claim) => <article className="rounded-xl border border-slate-200 dark:border-slate-800 p-4" key={claim.id}>
            <div className="flex flex-wrap items-start justify-between gap-4"><div><h3 className="font-semibold text-slate-950 dark:text-slate-100">{claim.requestedOwnerName}</h3><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Requested {formatDateTime(claim.requestedAt)} by {claim.createdBy?.name ?? "Former or unavailable user"}</p></div><ClaimBadge status={claim.claimStatus} /></div>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><ClaimValue label="Phone" value={claim.requestedOwnerPhone} /><ClaimValue label="Email" value={claim.requestedOwnerEmail} /><ClaimValue label="Owner Role" value={claim.requestedOwnerRole} /></dl>
            {claim.requestNotes ? <Note label="Request Notes" value={claim.requestNotes} /> : null}
            {claim.reviewedAt ? <div className="mt-4 rounded-lg bg-slate-50 dark:bg-slate-950 px-3 py-3 text-sm text-slate-700 dark:text-slate-300"><p><span className="font-semibold">Reviewed:</span> {formatDateTime(claim.reviewedAt)} by {claim.reviewedBy?.name ?? "Former or unavailable user"}</p>{claim.rejectionReason ? <p className="mt-2"><span className="font-semibold">Rejection Reason:</span> {claim.rejectionReason}</p> : null}{claim.reviewNotes ? <p className="mt-2 whitespace-pre-wrap"><span className="font-semibold">Review Notes:</span> {claim.reviewNotes}</p> : null}</div> : null}
            {claim.claimStatus === "PENDING" && (canApprove || canReject) ? <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">{canApprove ? <button className={primaryButtonClassName} onClick={() => openReview("approve", claim)} type="button">Approve</button> : null}{canReject ? <button className={dangerButtonClassName} onClick={() => openReview("reject", claim)} type="button">Reject</button> : null}</div> : null}
          </article>)}
        </div>
      )}
      {dialog?.kind === "create" ? <ManagementDialog busy={isMutating} description="This creates an internal manual ownership claim. It does not create an account or change the current owner until approval." onClose={() => { if (!isMutating) setDialog(null); }} title="Create Ownership Claim"><CreateClaimForm busy={isMutating} error={mutationError} onCancel={() => setDialog(null)} onCreate={createClaim} /></ManagementDialog> : null}
      {dialog?.kind === "approve" ? <ManagementDialog busy={isMutating} description="Approval updates the current owner. The optional status transition is validated by the server and the entire approval rolls back if it is not allowed." onClose={() => { if (!isMutating) setDialog(null); }} title="Approve Ownership Claim"><ApproveClaimForm busy={isMutating} error={mutationError} onApprove={approveClaim} onCancel={() => setDialog(null)} /></ManagementDialog> : null}
      {dialog?.kind === "reject" ? <ManagementDialog busy={isMutating} description="Rejection preserves the current owner fields and Discovery status." onClose={() => { if (!isMutating) setDialog(null); }} title="Reject Ownership Claim"><RejectClaimForm busy={isMutating} error={mutationError} onCancel={() => setDialog(null)} onReject={rejectClaim} /></ManagementDialog> : null}
    </section>
  );
}

function CreateClaimForm({ busy, error, onCancel, onCreate }: { busy: boolean; error: unknown; onCancel: () => void; onCreate: (payload: ClaimPayload) => Promise<void> }) {
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [email, setEmail] = useState(""); const [role, setRole] = useState(""); const [notes, setNotes] = useState(""); const [localError, setLocalError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(null); try { if (!name.trim()) throw new Error("Owner Name is required."); await onCreate({ requestedOwnerName: name.trim(), requestedOwnerPhone: blankToNull(phone), requestedOwnerEmail: blankToNull(email), requestedOwnerRole: blankToNull(role), requestNotes: blankToNull(notes) }); } catch (submitError) { setLocalError(getErrorMessage(submitError, "Enter valid Ownership Claim details.")); } }
  return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to create Ownership Claim.")} /> : null}<FormField label="Owner Name"><input className={inputClassName} disabled={busy} maxLength={500} onChange={(event) => setName(event.target.value)} required value={name} /></FormField><div className="grid gap-4 sm:grid-cols-2"><FormField label="Phone"><input className={inputClassName} disabled={busy} maxLength={100} onChange={(event) => setPhone(event.target.value)} value={phone} /></FormField><FormField label="Email"><input className={inputClassName} disabled={busy} maxLength={320} onChange={(event) => setEmail(event.target.value)} type="email" value={email} /></FormField></div><FormField label="Owner Role"><input className={inputClassName} disabled={busy} maxLength={500} onChange={(event) => setRole(event.target.value)} value={role} /></FormField><FormField label="Request Notes"><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20_000} onChange={(event) => setNotes(event.target.value)} value={notes} /></FormField><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Creating…" : "Create Claim"}</button></div></form>;
}

function ApproveClaimForm({ busy, error, onApprove, onCancel }: { busy: boolean; error: unknown; onApprove: (notes: string | null, transition: boolean) => Promise<void>; onCancel: () => void }) {
  const [notes, setNotes] = useState(""); const [transition, setTransition] = useState(false); const [localError, setLocalError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(null); try { await onApprove(blankToNull(notes), transition); } catch (submitError) { setLocalError(getErrorMessage(submitError, "Unable to approve Ownership Claim.")); } }
  return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to approve Ownership Claim.")} /> : null}<FormField label="Review Notes"><textarea className={`${inputClassName} min-h-28`} disabled={busy} maxLength={20_000} onChange={(event) => setNotes(event.target.value)} value={notes} /></FormField><label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-sm text-slate-800 dark:text-slate-200"><input checked={transition} className="mt-1" disabled={busy} onChange={(event) => setTransition(event.target.checked)} type="checkbox" /><span><span className="block font-semibold">Move Discovery to Ownership Claim</span><span className="mt-1 block text-slate-600 dark:text-slate-400">The server will confirm this transition is currently allowed before approving anything.</span></span></label><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Approving…" : "Approve Claim"}</button></div></form>;
}

function RejectClaimForm({ busy, error, onCancel, onReject }: { busy: boolean; error: unknown; onCancel: () => void; onReject: (reason: string, notes: string | null) => Promise<void> }) {
  const [reason, setReason] = useState(""); const [notes, setNotes] = useState(""); const [localError, setLocalError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); setLocalError(null); try { if (!reason.trim()) throw new Error("Rejection Reason is required."); await onReject(reason.trim(), blankToNull(notes)); } catch (submitError) { setLocalError(getErrorMessage(submitError, "Unable to reject Ownership Claim.")); } }
  return <form className="mt-5 space-y-4" onSubmit={submit}>{localError || error ? <InlineError message={localError ?? getErrorMessage(error, "Unable to reject Ownership Claim.")} /> : null}<FormField label="Rejection Reason"><textarea className={`${inputClassName} min-h-24`} disabled={busy} maxLength={10_000} onChange={(event) => setReason(event.target.value)} required value={reason} /></FormField><FormField label="Review Notes"><textarea className={`${inputClassName} min-h-24`} disabled={busy} maxLength={20_000} onChange={(event) => setNotes(event.target.value)} value={notes} /></FormField><p className="text-sm text-slate-600 dark:text-slate-400">Rejecting this Claim will not change the current owner fields or Discovery status.</p><div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button><button className={dangerButtonClassName} disabled={busy} type="submit">{busy ? "Rejecting…" : "Reject Claim"}</button></div></form>;
}

function ClaimBadge({ status }: { status: DiscoveryClaimRecord["claimStatus"] }) { const className = status === "APPROVED" ? "bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300" : status === "REJECTED" ? "bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300" : status === "CANCELLED" ? "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300" : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"; return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>{formatEnum(status)}</span>; }
function ClaimValue({ label, value }: { label: string; value: string | null }) { return <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt><dd className="mt-1 text-slate-800 dark:text-slate-200">{value || "—"}</dd></div>; }
function Note({ label, value }: { label: string; value: string }) { return <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-3"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-slate-300">{value}</p></div>; }
function FormField({ children, label }: { children: React.ReactNode; label: string }) { return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>; }
function formatEnum(value: string) { return value.toLocaleLowerCase("en-US").split("_").map((part) => part.charAt(0).toLocaleUpperCase("en-US") + part.slice(1)).join(" "); }
function blankToNull(value: string) { return value.trim() || null; }
function formatDateTime(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "Unknown" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date); }
