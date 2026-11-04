import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { DISCOVERY_FIELD_LABELS } from "@/lib/discovery-fields";
import { CALL_FIELD_LABELS, EXTRACTION_PROMPT, planCallChanges } from "@/lib/contact-call-contract";
import { DiscoveryForm } from "./discovery-form";
import { TRAIL_ROUTE_LABEL } from "@/lib/trail-routes";
import { ChangeTable } from "./contact-calls";
import { DiscoveryIdValue } from "./discovery-detail";
import type { DiscoveryDetailRecord } from "./discovery-record";

const discovery: DiscoveryDetailRecord = {
  trailRoutes: ["Route A", "Route B"],
  assignedTrailRoutes: [{ id: "a", name: "Route A", slug: "a", isActive: true }, { id: "b", name: "Route B", slug: "b", isActive: false }],
  id: "test", fid: 1, onboardingLikelihood: null, finalpointFid: null, sourceDiscoveryId: "6bb50297-395e-4d55-b818-9890a67e2c69",
  propertyName: "Example Hotel", name: "Original business text", ownerContactName: "Example Contact",
  address: null, details: "Separate long description", phone: null,
  typeId: null, type: null, areaId: null, area: null, location: null,
  areaAssignmentStatus: "UNASSIGNED", areaAssignmentSource: null, locationRevision: 0,
  photos: null, discoveryListingImages: null, informationImages: null,
  status: "DISCOVERED", ownerName: "Approved Person", ownerPhone: null,
  createdAt: "2026-10-14T00:00:00Z", updatedAt: "2026-10-14T00:00:00Z",
};

test("Discovery titles are shared by extraction labels and prompts without changing field keys", () => {
  assert.deepEqual(DISCOVERY_FIELD_LABELS, { propertyName: "Property Name", name: "Detail", ownerContactName: "Owner Name", address: "Address", details: "Business Details" });
  for (const [key, label] of Object.entries(DISCOVERY_FIELD_LABELS)) {
    assert.equal(CALL_FIELD_LABELS[key as keyof typeof DISCOVERY_FIELD_LABELS], label);
    assert.ok(EXTRACTION_PROMPT.includes(`${key} = ${label}`));
  }
  assert.match(EXTRACTION_PROMPT, /Keep the JSON field keys unchanged/);
});

test("create and edit forms use the same titles while binding each original value separately", () => {
  const render = (initial?: DiscoveryDetailRecord) => renderToStaticMarkup(<DiscoveryForm busy={false} error={null} initial={initial} onCancel={() => {}} onSave={async () => {}} options={{ types: [], areas: [], trailRoutes: discovery.assignedTrailRoutes }} />);
  const before = structuredClone(discovery);
  for (const html of [render(), render(discovery)]) {
    for (const label of Object.values(DISCOVERY_FIELD_LABELS)) assert.ok(html.includes(`>${label}</span>`));
    assert.doesNotMatch(html, />Name<|Owner name \(contact only\)/);
    assert.match(html, /does not approve ownership/);
  }
  const html = render(discovery);
  assert.match(html, />Property Name<\/span><input[^>]*value="Example Hotel"/);
  assert.match(html, />Detail<\/span><input[^>]*value="Original business text"/);
  assert.match(html, />Owner Name<\/span><input[^>]*value="Example Contact"/);
  assert.match(html, />Business Details<\/span><textarea[^>]*>Separate long description/);
  assert.doesNotMatch(html, /value="Approved Person"/);
  assert.deepEqual(discovery, before);
  assert.ok(html.includes(TRAIL_ROUTE_LABEL));
  assert.match(html, /Route A/);
  assert.match(html, /Route B.*inactive, existing assignment/);
  assert.equal((html.match(/checked=""/g) ?? []).length, 2);
  assert.match(html, /Select up to 20 routes/);
  assert.match(html, /Area stays separate/);
});

test("confirmation and history labels match table titles while updates keep original field targets", () => {
  const facts = (["propertyName", "name", "ownerContactName", "details"] as const).map((field) => ({ field, value: `Updated ${field}`, evidence: `Updated ${field}`, timestamp: null, confidence: "HIGH" as const }));
  const changes = planCallChanges({ ...discovery, phoneContacts: null }, facts, facts.map(({ field }) => ({ field, action: "APPLY" })));
  assert.deepEqual(changes.map(({ field }) => field), ["propertyName", "name", "ownerContactName", "details"]);
  const html = renderToStaticMarkup(<ChangeTable changes={changes} />);
  for (const { field } of facts) assert.ok(html.includes(DISCOVERY_FIELD_LABELS[field]));
  assert.equal(discovery.ownerName, "Approved Person");
});

test("Discovery ID renders as a full-width copyable code value with accessible feedback", () => {
  const html = renderToStaticMarkup(<DiscoveryIdValue value={discovery.sourceDiscoveryId} />);
  assert.match(html, /class="sm:col-span-2"/);
  assert.match(html, />Discovery ID<\/dt>/);
  assert.match(html, /<code[^>]*font-mono[^>]*break-all|<code[^>]*break-all[^>]*font-mono/);
  assert.match(html, /6bb50297-395e-4d55-b818-9890a67e2c69/);
  assert.match(html, /aria-label="Copy Discovery ID"/);
  assert.match(html, />Copy<\/button>/);
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /role="status"/);

  const empty = renderToStaticMarkup(<DiscoveryIdValue value={null} />);
  assert.match(empty, /<code[^>]*>—<\/code>/);
  assert.doesNotMatch(empty, /<button/);

  const source = readFileSync(new URL("./discovery-detail.tsx", import.meta.url), "utf8");
  assert.match(source, /navigator\.clipboard\.writeText\(value\)/);
  assert.match(source, /Discovery ID copied\./);
  assert.match(source, /Unable to copy Discovery ID\. Try again\./);
});

test("list, detail, Call info and extraction guidance consume the shared titles", () => {
  for (const filename of ["discovery-management.tsx", "discovery-detail.tsx", "discovery-call-info.tsx", "groq-extraction-panel.tsx"]) {
    const source = readFileSync(new URL(`./${filename}`, import.meta.url), "utf8");
    assert.match(source, /DISCOVERY_FIELD_LABELS\.ownerContactName/);
    assert.doesNotMatch(source, /Owner name \(contact only\)/);
  }
  const detail = readFileSync(new URL("./discovery-detail.tsx", import.meta.url), "utf8");
  assert.match(detail, /label=\{DISCOVERY_FIELD_LABELS\.name\} value=\{discovery\.name\}/);
  assert.match(detail, /<DiscoveryIdValue value=\{discovery\.sourceDiscoveryId\} \/>/);
  assert.match(detail, /label="Approved Owner Name" value=\{discovery\.ownerName\}/);
});
