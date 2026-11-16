"use client";

import { CALL_FIELD_LABELS, CONTACT_REVIEW_KEYS, callFieldValue, normalizedCallValue, type CallDecision, type CallSnapshot, type ContactCandidate } from "@/lib/contact-call-contract";
import { PHONE_CONTACT_SLOTS, phoneReviewSlots, readPhoneContacts, type PhoneContactSlot } from "@/lib/discovery-phone-contacts";
import { inputClassName } from "./management-shared";

export function ExtractedContactReview({ contacts, discovery, decisions, onDecision, disabled }: {
  contacts: ContactCandidate[]; discovery: CallSnapshot; decisions: CallDecision[];
  onDecision: (decision: CallDecision) => void; disabled: boolean;
}) {
  if (!contacts.length) return null;
  const availableSlots = phoneReviewSlots(readPhoneContacts(discovery.phoneContacts, discovery.phone));
  return <section className="space-y-4" aria-label="Map extracted contacts">
    <div><h4 className="font-semibold text-slate-900 dark:text-slate-100">Choose where each number belongs</h4><p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{contacts.length} phone number suggestion(s) found. Choose Owner, Hotel or Other below, then click Review selected changes and Confirm and apply to fill Contact numbers above. AI role labels are suggestions only. Select an empty slot or the same saved number. Different saved numbers stay protected. Missing Info or app details stay unchanged.</p></div>
    {contacts.map((contact, index) => {
      const field = CONTACT_REVIEW_KEYS[index];
      const decision = decisions.find((d) => d.field === field);
      const slot = decision?.action === "APPLY" ? decision.targetSlot : undefined;
      const savedMatches = PHONE_CONTACT_SLOTS.filter(({ key }) => normalizedCallValue(`${key}.number`, callFieldValue(discovery, `${key}.number`)) === normalizedCallValue(`${key}.number`, contact.number));
      const parts = ["number", "info", "whatsapp", "viber", "otherApps"] as const;
      return <article key={field} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <h5 className="font-semibold">{contact.number} <span className="font-normal text-slate-500 dark:text-slate-400">· suggested role: {contact.role.toLowerCase()} · AI hint: {contact.confidence.toLowerCase()}</span></h5>
        <p className="mt-2 text-sm">{contact.info || "No extra Info stated"} · WhatsApp: {contact.whatsapp == null ? "not stated" : contact.whatsapp ? "yes" : "no"} · Viber: {contact.viber == null ? "not stated" : contact.viber ? "yes" : "no"}{contact.otherApps ? ` · Other: ${contact.otherApps}` : ""}</p>
        <blockquote className="mt-3 border-l-2 border-emerald-300 dark:border-emerald-900 pl-3 text-sm text-slate-600 dark:text-slate-400">“{contact.evidence}” {contact.timestamp || ""}</blockquote>
        <label className="mt-3 block text-sm font-medium">Save this contact to
          <select className={inputClassName} aria-label={`Destination for extracted number ${index + 1}`} disabled={disabled} value={slot ?? ""} onChange={(event) => onDecision(event.target.value ? { field, action: "APPLY", targetSlot: event.target.value as PhoneContactSlot } : { field, action: "KEEP" })}>
            <option value="">Keep existing / skip suggestion</option>
            {availableSlots.map(({ key, label }) => {
              const saved = callFieldValue(discovery, `${key}.number`);
              const same = normalizedCallValue(`${key}.number`, saved) === normalizedCallValue(`${key}.number`, contact.number);
              return <option key={key} value={key} disabled={Boolean((saved && !same) || (savedMatches.length && !same))}>{label} — {same ? `same number: ${saved}` : saved ? `occupied: ${saved}` : savedMatches.length ? "number already saved elsewhere" : "empty"}</option>;
            })}
          </select>
        </label>
        {slot ? <dl className="mt-3 space-y-2 text-sm">{parts.map((part) => {
          const value = contact[part]; if (value == null || value === "") return null;
          const target = `${slot}.${part}` as const; const existing = callFieldValue(discovery, target);
          const same = normalizedCallValue(target, existing) === normalizedCallValue(target, String(value));
          return <div key={part}><dt className="font-medium">{CALL_FIELD_LABELS[target]}</dt><dd className="whitespace-pre-wrap break-words">{existing || "Empty / unconfirmed"} → {String(value)} · {same ? "same, no change" : existing ? "different, requires confirmation" : "fill, requires confirmation"}</dd></div>;
        })}</dl> : null}
      </article>;
    })}
  </section>;
}
