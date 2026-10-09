"use client";

import { useMemo, useState, type FormEvent } from "react";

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
  const [name, setName] = useState(initial?.name ?? "");
  const [propertyName, setPropertyName] = useState(initial?.propertyName ?? "");
  const [typeId, setTypeId] = useState(initial?.typeId ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [details, setDetails] = useState(initial?.details ?? "");
  const [areaId, setAreaId] = useState(initial?.areaId ?? "");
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
        finalpointFid: blankToNull(finalpointFid),
        name: blankToNull(name),
        propertyName: blankToNull(propertyName),
        typeId: typeId || null,
        phone: blankToNull(phone),
        address: blankToNull(address),
        details: blankToNull(details),
        areaId: areaId || null,
        location,
      };
      addImageIfChanged(payload, "photos", photos, initialImages.photos);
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
        <Field label="finalpoint_fid">
          <input className={inputClassName} disabled={busy} onChange={(event) => setFinalpointFid(event.target.value)} value={finalpointFid} />
        </Field>
        <Field label="Property Name">
          <input className={inputClassName} disabled={busy} onChange={(event) => setPropertyName(event.target.value)} value={propertyName} />
        </Field>
        <Field label="Name">
          <input className={inputClassName} disabled={busy} onChange={(event) => setName(event.target.value)} value={name} />
        </Field>
        <Field label="Phone">
          <input className={inputClassName} disabled={busy} onChange={(event) => setPhone(event.target.value)} value={phone} />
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
      <Field label="Address">
        <input className={inputClassName} disabled={busy} onChange={(event) => setAddress(event.target.value)} value={address} />
      </Field>
      <Field label="Details">
        <textarea className={`${inputClassName} min-h-28`} disabled={busy} onChange={(event) => setDetails(event.target.value)} value={details} />
      </Field>
      <fieldset className="rounded-xl border border-slate-200 p-4">
        <legend className="px-2 text-sm font-semibold text-slate-900">Location Coordinate</legend>
        <p className="text-sm text-slate-600">Enter both values, or leave both blank to clear the point.</p>
        <div className="mt-2 grid gap-4 sm:grid-cols-2">
          <Field label="Latitude"><input className={inputClassName} disabled={busy} inputMode="decimal" onChange={(event) => setLatitude(event.target.value)} value={latitude} /></Field>
          <Field label="Longitude"><input className={inputClassName} disabled={busy} inputMode="decimal" onChange={(event) => setLongitude(event.target.value)} value={longitude} /></Field>
        </div>
      </fieldset>
      <fieldset className="rounded-xl border border-slate-200 p-4">
        <legend className="px-2 text-sm font-semibold text-slate-900">Image JSON</legend>
        <p className="text-sm text-slate-600">Each field accepts a bounded JSON array or null. Existing unknown JSON is preserved when its editor is unchanged.</p>
        <div className="mt-3 space-y-4">
          <JsonField label="Photos" value={photos} onChange={setPhotos} busy={busy} />
          <JsonField label="Discovery Listing Images" value={listingImages} onChange={setListingImages} busy={busy} />
          <JsonField label="Information Images" value={informationImages} onChange={setInformationImages} busy={busy} />
        </div>
      </fieldset>
      <div className="flex justify-end gap-3 border-t border-slate-200 pt-5">
        <button className={secondaryButtonClassName} disabled={busy} onClick={onCancel} type="button">Cancel</button>
        <button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : initial ? "Save changes" : "Create Discovery"}</button>
      </div>
    </form>
  );
}

function Field({ children, label }: { children: React.ReactNode; label: string }) {
  return <label className="block"><span className="text-sm font-medium text-slate-800">{label}</span>{children}</label>;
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
