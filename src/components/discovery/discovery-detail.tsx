"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { DISCOVERY_FIELD_LABELS, onboardingLabel } from "@/lib/discovery-fields";
import { discoveryPageHref } from "@/lib/discovery-list-state";
import { DiscoveryImageGallery } from "./discovery-images";
import {
  announceDeletionUndo,
  type DeletionApiResponse,
} from "@/components/deletion/deletion-undo";

import { DiscoveryForm } from "./discovery-form";
import { DiscoveryAreaAssignment } from "./discovery-area-assignment";
import { DiscoveryNotes } from "./discovery-notes";
import { DiscoverySources } from "./discovery-sources";
import {
  formatDiscoveryStatus,
  getDiscoveryWorkflowCapabilities,
  type DiscoveryDetailRecord,
  type DiscoveryMutationPayload,
  type DiscoveryOptions,
} from "./discovery-record";
import {
  formatDate,
  getErrorMessage,
  InlineError,
  dangerButtonClassName,
  ManagementDialog,
  primaryButtonClassName,
  requestJson,
  secondaryButtonClassName,
} from "./management-shared";

type DiscoveryDetailProps = {
  discoveryId: string;
  listHref: string;
  permissions: readonly string[];
  startEditing?: boolean;
};

export function DiscoveryDetail({
  discoveryId,
  listHref,
  permissions,
  startEditing = false,
}: DiscoveryDetailProps) {
  const router = useRouter();
  const canEdit = useMemo(
    () => permissions.includes("DISCOVERY_EDIT"),
    [permissions],
  );
  const workflowCapabilities = useMemo(
    () => getDiscoveryWorkflowCapabilities(permissions),
    [permissions],
  );
  const canDelete = useMemo(
    () => permissions.includes("DISCOVERY_DELETE"),
    [permissions],
  );
  const [discovery, setDiscovery] = useState<DiscoveryDetailRecord | null>(null);
  const [options, setOptions] = useState<DiscoveryOptions>({ types: [], areas: [] });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(startEditing && canEdit);
  const [mutationError, setMutationError] = useState<unknown>(null);
  const [isMutating, setIsMutating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      requestJson<{ discovery: DiscoveryDetailRecord }>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}`,
        { cache: "no-store", signal: controller.signal },
      ),
      requestJson<DiscoveryOptions>("/api/discoveries/options", {
        cache: "no-store",
        signal: controller.signal,
      }),
    ])
      .then(([detailBody, optionBody]) => {
        setDiscovery(detailBody.discovery);
        setOptions(optionBody);
      })
      .catch((loadError) => {
        if (!controller.signal.aborted) {
          setError(getErrorMessage(loadError, "Unable to load Discovery."));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [discoveryId]);

  async function update(payload: DiscoveryMutationPayload) {
    setIsMutating(true);
    setMutationError(null);
    setNotice(null);
    try {
      const body = await requestJson<{ discovery: DiscoveryDetailRecord }>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      setDiscovery(body.discovery);
      setEditing(false);
      setNotice("Discovery details updated.");
    } catch (saveError) {
      setMutationError(saveError);
      throw saveError;
    } finally {
      setIsMutating(false);
    }
  }

  async function deleteDiscovery() {
    setIsMutating(true);
    setMutationError(null);
    try {
      const body = await requestJson<DeletionApiResponse>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}/delete`,
        { method: "POST" },
      );
      announceDeletionUndo({
        deletionRecordId: body.deletion.deletionRecordId,
        label: body.deletion.displayName,
        undoUntil: body.deletion.undoUntil,
      });
      setConfirmingDelete(false);
      router.push(listHref);
    } catch (deleteError) {
      setMutationError(deleteError);
    } finally {
      setIsMutating(false);
    }
  }

  async function refreshDiscovery() {
    try {
      const body = await requestJson<{ discovery: DiscoveryDetailRecord }>(
        `/api/discoveries/${encodeURIComponent(discoveryId)}`,
        { cache: "no-store" },
      );
      setDiscovery(body.discovery);
    } catch {
      // The Area panel retains its current state if this secondary refresh fails.
    }
  }

  if (isLoading) {
    return <PageContainer><p className="py-16 text-center text-sm text-slate-600 dark:text-slate-400">Loading Discovery…</p></PageContainer>;
  }
  if (error || !discovery) {
    return <PageContainer><InlineError message={error ?? "Discovery was not found."} /><Link className={`${secondaryButtonClassName} mt-5 inline-flex`} href={listHref}>Back to Discoveries</Link></PageContainer>;
  }

  const title = discovery.propertyName ?? discovery.name ?? discovery.finalpointFid ?? "Discovery";

  return (
    <PageContainer>
      <PageHeader
        actions={<><Link className={secondaryButtonClassName} href={listHref}>Back to list</Link><Link className={secondaryButtonClassName} href={discoveryPageHref(`/app/discoveries/${discovery.id}/call-info`, listHref)}>Call info</Link>{canEdit ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setEditing(true); }} type="button">Edit Discovery</button> : null}{canDelete ? <button className={dangerButtonClassName} onClick={() => { setMutationError(null); setConfirmingDelete(true); }} type="button">Delete Discovery</button> : null}</>}
        description="Core Discovery record, Sources and Internal Notes. Current Status, Contact Logs and Follow-Up Tasks are on Call info."
        eyebrow="Discovery detail"
        title={title}
      />
      {notice ? <p aria-live="polite" className="mt-6 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300" role="status">{notice}</p> : null}
      <section className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm lg:col-span-2">
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Property information</h2>
          <dl className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <Value label={DISCOVERY_FIELD_LABELS.propertyName} value={discovery.propertyName} />
            <Value label={DISCOVERY_FIELD_LABELS.name} value={discovery.name} />
            <Value label={DISCOVERY_FIELD_LABELS.ownerContactName} value={discovery.ownerContactName ?? null} />
            <Value label="FID" value={String(discovery.fid)} />
            <DiscoveryIdValue value={discovery.sourceDiscoveryId} />
            <Value label="Source FID" value={discovery.finalpointFid} />
            <Value label="Onboarding likelihood" value={onboardingLabel(discovery.onboardingLikelihood)} />
            <Value label="Source phone" value={discovery.phone} />
            <Value label="Type" value={relationLabel(discovery.type)} />
            <Value label="Area" value={relationLabel(discovery.area)} />
            <Value label="Trail Route" value={discovery.trailRoutes?.length ? discovery.trailRoutes.join("\n") : "Not assigned"} preserveLines />
            <Value label={DISCOVERY_FIELD_LABELS.address} value={discovery.address} wide />
            <Value label={DISCOVERY_FIELD_LABELS.details} value={discovery.details} wide preserveLines />
            <Value label="Location" value={discovery.location ? `${discovery.location.latitude}, ${discovery.location.longitude}` : null} wide />
          </dl>
          <p className="mt-5 text-xs text-slate-500 dark:text-slate-400">{DISCOVERY_FIELD_LABELS.ownerContactName} is contact identity only, not approved ownership.</p>
        </div>
        <aside className="space-y-6">
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Workflow values</h2>
            <dl className="mt-5 space-y-4"><Value label="Current Status" value={formatDiscoveryStatus(discovery.status)} />{discovery.status === "REJECTED" ? <Value label="Rejected after" value={discovery.rejectedFromStatus ? formatDiscoveryStatus(discovery.rejectedFromStatus) : "Previous phase unavailable"} /> : null}<Value label="Approved Owner Name" value={discovery.ownerName} /><Value label="Approved owner phone" value={discovery.ownerPhone} /></dl>
            <p className="mt-5 rounded-lg bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs leading-5 text-slate-600 dark:text-slate-400">Owner values are read-only on this page.</p>
          </section>
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Record dates</h2>
            <dl className="mt-5 space-y-4"><Value label="Created" value={formatDate(discovery.createdAt)} /><Value label="Updated" value={formatDate(discovery.updatedAt)} /></dl>
          </section>
        </aside>
      </section>
      <DiscoveryAreaAssignment
        canAdmin={permissions.includes("AREA_ADMIN")}
        canEdit={canEdit}
        discovery={discovery}
        onChanged={() => void refreshDiscovery()}
        options={options}
      />
      <section className="mt-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Images</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Select an image to open a larger preview.</p>
        <div className="mt-4 grid gap-4 lg:grid-cols-2"><DiscoveryImageGallery discoveryId={discovery.id} collection="photos" label="Photos" value={discovery.photos} /><DiscoveryImageGallery discoveryId={discovery.id} collection="discoveryListingImages" label="Discovery Listing Images" value={discovery.discoveryListingImages} /></div>
        <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-slate-900 dark:text-slate-100">Information Images ({Array.isArray(discovery.informationImages) ? discovery.informationImages.length : 0})</summary><div className="mt-3"><DiscoveryImageGallery discoveryId={discovery.id} collection="informationImages" label="Information Images" value={discovery.informationImages} /></div></details>
      </section>
      <DiscoveryNotes
        canCreate={workflowCapabilities.canCreateInternalNote}
        canEdit={workflowCapabilities.canEditInternalNote}
        canDelete={workflowCapabilities.canDeleteInternalNote}
        canView={workflowCapabilities.canViewInternalNotes}
        discoveryId={discovery.id}
      />
      <DiscoverySources
        canCreate={workflowCapabilities.canCreateSource}
        canEdit={workflowCapabilities.canEditSource}
        canView={workflowCapabilities.canViewSources}
        discoveryId={discovery.id}
      />
      {editing ? <ManagementDialog busy={isMutating} description="Status and ownership fields remain read-only. Existing inactive Type or Area values are preserved unless you select a new active value." onClose={() => { if (!isMutating) setEditing(false); }} title="Edit Discovery"><DiscoveryForm busy={isMutating} error={mutationError} initial={discovery} onCancel={() => setEditing(false)} onSave={update} options={options} /></ManagementDialog> : null}
      {confirmingDelete ? <ManagementDialog busy={isMutating} description="This immediately moves the Discovery to Deleted Items. Authorized administrators can recover it for 30 days." onClose={() => { if (!isMutating) setConfirmingDelete(false); }} title="Move Discovery to Deleted Items?"><div className="mt-5"><p className="text-sm text-slate-700 dark:text-slate-300">Delete <strong>{title}</strong>? Its historical child records will be preserved and inaccessible through normal Discovery APIs.</p>{mutationError ? <div className="mt-4"><InlineError message={getErrorMessage(mutationError, "Unable to delete Discovery.")} /></div> : null}<div className="mt-6 flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5"><button className={secondaryButtonClassName} disabled={isMutating} onClick={() => setConfirmingDelete(false)} type="button">Cancel</button><button className={dangerButtonClassName} disabled={isMutating} onClick={() => void deleteDiscovery()} type="button">{isMutating ? "Deleting…" : "Move to Deleted Items"}</button></div></div></ManagementDialog> : null}
    </PageContainer>
  );
}

function Value({ label, value, wide = false, preserveLines = false }: { label: string; value: string | null | undefined; wide?: boolean; preserveLines?: boolean }) {
  return <div className={wide ? "sm:col-span-2" : ""}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt><dd className={`mt-1 text-sm text-slate-900 dark:text-slate-100 ${preserveLines ? "whitespace-pre-wrap" : ""}`}>{value || "—"}</dd></div>;
}

export function DiscoveryIdValue({ value }: { value: string | null | undefined }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  async function copyDiscoveryId() {
    if (!value) return;
    setCopyState("idle");
    try {
      await navigator.clipboard.writeText(value);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  const feedback = copyState === "copied"
    ? "Discovery ID copied."
    : copyState === "error"
      ? "Unable to copy Discovery ID. Try again."
      : "";

  return (
    <div className="sm:col-span-2">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Discovery ID</dt>
      <dd className="mt-1 flex min-w-0 flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950 sm:flex-row sm:items-center">
        <code className="min-w-0 flex-1 break-all font-mono text-sm text-slate-900 dark:text-slate-100">{value || "—"}</code>
        {value ? <button aria-label="Copy Discovery ID" className={`${secondaryButtonClassName} shrink-0`} onClick={() => void copyDiscoveryId()} type="button">{copyState === "copied" ? "Copied" : copyState === "error" ? "Try again" : "Copy"}</button> : null}
      </dd>
      <span aria-live="polite" className="sr-only" role="status">{feedback}</span>
    </div>
  );
}

function relationLabel(value: DiscoveryDetailRecord["type"]): string | null {
  if (!value) return null;
  return `${value.name}${value.isActive ? "" : " (inactive)"}`;
}
