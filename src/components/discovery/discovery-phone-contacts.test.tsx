import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyPhoneContacts, ACTIVE_PHONE_CONTACT_SLOTS } from "@/lib/discovery-phone-contacts";
import { PhoneContactsTable } from "./discovery-call-info";
import { DiscoveryCallWorkflow } from "./discovery-call-workflow";

test("phone table provides four columns, six active contact rows and accessible number/info edit fields", () => {
  const html = renderToStaticMarkup(<PhoneContactsTable contacts={emptyPhoneContacts()} onChange={() => {}} />);
  assert.equal((html.match(/scope="col"/g) ?? []).length, 4);
  assert.equal((html.match(/scope="row"/g) ?? []).length, 6);
  assert.doesNotMatch(html, /Other 3|Other 4|previously Third|previously Fourth|Previously saved additional/);
  for (const { label } of ACTIVE_PHONE_CONTACT_SLOTS) {
    assert.ok(html.includes(`aria-label="${label} number"`));
    assert.ok(html.includes(`aria-label="${label} info"`));
  }
});

test("retired rows are absent unless saved data needs preserving; move destinations stay active", () => {
  const contacts = emptyPhoneContacts();
  contacts.third = { ...contacts.third, number: "333333", info: "Original Info", whatsapp: true };
  const before = structuredClone(contacts);
  const html = renderToStaticMarkup(<PhoneContactsTable contacts={contacts} onChange={() => {}} />);
  assert.match(html, /Previously saved additional contacts \(1\)/);
  assert.match(html, /333333/); assert.match(html, /Original Info/);
  assert.doesNotMatch(html, /<option[^>]*value="(?:third|fourth)"|<details open/);
  assert.doesNotMatch(html, /Other 4/);
  assert.deepEqual(contacts, before);
});

test("read-only phone table renders escaped values with no editable controls", () => {
  const contacts = emptyPhoneContacts();
  contacts.primary = { ...contacts.primary, number: "+977 10001", info: "<script>unsafe()</script>" };
  const html = renderToStaticMarkup(<PhoneContactsTable contacts={contacts} />);
  assert.match(html, /\+977 10001/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<input|<textarea/);
});

test("Call info groups Current Status, Contact Logs and Follow-Up Tasks in order", () => {
  const html = renderToStaticMarkup(<DiscoveryCallWorkflow discoveryId="hotel" currentStatus="VERIFICATION_CONTACT" permissions={["CONTACT_VIEW", "TASK_VIEW"]} onStatusChanged={() => {}} />);
  const headings = [...html.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((match) => match[1]);
  assert.deepEqual(headings, ["Current Status", "Contact Logs", "Follow-Up Tasks"]);
  assert.match(html, /Phase 1 — Verification &amp; Contact/);
  assert.match(html, /Questions to ask/);
  assert.match(html, /id="call-workflow"/);
  assert.doesNotMatch(html, /Internal Notes|Sources|Change Status|Add Contact|Create Task/);
});

test("moved workflow sections retain independent view and action permissions", () => {
  const render = (permissions: string[]) => renderToStaticMarkup(<DiscoveryCallWorkflow discoveryId="hotel" currentStatus="CONTACTED" permissions={permissions} onStatusChanged={() => {}} />);
  assert.doesNotMatch(render([]), /Contact Logs|Follow-Up Tasks|Change Status/);
  assert.match(render(["TASK_VIEW"]), /Follow-Up Tasks/);
  assert.doesNotMatch(render(["TASK_VIEW"]), /Contact Logs|Create Task/);
  assert.match(render(["CONTACT_VIEW"]), /Contact Logs/);
  assert.doesNotMatch(render(["CONTACT_VIEW"]), /Follow-Up Tasks|Add Contact/);
  const editable = render(["DISCOVERY_STATUS_CHANGE", "CONTACT_VIEW", "CONTACT_CREATE", "TASK_VIEW", "TASK_CREATE"]);
  for (const label of ["Change Status", "Add Contact", "Create Task"]) assert.ok(editable.includes(label));
  assert.doesNotMatch(render(["CONTACT_CREATE", "TASK_CREATE"]), /Add Contact|Create Task/);
});

test("workflow composition moves to Call info while Sources and Internal Notes remain on details", () => {
  const detail = readFileSync(new URL("./discovery-detail.tsx", import.meta.url), "utf8");
  const callInfo = readFileSync(new URL("./discovery-call-info.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(detail, /<DiscoveryStatusWorkflow|<ContactLogs|<DiscoveryTasks/);
  assert.match(detail, /<DiscoveryNotes/);
  assert.match(detail, /<DiscoverySources/);
  assert.match(callInfo, /<DiscoveryCallWorkflow/);
  assert.doesNotMatch(callInfo, /<DiscoveryNotes|<DiscoverySources/);
  assert.ok(callInfo.indexOf("<ContactCalls") < callInfo.indexOf("<DiscoveryCallWorkflow"));
  // Refresh saved contacts without remounting workflow dialogs or dropping drafts.
  assert.doesNotMatch(callInfo, /setSaved\(null\)|key=\{reload\}/);
  const workflow = readFileSync(new URL("./discovery-call-workflow.tsx", import.meta.url), "utf8");
  assert.equal((workflow.match(/refreshKey=\{refreshKey\}/g) ?? []).length, 2);
  assert.doesNotMatch(workflow, /key=\{refreshKey\}/);
});
