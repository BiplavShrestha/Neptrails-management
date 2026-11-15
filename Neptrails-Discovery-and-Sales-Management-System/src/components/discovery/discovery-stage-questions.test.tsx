import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { StageQuestionList } from "./discovery-stage-questions";
import { DiscoveryStatusWorkflow } from "./discovery-status-workflow";

test("status section shows only current stage and shared guide, without the history list", () => {
  const html = renderToStaticMarkup(<DiscoveryStatusWorkflow discoveryId="hotel" currentStatus="VERIFICATION_CONTACT" canChangeStatus={false} onStatusChanged={() => {}} />);
  assert.match(html, /Current Status/); assert.match(html, /Verification &amp; Contact/);
  assert.match(html, /Questions to ask/); assert.match(html, /shared call guide/);
  assert.doesNotMatch(html, /Status History|Append-only history|Change Status|<textarea|<input/);
});

test("read-only questions are numbered, escaped and have no answer or editing inputs", () => {
  const html = renderToStaticMarkup(<StageQuestionList questions={[{ id: "question", text: "<script>alert('test')</script>" }]} />);
  assert.match(html, /<ol/); assert.match(html, /1\./); assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<input|<textarea|<button/);
});

test("editors receive distinctly labeled edit/delete controls and empty guides have an empty state", () => {
  const html = renderToStaticMarkup(<StageQuestionList questions={[{ id: "question", text: "When can we call?" }]} onEdit={() => {}} onDelete={() => {}} />);
  assert.match(html, /aria-label="Edit question 1"/); assert.match(html, /aria-label="Delete question 1"/);
  assert.match(renderToStaticMarkup(<StageQuestionList questions={[]} />), /No questions for this stage yet/);
});
