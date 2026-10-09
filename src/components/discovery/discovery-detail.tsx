"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import {
  announceDeletionUndo,
  type DeletionApiResponse,
} from "@/components/deletion/deletion-undo";

import { ContactLogs } from "./contact-logs";
import { DiscoveryClaims } from "./discovery-claims";
import { DiscoveryForm } from "./discovery-form";
import { DiscoveryNotes } from "./discovery-notes";
import { DiscoverySources } from "./discovery-sources";
import { DiscoveryStatusWorkflow } from "./discovery-status-workflow";
import { DiscoveryTasks } from "./discovery-tasks";
import { DiscoveryVerifications } from "./discovery-verifications";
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
  permissions: readonly string[];
  startEditing?: boolean;
};

export function DiscoveryDetail({
  discoveryId,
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
  const [workflowRefreshKey, setWorkflowRefreshKey] = useState(0);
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
      router.push("/app/discoveries");
    } catch (deleteError) {
      setMutationError(deleteError);
    } finally {
      setIsMutating(false);
    }
  }

  if (isLoading) {
    return <PageContainer><p className="py-16 text-center text-sm text-slate-600">Loading Discovery…</p></PageContainer>;
  }
  if (error || !discovery) {
    return <PageContainer><InlineError message={error ?? "Discovery was not found."} /><Link className={`${secondaryButtonClassName} mt-5 inline-flex`} href="/app/discoveries">Back to Discoveries</Link></PageContainer>;
  }

  const title = discovery.propertyName ?? discovery.name ?? discovery.finalpointFid ?? "Discovery";

  function handleStatusChanged(status: DiscoveryDetailRecord["status"]) {
    setDiscovery((current) => current ? { ...current, status } : current);
    setWorkflowRefreshKey((current) => current + 1);
  }

  function handleClaimApproved(
    owner: { ownerName: string | null; ownerPhone: string | null },
    status?: DiscoveryDetailRecord["status"],
  ) {
    setDiscovery((current) => current ? {
      ...current,
      ...owner,
      ...(status ? { status } : {}),
    } : current);
    if (status) setWorkflowRefreshKey((current) => current + 1);
  }

  return (
    <PageContainer>
      <PageHeader
        actions={<><Link className={secondaryButtonClassName} href="/app/discoveries">Back to list</Link>{canEdit ? <button className={primaryButtonClassName} onClick={() => { setMutationError(null); setEditing(true); }} type="button">Edit Discovery</button> : null}{canDelete ? <button className={dangerButtonClassName} onClick={() => { setMutationError(null); setConfirmingDelete(true); }} type="button">Delete Discovery</button> : null}</>}
        description="Core Discovery record. Status and ownership values are read-only here."
        eyebrow="Discovery detail"
        title={title}
      />
      {notice ? <p aria-live="polite" className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{notice}</p> : null}
      <section className="mt-8 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="text-lg font-semibold text-slate-950">Property information</h2>
          <dl className="mt-5 grid gap-x-6 gap-y-5 sm:grid-cols-2">
            <Value label="Property Name" value={discovery.propertyName} />
            <Value label="Name" value={discovery.name} />
            <Value label="finalpoint_fid" value={discovery.finalpointFid} />
            <Value label="Phone" value={discovery.phone} />
            <Value label="Type" value={relationLabel(discovery.type)} />
            <Value label="Area" value={relationLabel(discovery.area)} />
            <Value label="Address" value={discovery.address} wide />
            <Value label="Details" value={discovery.details} wide preserveLines />
            <Value label="Location" value={discovery.location ? `${discovery.location.latitude}, ${discovery.location.longitude}` : null} wide />
          </dl>
        </div>
        <aside className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-950">Workflow values</h2>
            <dl className="mt-5 space-y-4"><Value label="Current Status" value={formatDiscoveryStatus(discovery.status)} /><Value label="Owner Name" value={discovery.ownerName} /><Value label="Owner Phone" value={discovery.ownerPhone} /></dl>
            <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">Owner values are read-only and change only when an Ownership Claim is approved.</p>
          </section>
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-semibold text-slate-950">Record dates</h2>
            <dl className="mt-5 space-y-4"><Value label="Created" value={formatDate(discovery.createdAt)} /><Value label="Updated" value={formatDate(discovery.updatedAt)} /></dl>
          </section>
        </aside>
      </section>
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-950">Image information</h2>
        <div className="mt-4 grid gap-4 lg:grid-cols-3"><ImageValue label="Photos" value={discovery.photos} /><ImageValue label="Discovery Listing Images" value={discovery.discoveryListingImages} /><ImageValue label="Information Images" value={discovery.informationImages} /></div>
      </section>
      <DiscoveryStatusWorkflow
        canChangeStatus={workflowCapabilities.canChangeStatus}
        currentStatus={discovery.status}
        discoveryId={discovery.id}
        onStatusChanged={handleStatusChanged}
        refreshKey={workflowRefreshKey}
      />
      <ContactLogs
        canChangeStatus={workflowCapabilities.canChangeStatus}
        canCreate={workflowCapabilities.canCreateContact}
        canEdit={workflowCapabilities.canEditContact}
        canView={workflowCapabilities.canViewContacts}
        discoveryId={discovery.id}
        onStatusChanged={handleStatusChanged}
      />
      <DiscoveryTasks
        canAssign={workflowCapabilities.canAssignTask}
        canCancel={workflowCapabilities.canCancelTask}
        canComplete={workflowCapabilities.canCompleteTask}
        canCreate={workflowCapabilities.canCreateTask}
        canEdit={workflowCapabilities.canEditTask}
        canDelete={workflowCapabilities.canDeleteTask}
        canView={workflowCapabilities.canViewTasks}
        discoveryId={discovery.id}
      />
      <DiscoveryVerifications
        canCreate={workflowCapabilities.canCreateVerification}
        canEdit={workflowCapabilities.canEditVerification}
        canView={workflowCapabilities.canViewVerifications}
        discoveryId={discovery.id}
      />
      <DiscoveryClaims
        canApprove={workflowCapabilities.canApproveClaim}
        canCreate={workflowCapabilities.canCreateClaim}
        canReject={workflowCapabilities.canRejectClaim}
        canView={workflowCapabilities.canViewClaims}
        discoveryId={discovery.id}
        onApproved={handleClaimApproved}
      />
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
      {confirmingDelete ? <ManagementDialog busy={isMutating} description="This immediately moves the Discovery to Deleted Items. Authorized administrators can recover it for 30 days." onClose={() => { if (!isMutating) setConfirmingDelete(false); }} title="Move Discovery to Deleted Items?"><div className="mt-5"><p className="text-sm text-slate-700">Delete <strong>{title}</strong>? Its historical child records will be preserved and inaccessible through normal Discovery APIs.</p>{mutationError ? <div className="mt-4"><InlineError message={getErrorMessage(mutationError, "Unable to delete Discovery.")} /></div> : null}<div className="mt-6 flex justify-end gap-3 border-t border-slate-200 pt-5"><button className={secondaryButtonClassName} disabled={isMutating} onClick={() => setConfirmingDelete(false)} type="button">Cancel</button><button className={dangerButtonClassName} disabled={isMutating} onClick={() => void deleteDiscovery()} type="button">{isMutating ? "Deleting…" : "Move to Deleted Items"}</button></div></div></ManagementDialog> : null}
    </PageContainer>
  );
}

function Value({ label, value, wide = false, preserveLines = false }: { label: string; value: string | null | undefined; wide?: boolean; preserveLines?: boolean }) {
  return <div className={wide ? "sm:col-span-2" : ""}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className={`mt-1 text-sm text-slate-900 ${preserveLines ? "whitespace-pre-wrap" : ""}`}>{value || "—"}</dd></div>;
}

function relationLabel(value: DiscoveryDetailRecord["type"]): string | null {
  if (!value) return null;
  return `${value.name}${value.isActive ? "" : " (inactive)"}`;
}

function ImageValue({ label, value }: { label: string; value: unknown }) {
  const count = Array.isArray(value) ? value.length : null;
  return <details className="rounded-xl border border-slate-200 p-4"><summary className="cursor-pointer text-sm font-semibold text-slate-900">{label}: {value === null ? "None" : count === null ? "Stored JSON" : `${count} item${count === 1 ? "" : "s"}`}</summary>{value !== null ? <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-950 p-3 text-xs text-slate-100">{JSON.stringify(value, null, 2)}</pre> : null}</details>;
}
