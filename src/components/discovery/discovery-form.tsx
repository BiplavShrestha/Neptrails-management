"use client";

import { useMemo, useState, type FormEvent } from "react";
import { DISCOVERY_FIELD_LABELS, ONBOARDING_LEVELS } from "@/lib/discovery-fields";
import { MAX_TRAIL_ROUTES, TRAIL_ROUTE_LABEL } from "@/lib/trail-routes";

import {
  getErrorMessage,
  InlineError,
  inputClassName,
  primaryButtonClassName,
  secondaryButtonClassName,
} from "./management-shared";
import {
  formatJsonEditorValue,
  parseImageJsonEditor,
  type DiscoveryDetailRecord,
  type DiscoveryMutationPayload,
  type DiscoveryOptions,
} from "./discovery-record";

type DiscoveryFormProps = {
  busy: boolean;
  error: unknown;
  initial?: DiscoveryDetailRecord;
  onCancel: () => void;
  onSave: (payload: DiscoveryMutationPayload) => Promise<void>;
  options: DiscoveryOptions;
};

export function DiscoveryForm({
  busy,
  error,
  initial,
  onCancel,
  onSave,
  options,
}: DiscoveryFormProps) {
  const initialImages = useMemo(
    () => ({
      photos: formatJsonEditorValue(initial?.photos),
      discoveryListingImages: formatJsonEditorValue(
        initial?.discoveryListingImages,
      ),
      informationImages: formatJsonEditorValue(initial?.informationImages),
    }),
    [initial],
  );
  const [finalpointFid, setFinalpointFid] = useState(initial?.finalpointFid ?? "");
  const [onboardingLikelihood, setOnboardingLikelihood] = useState(initial?.onboardingLikelihood?.toString() ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [propertyName, setPropertyName] = useState(initial?.propertyName ?? "");
  const [ownerContactName, setOwnerContactName] = useState(initial?.ownerContactName ?? "");
  const [typeId, setTypeId] = useState(initial?.typeId ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [details, setDetails] = useState(initial?.details ?? "");
  const [areaId, setAreaId] = useState(initial?.areaId ?? "");
  const [trailRouteIds, setTrailRouteIds] = useState<string[]>(initial?.assignedTrailRoutes?.map((route) => route.id) ?? []);
  const [routeSearch, setRouteSearch] = useState("");
  const [latitude, setLatitude] = useState(
    initial?.location ? String(initial.location.latitude) : "",
  );
  const [longitude, setLongitude] = useState(
    initial?.location ? String(initial.location.longitude) : "",
  );
  const [photos, setPhotos] = useState(initialImages.photos);
  const [listingImages, setListingImages] = useState(
    initialImages.discoveryListingImages,
  );
  const [informationImages, setInformationImages] = useState(
    initialImages.informationImages,
  );
  const [localError, setLocalError] = useState<string | null>(null);

  const selectableTypes = includeCurrentInactive(options.types, initial?.type);
  const selectableAreas = includeCurrentInactive(options.areas, initial?.area);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);
    try {
      const location = parseLocation(latitude, longitude);
      const payload: DiscoveryMutationPayload = {
        onboardingLikelihood: onboardingLikelihood ? Number(onboardingLikelihood) : null,
        finalpointFid: blankToNull(finalpointFid),
        name: blankToNull(name),
        propertyName: blankToNull(propertyName),
        ownerContactName: blankToNull(ownerContactName),
        typeId: typeId || null,
        phone: blankToNull(phone),
        address: blankToNull(address),
        details: blankToNull(details),
        areaId: areaId || null,
        location,
      };
      addImageIfChanged(payload, "photos", photos, initialImages.photos);
      // Do not overwrite newer assignments when this editor was left unchanged.
      if (!initial || JSON.stringify([...trailRouteIds].sort()) !== JSON.stringify((initial.assignedTrailRoutes ?? []).map((route) => route.id).sort())) {
        payload.trailRouteIds = trailRouteIds;
      }
      addImageIfChanged(
        payload,
        "discoveryListingImages",
        listingImages,
        initialImages.discoveryListingImages,
      );
      addImageIfChanged(
        payload,
        "informationImages",
        informationImages,
        initialImages.informationImages,
      );
      await onSave(payload);
    } catch (submitError) {
      setLocalError(getErrorMessage(submitError, "Enter valid Discovery details."));
    }
  }

  return (
    <form className="mt-5 space-y-6" onSubmit={submit}>
      {localError || error ? (
        <InlineError
          message={localError ?? getErrorMessage(error, "Unable to save Discovery.")}
        />
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="FID">
          <input className={inputClassName} readOnly value={initial?.fid ?? "Assigned automatically on creation"} />
        </Field>
        <Field label="Source FID (optional)">
          <input className={inputClassName} disabled={busy} onChange={(event) => setFinalpointFid(event.target.value)} value={finalpointFid} />
        </Field>
        <Field label="Onboarding likelihood">
          <select className={inputClassName} disabled={busy} onChange={(event) => setOnboardingLikelihood(event.target.value)} value={onboardingLikelihood}>
            <option value="">Not assessed</option>
            {ONBOARDING_LEVELS.map(({ value, label }) => <option key={value} value={value}>{value}/5 · {label}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Your manual assessment; separate from workflow status.</span>
        </Field>
        <Field label={DISCOVERY_FIELD_LABELS.propertyName}>
          <input className={inputClassName} disabled={busy} onChange={(event) => setPropertyName(event.target.value)} value={propertyName} />
        </Field>
        <Field label={DISCOVERY_FIELD_LABELS.name}>
          <input className={inputClassName} disabled={busy} onChange={(event) => setName(event.target.value)} value={name} />
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Existing business text; separate from {DISCOVERY_FIELD_LABELS.propertyName} and {DISCOVERY_FIELD_LABELS.details}.</span>
        </Field>
        <Field label={DISCOVERY_FIELD_LABELS.ownerContactName}>
          <input className={inputClassName} disabled={busy} maxLength={500} value={ownerContactName} onChange={(event) => setOwnerContactName(event.target.value)} />
          <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">Contact identity only; does not approve ownership or change status.</span>
        </Field>
        <Field label="Source phone">
          <input className={inputClassName} disabled={busy} onChange={(event) => setPhone(event.target.value)} value={phone} />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Original phone value. Use Call info to maintain primary and additional numbers.</p>
        </Field>
        <Field label="Type">
          <select className={inputClassName} disabled={busy} onChange={(event) => setTypeId(event.target.value)} value={typeId}>
            <option value="">No Type</option>
            {selectableTypes.map((type) => (
              <option key={type.id} value={type.id}>{type.name}{type.isActive ? "" : " (inactive current value)"}</option>
            ))}
          </select>
        </Field>
        <Field label="Area">
          <select className={inputClassName} disabled={busy} onChange={(event) => setAreaId(event.target.value)} value={areaId}>
            <option value="">No Area</option>
            {selectableAreas.map((area) => (
              <option key={area.id} value={area.id}>{area.name}{area.isActive ? "" : " (inactive current value)"}</option>
            ))}
          </select>
        </Field>
      </div>
      <fieldset className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <legend className="px-2 text-sm font-semibold text-slate-900 dark:text-slate-100">{TRAIL_ROUTE_LABEL}s</legend>
        <p id="trail-routes-help" className="text-sm text-slate-600 dark:text-slate-400">Select up to {MAX_TRAIL_ROUTES} routes. Manage the shared list under Discovery → Trail Routes. Area stays separate.</p>
        <input aria-label="Search available Trail Routes" className={inputClassName} type="search" value={routeSearch} onChange={(event) => setRouteSearch(event.target.value)} placeholder="Find a route" />
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">{trailRouteIds.length} selected</p>
        <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
          {(options.trailRoutes ?? []).filter((route) => (route.isActive || initial?.assignedTrailRoutes?.some((current) => current.id === route.id)) && route.name.toLowerCase().includes(routeSearch.toLowerCase())).map((route) => (
            <label key={route.id} className="flex items-center gap-3 text-sm text-slate-800 dark:text-slate-200">
              <input type="checkbox" checked={trailRouteIds.includes(route.id)} disabled={busy || (!trailRouteIds.includes(route.id) && trailRouteIds.length >= MAX_TRAIL_ROUTES)} aria-describedby="trail-routes-help" onChange={(event) => setTrailRouteIds((ids) => event.target.checked ? [...ids, route.id] : ids.filter((id) => id !== route.id))} />
              {route.name}{route.isActive ? "" : " (inactive, existing assignment)"}
            </label>
          ))}
          {!(options.trailRoutes ?? []).some((route) => (route.isActive || initial?.assignedTrailRoutes?.some((current) => current.id === route.id)) && route.name.toLowerCase().includes(routeSearch.toLowerCase())) ? <p className="text-sm text-slate-500 dark:text-slate-400">No available routes match. Add a route in Discovery → Trail Routes first.</p> : null}
        </div>
      </fieldset>
      <Field label={DISCOVERY_FIELD_LABELS.address}>
        <input className={inputClassName} disabled={busy} onChange={(event) => setAddress(event.target.value)} value={address} />
      </Field>
      <Field label={DISCOVERY_FIELD_LABELS.details}>
        <textarea className={`${inputClassName} min-h-28`} disabled={busy} onChange={(event) => setDetails(event.target.value)} value={details} />
      </Field>
      <fieldset className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <legend className="px-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Location Coordinate</legend>
        <p className="text-sm text-slate-600 dark:text-slate-400">Enter both values, or leave both blank to clear the point.</p>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Field label="Latitude"><input className={inputClassName} disabled={busy} inputMode="decimal" onChange={(event) => setLatitude(event.target.value)} value={latitude} /></Field>
          <Field label="Longitude"><input className={inputClassName} disabled={busy} inputMode="decimal" onChange={(event) => setLongitude(event.target.value)} value={longitude} /></Field>
        </div>
      </fieldset>
      <fieldset className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <legend className="px-2 text-sm font-semibold text-slate-900 dark:text-slate-100">Image JSON</legend>
        <p className="text-sm text-slate-600 dark:text-slate-400">Each field accepts a bounded JSON array or null. Existing unknown JSON is preserved when its editor is unchanged.</p>
        <div className="mt-3 space-y-4">
          <JsonField label="Photos" value={photos} onChange={setPhotos} busy={busy} />
          <JsonField label="Discovery Listing Images" value={listingImages} onChange={setListingImages} busy={busy} />
          <JsonField label="Information Images" value={informationImages} onChange={setInformationImages} busy={busy} />
        </div>
      </fieldset>
      <div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-5">
        <button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button>
        <button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save changes" : "Create Discovery"}</button>
      </div>
    </form>
  );
}

function Field({ children, label }: { children: React.ReactNode; label: string }) {
  return <label className="block"><span className="text-sm font-medium text-slate-800 dark:text-slate-200">{label}</span>{children}</label>;
}

function JsonField({ label, value, onChange, busy }: { label: string; value: string; onChange: (value: string) => void; busy: boolean }) {
  return <Field label={label}><textarea className={`${inputClassName} min-h-24 font-mono text-xs`} disabled={busy} onChange={(event) => onChange(event.target.value)} placeholder='["https://example.com/image.jpg"]' value={value} /></Field>;
}

function blankToNull(value: string): string | null {
  return value.trim() || null;
}

function parseLocation(latitude: string, longitude: string) {
  const latitudeText = latitude.trim();
  const longitudeText = longitude.trim();
  if (!latitudeText && !longitudeText) return null;
  if (!latitudeText || !longitudeText) {
    throw new Error("Enter both latitude and longitude.");
  }
  const location = { latitude: Number(latitudeText), longitude: Number(longitudeText) };
  if (!Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90) throw new Error("Latitude must be from -90 to 90.");
  if (!Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180) throw new Error("Longitude must be from -180 to 180.");
  return location;
}

function addImageIfChanged(
  payload: DiscoveryMutationPayload,
  field: "photos" | "discoveryListingImages" | "informationImages",
  value: string,
  initialValue: string,
) {
  if (value === initialValue) return;
  payload[field] = parseImageJsonEditor(value, field);
}

function includeCurrentInactive<T extends { id: string; isActive: boolean }>(
  options: T[],
  current?: T | null,
): T[] {
  const active = options.filter((option) => option.isActive);
  if (current && !current.isActive && !active.some(({ id }) => id === current.id)) {
    return [...active, current];
  }
  if (current && !current.isActive) return [...active, current].filter(
    (value, index, all) => all.findIndex(({ id }) => id === value.id) === index,
  );
  return active;
}
