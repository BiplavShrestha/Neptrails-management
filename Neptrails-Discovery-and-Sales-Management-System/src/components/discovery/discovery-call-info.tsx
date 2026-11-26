"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { PageContainer, PageHeader } from "@/components/app-shell/page-primitives";
import { DISCOVERY_FIELD_LABELS } from "@/lib/discovery-fields";
import { discoveryPageHref } from "@/lib/discovery-list-state";
import {
  PHONE_CONTACT_SLOTS, ACTIVE_PHONE_CONTACT_SLOTS, RETIRED_PHONE_CONTACT_SLOTS, emptyPhoneContacts, phoneContactsSchema, changedPhoneSlots,
  type DiscoveryPhoneContacts, type DiscoveryPhoneContactsResponse,
} from "@/lib/discovery-phone-contacts";
import { getErrorMessage, InlineError, inputClassName, primaryButtonClassName, requestJson, secondaryButtonClassName } from "./management-shared";
import { ContactCalls } from "./contact-calls";
import { DiscoveryCallWorkflow } from "./discovery-call-workflow";

export function DiscoveryCallInfo({ discoveryId, listHref, canEdit, permissions = [], actorId = "" }: { discoveryId: string; listHref: string; canEdit: boolean; permissions?: readonly string[]; actorId?: string }) {
  const [saved, setSaved] = useState<DiscoveryPhoneContactsResponse | null>(null);
  const [draft, setDraft] = useState(emptyPhoneContacts);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [contactsChanged, setContactsChanged] = useState(false);
  const endpoint = `/api/discoveries/${encodeURIComponent(discoveryId)}/phone-contacts`;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError(null);
      // A directory refresh must not discard open workflow dialogs or drafts.
      setSaved((current) => current?.discovery.id === discoveryId ? current : null);
      try {
        const response = await requestJson<DiscoveryPhoneContactsResponse>(endpoint, { cache: "no-store", signal: controller.signal });
        if (!controller.signal.aborted) { setSaved(response); setDraft(response.contacts); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(getErrorMessage(failure, "Unable to load phone contacts."));
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [discoveryId, endpoint, reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || !canEdit || busy) return;
    setError(null); setNotice(null);
    const parsed = phoneContactsSchema.safeParse(draft);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Check the contact fields."); return; }
    setBusy(true);
    try {
      const response = await requestJson<DiscoveryPhoneContactsResponse>(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contacts: parsed.data, expectedContacts: saved.contacts }),
      });
      setSaved(response); setDraft(response.contacts); setNotice("Phone contacts saved.");
    } catch (failure) { setError(getErrorMessage(failure, "Unable to save phone contacts.")); }
    finally { setBusy(false); }
  }

  return (
    <PageContainer>
      <PageHeader eyebrow="Discovery" title="Call info"
        description={saved ? `${saved.discovery.propertyName || saved.discovery.name || "Discovery"} · FID ${saved.discovery.fid}` : "Call information for this property."}
        actions={<><Link className={secondaryButtonClassName} href={listHref}>Back to list</Link><Link className={secondaryButtonClassName} href={discoveryPageHref(`/app/discoveries/${discoveryId}`, listHref)}>Open Discovery</Link></>} />
      {error ? <div className="mt-6"><InlineError message={error} /><button className={`${secondaryButtonClassName} mt-3`} disabled={busy || loading} onClick={() => { setNotice(null); setReload((value) => value + 1); }} type="button">Discard edits and reload saved contacts</button></div> : null}
      {notice ? <p className="mt-6 rounded-xl bg-emerald-50 dark:bg-emerald-950 p-4 text-sm text-emerald-800 dark:text-emerald-300" role="status">{notice}</p> : null}
      {contactsChanged ? <div className="mt-6 rounded-xl bg-amber-50 dark:bg-amber-950 p-4 text-sm text-amber-900 dark:text-amber-200">A conversation review changed this Discovery. Reload the contacts to see saved values; unsaved contact edits will be discarded.<button className={`${secondaryButtonClassName} ml-3`} disabled={busy} type="button" onClick={() => { setReload((value) => value + 1); setContactsChanged(false); }}>Reload saved contacts</button></div> : null}
      {loading ? <p role="status" className="py-12 text-sm text-slate-600 dark:text-slate-400">Loading phone contacts…</p> : saved ? (
        <form className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm" onSubmit={save}>
          <div className="border-b border-slate-200 dark:border-slate-800 p-6"><h2 className="text-lg font-semibold text-slate-950 dark:text-slate-100">Contact numbers</h2><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Owner and Hotel each have Primary and Secondary numbers, plus two Other / unassigned contacts. Existing numbers and Info are preserved. Check an app only when confirmed; unchecked means not confirmed. Moving a contact keeps its Info and apps and only takes effect when saved.</p>{permissions.includes("CONTACT_VIEW") ? <p className="mt-3 text-sm text-emerald-900 dark:text-emerald-200">To fill numbers from a transcript: <a href="#call-recordings" className="font-semibold underline">open its recording below</a>, choose Extract information, select where each number belongs, then Review selected changes → Confirm and apply.</p> : null}</div>
          <PhoneContactsTable contacts={draft} onChange={canEdit ? setDraft : undefined} disabled={busy} />
          <div className="space-y-4 border-t border-slate-200 dark:border-slate-800 p-6">
            <p className="text-sm text-slate-600 dark:text-slate-400"><span className="font-medium text-slate-800 dark:text-slate-200">{DISCOVERY_FIELD_LABELS.ownerContactName}:</span> {saved.discovery.ownerContactName || "Not provided"}. <span>Contact identity only, not approved ownership.</span> <Link className="font-semibold text-emerald-800 dark:text-emerald-300 underline" href={discoveryPageHref(`/app/discoveries/${discoveryId}`, listHref, canEdit ? { edit: "1" } : {})}>{canEdit ? "Edit on Discovery" : "Open Discovery"}</Link></p>
            <p className="text-sm text-slate-600 dark:text-slate-400"><span className="font-medium text-slate-800 dark:text-slate-200">Source phone:</span> <span className="whitespace-pre-wrap break-words">{saved.discovery.sourcePhone || "Not provided"}</span>{saved.usingSourcePhone ? <span className="mt-1 block">The original phone value is preserved in Other 1 / unassigned. You can organize these contacts without changing the source value.</span> : null}</p>
            {canEdit ? <button className={primaryButtonClassName} disabled={busy} type="submit">{busy ? "Saving…" : "Save contacts"}</button> : <p className="text-sm text-slate-500 dark:text-slate-400">You have view-only access to these contacts.</p>}
          </div>
        </form>
      ) : null}
      {permissions.includes("CONTACT_VIEW") ? <ContactCalls discoveryId={discoveryId} listHref={listHref} permissions={permissions} actorId={actorId} onDataChanged={() => { if (saved && !busy && !changedPhoneSlots(saved.contacts, draft).length) { setReload((value) => value + 1); setContactsChanged(false); } else setContactsChanged(true); }} /> : <p className="mt-8 text-sm text-slate-500 dark:text-slate-400">Contact view permission is required to access recordings and conversations.</p>}
      {saved?.discovery.id === discoveryId ? <DiscoveryCallWorkflow
        key={discoveryId}
        discoveryId={discoveryId}
        currentStatus={saved.discovery.status}
        permissions={permissions}
        onStatusChanged={(status) => setSaved((current) => current?.discovery.id === discoveryId ? { ...current, discovery: { ...current.discovery, status } } : current)}
      /> : null}
    </PageContainer>
  );
}

export function PhoneContactsTable({ contacts, onChange, disabled = false }: {
  contacts: DiscoveryPhoneContacts;
  onChange?: (contacts: DiscoveryPhoneContacts) => void;
  disabled?: boolean;
}) {
  const [otherEnabled, setOtherEnabled] = useState<string[]>([]);
  const [moveTargets, setMoveTargets] = useState<Record<string, string>>({});
  const preservedSlots = RETIRED_PHONE_CONTACT_SLOTS.filter(({ key }) => contacts[key].number);
  function renderRow({ key, label }: typeof PHONE_CONTACT_SLOTS[number]) {
        const contact = contacts[key];
        const update = (patch: Partial<typeof contact>) => onChange?.({ ...contacts, [key]: { ...contact, ...patch } });
        return <tr className="border-b border-slate-100 dark:border-slate-800 last:border-0" key={key}>
          <th scope="row" className="w-52 p-5 align-top font-medium text-slate-800 dark:text-slate-200">{label}</th>
          <td className="w-64 p-5 align-top">{onChange ? <div>
            <input aria-label={`${label} number`} className={inputClassName} disabled={disabled} maxLength={100} type="tel" value={contact.number} onChange={(event) => update({ number: event.target.value })} />
            {contact.number ? <div className="mt-3 space-y-2"><select aria-label={`Move ${label} to`} className={inputClassName} disabled={disabled} value={moveTargets[key] ?? ""} onChange={(event) => setMoveTargets((current) => ({ ...current, [key]: event.target.value }))}><option value="">Move to an empty slot…</option>{ACTIVE_PHONE_CONTACT_SLOTS.filter((slot) => slot.key !== key && !contacts[slot.key].number).map((slot) => <option key={slot.key} value={slot.key}>{slot.label}</option>)}</select><button type="button" className={secondaryButtonClassName} disabled={disabled || !moveTargets[key]} onClick={() => {
              const target = moveTargets[key] as keyof DiscoveryPhoneContacts;
              if (!target || contacts[target].number) return;
              onChange({ ...contacts, [target]: { ...contact }, [key]: emptyPhoneContacts()[key] });
              setMoveTargets((current) => ({ ...current, [key]: "" }));
            }}>Move in draft</button></div> : null}
          </div> : <span className="whitespace-pre-wrap break-words">{contact.number || "—"}</span>}</td>
          <td className="min-w-56 p-5 align-top">{onChange ? <textarea aria-label={`${label} info`} className={inputClassName} disabled={disabled} maxLength={500} placeholder="Contact person, role or best time to call" rows={3} value={contact.info} onChange={(event) => update({ info: event.target.value })} /> : <span className="whitespace-pre-wrap break-words">{contact.info || "—"}</span>}</td>
          <td className="min-w-64 p-5 align-top">{onChange ? <div className="space-y-3">
            {(["whatsapp", "viber"] as const).map((app) => <label className="flex items-center gap-2" key={app}><input type="checkbox" aria-label={`${label} ${app === "whatsapp" ? "WhatsApp" : "Viber"}`} disabled={disabled} checked={contact[app] === true} onChange={(event) => update({ [app]: event.target.checked ? true : null })} />{app === "whatsapp" ? "WhatsApp" : "Viber"}{contact[app] === false ? " · stated unavailable" : ""}</label>)}
            <label className="flex items-center gap-2"><input type="checkbox" aria-label={`${label} other app`} disabled={disabled} checked={Boolean(contact.otherApps) || otherEnabled.includes(key)} onChange={(event) => { setOtherEnabled((current) => event.target.checked ? [...current, key] : current.filter((entry) => entry !== key)); if (!event.target.checked) update({ otherApps: "" }); }} />Other</label>
            {contact.otherApps || otherEnabled.includes(key) ? <input className={inputClassName} aria-label={`${label} other app names`} disabled={disabled} maxLength={100} placeholder="e.g. Signal, Telegram" value={contact.otherApps} onChange={(event) => update({ otherApps: event.target.value })} /> : null}
          </div> : <span>{[contact.whatsapp === true ? "WhatsApp" : contact.whatsapp === false ? "WhatsApp unavailable" : "", contact.viber === true ? "Viber" : contact.viber === false ? "Viber unavailable" : "", contact.otherApps].filter(Boolean).join(" · ") || "Not confirmed"}</span>}</td>
        </tr>;
  }
  function renderTable(slots: readonly typeof PHONE_CONTACT_SLOTS[number][]) {
    return <div className="overflow-x-auto"><table className="w-full min-w-[840px] text-left text-sm">
      <caption className="sr-only">Owner, hotel and other contacts with number, information and messaging apps</caption>
      <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"><tr>{["Contact", "Number", "Info", "Messaging apps"].map((heading) => <th className="px-5 py-4 font-semibold text-slate-900 dark:text-slate-100" key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{slots.map(renderRow)}</tbody>
    </table></div>;
  }
  return <>{renderTable(ACTIVE_PHONE_CONTACT_SLOTS)}{preservedSlots.length ? <details className="border-t border-slate-200 dark:border-slate-800 p-5"><summary className="cursor-pointer font-semibold text-slate-800 dark:text-slate-200">Previously saved additional contacts ({preservedSlots.length})</summary><p className="my-3 text-sm text-slate-600 dark:text-slate-400">These retired rows contain saved data and have not been deleted. Move them to an empty active row if needed, then Save contacts.</p>{renderTable(preservedSlots)}</details> : null}</>;
}
