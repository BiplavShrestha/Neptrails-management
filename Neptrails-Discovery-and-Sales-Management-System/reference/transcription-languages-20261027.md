# English and Nepali transcription — 2026-10-27

## Outcome

New Groq transcription requests accept only Nepali (`ne`) or English (`en`).
The old Auto-detect option omitted the provider language parameter, so its
"Nepali / English mixed" label did not restrict detection to those languages.
The server now always sends the user's selected input language. Groq documents
this parameter as the language of the input audio, separate from its translation
endpoint: [Groq speech-to-text documentation](https://console.groq.com/docs/speech-to-text).

Nepali is the default for new recordings and old auto attempts; an existing
explicit English choice is retained when opening a recording. For mixed speech,
the user chooses the main spoken language. New requests reject auto, Bengali,
missing languages and unsupported codes before provider I/O. When a response
reports a different language, the attempt fails with LANGUAGE_MISMATCH, without
saving its text, automatically retrying or using a paid fallback.

Existing auto drafts do not block a manually confirmed retry in Nepali/English.
Same-language unaccepted drafts are still reused to prevent duplicate requests.
Existing recordings, drafts, reviewed transcripts, Discovery values and audit
history are not rewritten or deleted. Human review and separate confirmation
remain required before saving a transcript or applying extracted values.

## Files created

- `reference/transcription-languages-20261027.md` (this report).

## Files modified for this task

- `src/lib/contact-call-contract.ts`
- `src/components/discovery/contact-calls.tsx`
- `src/components/discovery/groq-transcription-panel.tsx`
- `src/server/calls/groq-transcription.ts`
- `src/server/calls/transcribe-call.ts`
- `src/server/calls/groq-transcription.test.ts`
- `src/components/discovery/contact-calls.test.tsx`
- `scripts/test-groq-calls.ts`
- `scripts/test-contact-calls.ts`
- `scripts/test-call-deletion.ts`
- `API.md`
- `UI.md`
- `PRODUCT.md`
- `IMPLEMENTATION.md`
- `reference/groq-free-transcription-20261013.md`

Pre-existing status workflow/question-browser edits were preserved.

## Commands and checks

- `node --import tsx --test src/server/calls/contact-calls.test.ts src/server/calls/groq-transcription.test.ts src/server/calls/groq-extraction.test.ts src/components/discovery/contact-calls.test.tsx` — 46 passed, 0 failed. Provider requests were mocked; no real audio was sent.
- `npx tsc --noEmit` — passed.
- `git diff --check` — passed.
- `npx eslint src/lib/contact-call-contract.ts src/components/discovery/groq-transcription-panel.tsx src/server/calls/groq-transcription.ts src/server/calls/transcribe-call.ts src/server/calls/groq-transcription.test.ts src/components/discovery/contact-calls.test.tsx scripts/test-groq-calls.ts` — passed.
- `git status --short`, `git diff --stat`, targeted `git diff`, `rg`, `sed`, `cat` and `tail` — repository/source/documentation and dev-log inspection.
- `docker compose ps --status running` — blocked by sandbox Docker socket permissions. The database integration harness was updated, but not executed this turn.
- `lsof -nP -iTCP:3001 -sTCP:LISTEN` and `lsof -a -p 67266 -d cwd,1,2` — confirmed the existing local server points to this workspace.
- `curl --max-time 15 --silent --show-error --output /dev/null --write-out 'HTTP %{http_code}\n' http://localhost:3001/login` — sandbox connection failed; approved outside-sandbox retry returned HTTP 200.
- Browser visual check attempted on the existing localhost:3001 Call info tab. After navigation/reload, the browser tool did not expose the page body and returned a blank screenshot. A signed-in visual check was not completed; rendered component assertions passed instead. No transcription was submitted through the browser.

## Prisma

No schema changes or migration required. Existing requestedLanguage/errorCode
fields are strings. Prisma format/validate and migrations were not run.

## Assumptions and warnings

- "English and Nepali option only" refers to the spoken/input language for
  transcription, not a new translation feature. Manual transcript metadata and
  old stored language values remain compatible.
- Nepali is the default; English is explicitly selectable.
- The response guard checks provider language metadata, not the script of every
  word. Recognition quality still needs review against actual audio.
- No live Groq quality, quota or account-plan check was performed. Existing Free
  Plan attestation, limits, consent and authorization safeguards remain in place.

## Next small task

Refresh Call info, select Nepali for the affected recording, confirm external
processing, and transcribe again. Review the draft against the audio before
saving a corrected transcript revision. Repeat with one short English recording.
