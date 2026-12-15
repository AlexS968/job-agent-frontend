# UI-3C Skills assessment editor

Branch `codex/frontend-skills-assessment-editor` starts at frontend main
`5141c8b09f5449107e1c38a4cc17530e838c96fd`. The read-only backend reference
was `dbeee47e7ca0d13724c55c132c6943fd27683a95` (page handler and Skills
migrations). The released app.js and its presentation tests provide the
behavioral reference. This uncommitted Foundation candidate remains
ineligible for production.

## Behavior and ownership

- The shell supplies the editor with the existing runtime and UI-3B authority
  fence. Inventory and repeated demand open a row immediately below the skill.
  The editor reads the selected profile's assessment, classification,
  dictionary version and v2 revision. List navigation and reload are locked
  while the editor is open. Cancel closes without changing the owner slot.
  Leaving the screen ends the draft. Only sealed requests survive navigation.
- Numeric skills support levels 0 through 4 and unassessed. Language uses
  none, A1 through C2 and native. Certificates distinguish unknown, held and
  not held, with optional expiry. Education keeps type, academic level and
  field separate. The 160-character bound counts Unicode code points.
  Legacy values are hints. Ordinary assessments record self as the source.
  Inactive skills and identities requiring explicit remap are read-only.
- A classification-only change sends skills_v2_classify. Assessment writes
  use skills_v2_assess. Both carry the assessment read's revision and
  dictionary version. The editor reserves through pending.reserveSkills
  before api.submit. The shared slot protects existing overrides and other
  writes. Only matched receipts confirm a save. UI-3B owns explicit recovery
  and discard. Confirmation closes the editor and refreshes the same list.
  Refresh errors have separate status. Focus returns to Edit or the result
  status if the row is unavailable.
- History is an explicit protected read. It follows actual nextOffset values,
  checks page sizes and revision duplicates, preserves original remap IDs,
  dates, facts, evidence and classification events, and reports the existing
  offset ceiling. No history snapshot token is supplied by the API.
- Runtime links use the issuing profile and a protected card read keyed by
  vacancy, source and expected calculation. The check includes source revision,
  current calculation, dictionary, write revision and an unassessed matching
  alternative. It runs on open and again before reservation. Telegram context validation is described below.
- Linked visits follow returned inventory pages within the existing API range
  and leave the ordinary Skills bookmark alone. The shell retains a
  session/profile-scoped vacancy selection and page for return. Vacancies
  reloads the list through the existing comparison coordinator. Focus targets
  the originating card when present or the list status if ranking or
  membership changed. Comparison freshness remains server-authoritative.

## Original verification before review

Node 24.10.0, installed from the existing npm cache. All commands below
returned zero on the first attempt. Before/after code manifests matched.
This handoff was added after the run.

| Command | Result |
| --- | --- |
| npm ci --ignore-scripts --offline | Pass |
| npm run typecheck | Pass |
| npm run test:skills-editor | 15/15 |
| npm run test:skills-browse | 16/16 |
| npm run test:skills-recovery | 41/41 |
| npm run test:comparison | 58/58 |
| npm run test:vacancies | 13/13 |
| npm test | 385/385, zero skipped, includes focused suites |
| npm run build | Pass |
| npm run check:artifact | Pass, index.html, .vite/manifest.json, one JS and one CSS |
| git diff --check | Pass |

New tests exercise production read/write paths with synthetic transport,
retention before POST, canonical requests, stale revisions, duplicate
submission, authority loss, UI-3B replay, linked drafts and static React
rendering. The UI-3A renderer loader includes the editor and checks the
updated zero intent message. Static rendering does not exercise mounted
effects or keyboard events.

## Remaining gates

UI-3D owns migration confirmation, remapping, activation and priorities.
UI-3E owns export. UI-5 must verify connected browser and database behavior,
including shortened inventory and history pages, linked navigation and return
after ranking changes, focus, cancellation, stale completions, D7 replay and
post-confirmation refresh failure. Live OAuth, external network, database,
cloud and browser checks were outside this increment. Independent review,
PR CI and remote Sonar remain outstanding.

## Review corrections F1–F7

- F1. A Telegram link with skillVacancy, skillSource and skillContext uses
  the protected Skills card for the exact vacancy, source and concrete
  profile. Check the original source revision before offering the form and
  again before reservation. Reject ALL, malformed identities, context changes
  and conflicting response identifiers. A CURRENT card supplies the matching
  top-level sourceRevision. The backend omits that field on PENDING cards.
  A contextual link therefore cannot open a draft or reserve a write until
  comparison refresh supplies the matching revision. A nested revision in
  skillsExclusion cannot establish the required context.
  This legacy path sends no expected calculation ID. Plain and partial
  links retain ordinary assessment behavior. Runtime links retain the
  stricter current-calculation and alternative checks.
- F2. The session-scoped Skills bookmark remembers consumed query strings
  in memory. A mounted linked visit consumes its URL once. Revisits can
  restore the last ordinary position without locating the skill again.
  Other URLs and new session generations can open a fresh visit.
- F3. A previous assessment prevents automatic zero prefill. The form
  explains why and leaves the previous assessment visible.
- F4. Retry assessment repeats the protected read with the same link.
  Cancellation, supersession, authority and navigation checks still apply.
  Retry of a read has no write side effects.
- F5. Confirmed Save explains that comparisons can remain pending or stale
  until the next successful evening batch.
- F6. Return focus searches only inside the results container. A missing
  card falls back to the list status. Recovery cards are outside that search.
- F7. Added synthetic transport and React regressions for Telegram links,
  stale context at Save, interrupted reads, session revisits, legacy hints,
  later comparison alternatives and short inventory pages.

All focused commands passed on their first attempt with exit 0.
The source manifests before and after execution matched. This handoff is
the only subsequent change.

| Command | Result |
| --- | --- |
| npm run typecheck | Pass |
| npm run test:skills-editor | 22/22 |
| npm run test:skills-browse | 16/16 |
| npm run test:skills-recovery | 41/41 |
| npm run test:vacancies | 13/13 |
| npm run test:comparison | 58/58 |
| git diff --check | Pass |

Total 150 passed, zero skipped. D7 shared-slot and N3 reconciliation
regressions passed. The previous 385-test run, build and artifact evidence
belong to the pre-correction tree. PR CI owns the final full suite, build,
artifact and Sonar. UI-5 must exercise mounted Retry, link consumption,
navigation, focus with duplicate recovery cards and connected behavior.
UI-3D retains migration provenance. UI-3E retains export.
