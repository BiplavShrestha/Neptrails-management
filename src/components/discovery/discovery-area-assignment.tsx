"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getErrorMessage, inputClassName, InlineError, primaryButtonClassName, requestJson, secondaryButtonClassName } from "./management-shared";
import type { DiscoveryDetailRecord, DiscoveryOptions } from "./discovery-record";
import type { ReactNode } from "react";

type AssignmentData = {
  id: string;
  fid: number;
  areaId: string | null;
  areaAssignmentStatus: DiscoveryDetailRecord["areaAssignmentStatus"];
  areaAssignmentSource: DiscoveryDetailRecord["areaAssignmentSource"];
  locationRevision: number;
  area: { id: string; name: string; nameNe: string | null; geographicContext: string | null } | null;
  location: DiscoveryDetailRecord["location"];
  areaSuggestions: Array<{
    id: string;
    status: "PENDING" | "APPROVED" | "REJECTED" | "SUPERSEDED";
    locationRevision: number;
    suggestedAt: string;
    reviewReason: string | null;
    area: { id: string; name: string; nameNe: string | null; geographicContext: string | null; areaType: string | null };
  }>;
  areaAssignmentHistory: Array<{
    id: string;
    previousArea: { id: string; name: string } | null;
    newArea: { id: string; name: string } | null;
    source: "OSM" | "MANUAL" | null;
    status: DiscoveryDetailRecord["areaAssignmentStatus"];
    action: string;
    reason: string | null;
    createdAt: string;
    actor: { id: string; name: string } | null;
  }>;
  areaDetectionJobs: Array<{ id: string; status: string; availableAt: string; attemptCount: number; lastErrorCode: string | null }>;
};

type Props = {
  discovery: DiscoveryDetailRecord;
  options: DiscoveryOptions;
  canEdit: boolean;
  canAdmin: boolean;
  onChanged: () => void;
};

function getOpenStreetMapUrls(location: DiscoveryDetailRecord["location"]) {
  if (
    !location
    || !Number.isFinite(location.latitude)
    || !Number.isFinite(location.longitude)
    || location.latitude < -85.0511
    || location.latitude > 85.0511
    || location.longitude < -180
    || location.longitude > 180
  ) return null;

  const span = 0.015;
  const params = new URLSearchParams({
    bbox: `${location.longitude - span},${location.latitude - span},${location.longitude + span},${location.latitude + span}`,
    layer: "mapnik",
    marker: `${location.latitude},${location.longitude}`,
  });
  return {
    embed: `https://www.openstreetmap.org/export/embed.html?${params.toString()}`,
    full: `https://www.openstreetmap.org/?mlat=${encodeURIComponent(location.latitude)}&mlon=${encodeURIComponent(location.longitude)}#map=16/${location.latitude}/${location.longitude}`,
  };
}

export function DiscoveryAreaAssignment({ discovery, options, canEdit, canAdmin, onChanged }: Props) {
  const [data, setData] = useState<AssignmentData | null>(null);
  const [areaId, setAreaId] = useState(discovery.areaId ?? "");
  const [areaSearch, setAreaSearch] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newNameNe, setNewNameNe] = useState("");
  const [newContext, setNewContext] = useState("");
  const [newAreaType, setNewAreaType] = useState("");
  const [newLatitude, setNewLatitude] = useState("");
  const [newLongitude, setNewLongitude] = useState("");
  const [duplicateCandidates, setDuplicateCandidates] = useState<Array<{ id: string; name: string; geographicContext: string | null }>>([]);
  const reportedAssignment = useRef(`${discovery.id}:${discovery.areaId}:${discovery.areaAssignmentStatus}`);
  const onChangedRef = useRef(onChanged);
  useEffect(() => { onChangedRef.current = onChanged; }, [onChanged]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await requestJson<AssignmentData>(`/api/discoveries/${encodeURIComponent(discovery.id)}/area`, { cache: "no-store", signal });
    setData(response);
    setAreaId(response.areaId ?? "");
    const key = `${response.id}:${response.areaId}:${response.areaAssignmentStatus}`;
    if (reportedAssignment.current !== key) {
      reportedAssignment.current = key;
      onChangedRef.current();
    }
  }, [discovery.id]);

  useEffect(() => {
    const controller = new AbortController();
    const initial = window.setTimeout(() => void load(controller.signal).catch((loadError) => {
      if (!controller.signal.aborted) setError(loadError);
    }), 0);
    const timer = window.setInterval(() => void load(controller.signal).catch((loadError) => {
      if (!controller.signal.aborted) setError(loadError);
    }), 5_000);
    return () => { controller.abort(); window.clearTimeout(initial); window.clearInterval(timer); };
  }, [load]);

  const visibleAreas = useMemo(() => options.areas.filter((area) =>
    `${area.name} ${area.slug}`.toLocaleLowerCase().includes(areaSearch.toLocaleLowerCase()),
  ), [areaSearch, options.areas]);

  async function runAction(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setNotice("");
    try {
      await action();
      await load();
      onChanged();
      setNotice(success);
    } catch (actionError) {
      setError(actionError);
    } finally {
      setBusy(false);
    }
  }

  async function saveAssignment() {
    if (areaId === (data?.areaId ?? "")) return;
    await runAction(() => requestJson(`/api/discoveries/${encodeURIComponent(discovery.id)}/area`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ areaId: areaId || null, reason: reason || null }),
    }), areaId ? "Manual Area assignment saved." : "Area assignment cleared; detection queued.");
    setReason("");
  }

  async function retry(forceRefresh = false) {
    await runAction(() => requestJson(`/api/discoveries/${encodeURIComponent(discovery.id)}/area/retry`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ forceRefresh }),
    }), "Area detection queued.");
  }

  async function reviewSuggestion(suggestionId: string, action: "approve" | "reject") {
    await runAction(() => requestJson(`/api/discoveries/${encodeURIComponent(discovery.id)}/area/suggestions/${encodeURIComponent(suggestionId)}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason: reason || null }),
    }), action === "approve" ? "Area suggestion approved." : "Area suggestion rejected.");
    setReason("");
  }

  async function createArea() {
    const latitude = newLatitude.trim();
    const longitude = newLongitude.trim();
    let location: { latitude: number; longitude: number } | null = null;
    if (latitude || longitude) {
      if (!latitude || !longitude || !Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) {
        setError(new Error("Enter both valid Area coordinates, or leave both empty."));
        return;
      }
      location = { latitude: Number(latitude), longitude: Number(longitude) };
    }
    await runAction(async () => {
      const result = await requestJson<{ created: boolean; areaId?: string; duplicateCandidates?: typeof duplicateCandidates }>(
        `/api/discoveries/${encodeURIComponent(discovery.id)}/area/create`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
          name: newName,
          nameNe: newNameNe || null,
          geographicContext: newContext,
          areaType: newAreaType || null,
          location,
          overridePossibleMatchesReason: reason || null,
        }) },
      );
      if (!result.created) {
        setDuplicateCandidates(result.duplicateCandidates ?? []);
        setError(new Error("Possible matching Areas were found. Review them and provide a reason to continue creating this Area."));
        throw new Error("Review possible duplicate Areas before continuing.");
      }
      setCreateOpen(false);
      setDuplicateCandidates([]);
      setNewName(""); setNewNameNe(""); setNewContext(""); setNewAreaType(""); setNewLatitude(""); setNewLongitude(""); setReason("");
    }, "Area created and assigned. It is pending Area review.");
  }

  const assignment = data ?? {
    areaId: discovery.areaId,
    area: discovery.area ? { ...discovery.area, nameNe: null, geographicContext: null } : null,
    areaAssignmentStatus: discovery.areaAssignmentStatus,
    areaAssignmentSource: discovery.areaAssignmentSource,
    location: discovery.location,
    areaSuggestions: [],
    areaAssignmentHistory: [],
    areaDetectionJobs: [],
  } as unknown as AssignmentData;
  const pending = assignment.areaSuggestions.filter((suggestion) => suggestion.status === "PENDING" && suggestion.locationRevision === (data?.locationRevision ?? discovery.locationRevision));
  const mapLocation = assignment.location;
  const osmMapUrls = getOpenStreetMapUrls(mapLocation);

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-labelledby="discovery-area-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100" id="discovery-area-title">Area assignment</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">The Area is filled automatically from the saved coordinates.</p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{assignment.area ? `${assignment.area.name}${assignment.area.geographicContext ? ` · ${assignment.area.geographicContext}` : ""}` : "No Area assigned"} · {formatAssignmentStatus(assignment.areaAssignmentStatus)} · {assignment.areaAssignmentSource ? `via ${assignment.areaAssignmentSource === "OSM" ? "OpenStreetMap" : "manual review"}` : "no assignment source"}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">© OpenStreetMap contributors · <a className="underline" href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">Attribution</a></p>
        </div>
        {canEdit && assignment.location ? <div className="flex flex-wrap gap-2">
          <button className={secondaryButtonClassName} disabled={busy} onClick={() => void retry(false)} type="button">Retry detection</button>
          {canAdmin ? <button className={secondaryButtonClassName} disabled={busy} onClick={() => void retry(true)} type="button">Force refresh</button> : null}
        </div> : null}
      </div>

      {osmMapUrls ? <div className="mt-5 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Location on OpenStreetMap</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Map pin uses the saved coordinates directly; Area detection is a separate lookup.</p>
          </div>
          <a className="text-sm font-medium text-emerald-800 underline dark:text-emerald-300" href={osmMapUrls.full} rel="noopener" target="_blank">Open interactive map</a>
        </div>
        <iframe
          className="block h-72 w-full border-0"
          loading="lazy"
          src={osmMapUrls.embed}
          title={`OpenStreetMap location for Discovery ${discovery.fid}`}
        />
      </div> : mapLocation ? <p className="mt-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">These coordinates are outside the map’s supported range.</p> : <p className="mt-5 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400">No coordinates are saved for this Discovery, so a map cannot be shown.</p>}

      {error ? <div className="mt-4"><InlineError message={getErrorMessage(error, "Area assignment action failed.")} /></div> : null}
      {notice ? <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" role="status">{notice}</p> : null}

      {canEdit ? <details className="mt-5"><summary className="cursor-pointer text-sm text-slate-600 dark:text-slate-400">Override Area (optional)</summary><div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="text-sm font-medium text-slate-800 dark:text-slate-200">Find an Area
          <input aria-label="Search Areas" className={inputClassName} onChange={(event) => setAreaSearch(event.target.value)} placeholder="Search by name" type="search" value={areaSearch} />
        </label>
        <label className="text-sm font-medium text-slate-800 dark:text-slate-200">Manual assignment
          <select className={inputClassName} disabled={busy} onChange={(event) => setAreaId(event.target.value)} value={areaId}>
            <option value="">No Area</option>
            {visibleAreas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
          </select>
        </label>
        <div className="flex items-end gap-2"><button className={primaryButtonClassName} disabled={busy || areaId === (data?.areaId ?? "")} onClick={() => void saveAssignment()} type="button">Save assignment</button><button className={secondaryButtonClassName} disabled={busy} onClick={() => { setCreateOpen((value) => !value); setError(null); setDuplicateCandidates([]); }} type="button">Create Area</button></div>
        {areaId !== (data?.areaId ?? "") ? <label className="text-sm font-medium text-slate-800 dark:text-slate-200 lg:col-span-3">Reason (optional)
          <input className={inputClassName} disabled={busy} maxLength={2_000} onChange={(event) => setReason(event.target.value)} value={reason} />
        </label> : null}
      </div></details> : null}

      {createOpen && canEdit ? <div className="mt-5 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <h3 className="font-semibold text-slate-900 dark:text-slate-100">Create and assign an Area</h3>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">New manual Areas are immediately usable and enter the Admin review queue.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Field label="English name"><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setNewName(event.target.value)} value={newName} /></Field>
          <Field label="Nepali name (optional)"><input className={inputClassName} disabled={busy} maxLength={200} onChange={(event) => setNewNameNe(event.target.value)} value={newNameNe} /></Field>
          <Field label="Geographic context"><input className={inputClassName} disabled={busy} maxLength={300} onChange={(event) => setNewContext(event.target.value)} placeholder="e.g. Lakeside, Pokhara" value={newContext} /></Field>
          <Field label="Area type (optional)"><input className={inputClassName} disabled={busy} maxLength={100} onChange={(event) => setNewAreaType(event.target.value)} value={newAreaType} /></Field>
          <Field label="Latitude (optional)"><input className={inputClassName} disabled={busy} inputMode="decimal" onChange={(event) => setNewLatitude(event.target.value)} value={newLatitude} /></Field>
          <Field label="Longitude (optional)"><input className={inputClassName} disabled={busy} inputMode="decimal" onChange={(event) => setNewLongitude(event.target.value)} value={newLongitude} /></Field>
          {duplicateCandidates.length ? <div className="sm:col-span-2"><p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Possible matches</p><ul className="mt-1 list-disc pl-5 text-sm text-slate-700 dark:text-slate-300">{duplicateCandidates.map((candidate) => <li key={candidate.id}>{candidate.name}{candidate.geographicContext ? ` · ${candidate.geographicContext}` : ""}</li>)}</ul><Field label="Reason for creating a separate Area despite these matches"><input className={inputClassName} disabled={busy} maxLength={2_000} onChange={(event) => setReason(event.target.value)} value={reason} /></Field></div> : null}
        </div>
        <div className="mt-4 flex justify-end gap-2"><button className={secondaryButtonClassName} disabled={busy} onClick={() => setCreateOpen(false)} type="button">Cancel</button><button className={primaryButtonClassName} disabled={busy || !newName.trim() || !newContext.trim() || (duplicateCandidates.length > 0 && !reason.trim())} onClick={() => void createArea()} type="button">{busy ? "Saving…" : "Create and assign"}</button></div>
      </div> : null}

      {pending.length ? <div className="mt-5 space-y-3"><h3 className="font-semibold text-slate-900 dark:text-slate-100">OSM suggestions awaiting review</h3>
        {pending.map((suggestion) => <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40" key={suggestion.id}>
          <p className="font-semibold text-amber-950 dark:text-amber-100">{suggestion.area.name}{suggestion.area.nameNe ? ` · ${suggestion.area.nameNe}` : ""}</p>
          <p className="mt-1 text-sm text-amber-900/80 dark:text-amber-200">{suggestion.area.areaType || "Locality"}{suggestion.area.geographicContext ? ` · ${suggestion.area.geographicContext}` : ""}</p>
          {canEdit ? <div className="mt-3 flex flex-wrap gap-2"><button className={primaryButtonClassName} disabled={busy} onClick={() => void reviewSuggestion(suggestion.id, "approve")} type="button">Approve suggestion</button><button className={secondaryButtonClassName} disabled={busy || !reason.trim()} onClick={() => void reviewSuggestion(suggestion.id, "reject")} type="button">Reject suggestion</button></div> : null}
        </div>)}
        {canEdit ? <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">Review reason (required to reject)
          <input className={inputClassName} disabled={busy} maxLength={2_000} onChange={(event) => setReason(event.target.value)} value={reason} />
        </label> : null}
      </div> : null}

      {assignment.areaAssignmentHistory.length ? <details className="mt-5"><summary className="cursor-pointer text-sm font-semibold text-slate-800 dark:text-slate-200">Assignment history ({assignment.areaAssignmentHistory.length})</summary><ol className="mt-3 space-y-2">{assignment.areaAssignmentHistory.map((event) => <li className="border-l-2 border-slate-200 pl-3 text-sm dark:border-slate-700" key={event.id}><p className="font-medium text-slate-800 dark:text-slate-200">{event.action.replaceAll("_", " ")}</p><p className="text-xs text-slate-500 dark:text-slate-400">{event.previousArea?.name ?? "Unassigned"} → {event.newArea?.name ?? "Unassigned"} · {formatAssignmentStatus(event.status)} · {event.actor?.name ?? "System"} · {new Date(event.createdAt).toLocaleString()}</p>{event.reason ? <p className="text-xs text-slate-600 dark:text-slate-400">{event.reason}</p> : null}</li>)}</ol></details> : null}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}{children}</label>;
}

function formatAssignmentStatus(status: DiscoveryDetailRecord["areaAssignmentStatus"]): string {
  switch (status) {
    case "DETECTING": return "Detecting Area";
    case "VERIFIED": return "Verified";
    case "NEEDS_VERIFICATION": return "Needs Verification";
    case "UNASSIGNED": return "Unassigned";
  }
}
