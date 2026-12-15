# UI-2A — React Vacancies browsing

Frontend base: `9c6ea5c2ab37de4e18a9d9e5645023a07826e93f` (local main and
origin/main agreed before branching). Branch: `codex/frontend-vacancies-browse`.
Worktree: `/Users/alex/.codex/worktrees/frontend-vacancies-browse/job-agent-frontend`.
Read-only backend reference: `dbeee47e7ca0d13724c55c132c6943fd27683a95`.
Reviewed the imported renderer and tests at the merged UI-1 frontend base.
The frontend shared validator/session ownership from UI-1 remains in effect.

The authenticated shell passes the current DE/AT profile, the shared protected
read transport and the existing guarded storage adapter to Vacancies. The
session-generation/owner/route key protects the outlet. The profile key
protects list state while retaining filter choices. The feature uses the
existing CSS, keeps data and request state local, and leaves pending writes
under the existing UI-1 ownership. The other routes retain their UI-1 outlets.

- `selection.ts`: Current, Historical archive and My decisions. Collection
  changes restore released defaults and the stored sort. Choices include
  Skills list, owner decision, list status, source, sort, publication evidence
  and inclusive UTC date bounds, reviewed state, availability, advertised
  geography and arrangement. Chips and Reset apply to that selection;
  unknown publication clears/disables the bounds. Profile, collection, filters
  and sort restart pagination. `job-agent-vacancy-sort` remains best effort.
- `api.ts`: GET-only URL and response contracts. Validate profile, offset,
  continuation, card identities, selected-list totals and server Skills
  counts. Request 20 rows and navigate using actual returned nextOffset and
  visited offsets. Further-page reads may retain the prior valid cards, with
  their Details reads suspended during the transition. Empty results,
  pageLimitReached, malformed responses, HTTP errors and retry are distinct.
- `Vacancies.tsx`: accessible controls and result states, shared recovery
  indicator in the shell, pagination focus, actionable acquisition warnings
  and consecutive server-order groups. Chronological views stay chronological.
- `VacancyCard.tsx` and `presentation.ts`: safe HTTPS links, owner decision
  and reasons, source/location/work arrangement, pay and evidence, dates,
  work-country and availability notes, acquisition warnings, comparison
  summaries, and read-only Details. Explicit zero and unavailable/unknown
  comparisons remain distinct. The browser does not calculate eligibility or
  sort cards by score. Mandatory Skills evidence uses the current server
  decision and a decimal string calculation ID.
- Details performs the released exact vacancy read and, where available,
  Skills evidence read bound to the card identity. Updated evidence is labelled.
  Changed context refreshes the exact card before reopening its evidence.
  A failed read is visible and retryable. Each active read has an AbortSignal
  and a completion guard that rejects late results even if cancellation loses
  the race. Collapsed Details and obsolete selections dispose their reads.

## Released behavior and verification map

| Released reference | New coverage | Remaining acceptance |
| --- | --- | --- |
| Legacy controls and list loading in app.js, presentation list/selector assertions | Real search parameters, all three cohort defaults, two profiles, filter values and dates, storage fallback and React filter markup | Actual clicks, responsive disclosure and focus in Chromium |
| Legacy list offsets, selected totals and Skills counts | Variable-length pages, visited offsets and bound, empty/malformed pages, independent Skills selector and evaluation status, server partition preserved | Connected backend lists and load/fail/retry UI journeys |
| Presentation card, salary, date, exclusion and Details assertions | Real React static rendering for decision, safe links, escaped text, non-comparable pay, explicit zero, read-only blocker evidence, changed identity | Full comparison/date fixture matrix in the browser; this increment covers read-only mandatory evidence |
| Session app stale responses, Details refresh recovery | Real shared runtime profile-change race, guarded completion for late success/error, exact-card refresh and abort/error/retry paths | Mounted rapid filter, page, logout/account, route and nested Details lifecycle under StrictMode |
| Existing UI-1 session, transport, write recovery and storage tests | Existing suites preserved; shared protected read test asserts retained bytes and no mutation | UI-2B owns decision entry/history/recovery; UI-2C owns detailed interactive Skills Match, overrides and assessment navigation |

No new dependencies. Node 24.10.0, npm 11.6.0. The first offline install passed.
The first focused run was 9/10: the legacy UI-1 context uses useSyncExternalStore
without an SSR snapshot. Pass the shell's services to the actual Vacancies
component and render that in Node. The next verification passed. A final source
review restored responsive filter behaviour and scoped toggle handling to the
correct Details element. The last sequence covered all final executable edits.

| Check | Result |
| --- | --- |
| `npm ci --ignore-scripts --offline` | 0, cached installation (initial attempt) |
| `npm run typecheck` | 0 |
| `npm run test:vacancies` | 0, 10 passed |
| `npm test` | 0, 217 passed (110 imported, 16 foundation, 15 released parity, 66 UI-1 shared, 10 UI-2A); no failures, cancellations or skips |
| `npm run build` | 0 |
| `npm run check:artifact` | 0, index.html, .vite/manifest.json, assets/index-CigVmGwh.js and assets/index-CNwlt4YZ.css |
| `git diff --check` | 0 |

Evidence: `/private/tmp/ui2a-stage/evidence/`. The `first`, `final` and
`responsive-final` folders preserve exact commands, logs and before/after
hashes. Only this handoff was added after the last run. The existing Node
warning for native TypeScript module detection remains.

Review API shape, offsets, detail/exclusion context validation, lifecycle keys
and responsive browser gaps. Independent review has not started. No live
browser, OAuth, PostgreSQL, product provider or remote Sonar run was performed.
The legacy test suite documents the released behavior, while React static
rendering and synthetic transport tests provide partial migration evidence.
UI-5 owns connected browser acceptance. The artifact remains Foundation stage
and production-ineligible.

## Independent review follow-up: F1 and F2

F1: `startRead` suppresses completion only after disposal or cancellation of
its own signal. An active read interrupted by the shared recovery slot gets
an explicit, retryable message through the existing Details error state.
The real UI-1 transport test starts vacancy A in DATABASE_RESUMING, opens
vacancy B, verifies that A is interrupted while its own signal is live and
that B receives its own evidence, then retries A explicitly and verifies A's
evidence. The request trace contains one evidence attempt per user action.
Local cancellation and obsolete completion tests still pass. The released
read-recovery helper and its shared slot ownership were preserved.

F2: the date input lets the browser hold incomplete edits locally. Only a
valid, changed native change event commits the value, including a cleared
date. The existing inclusive UTC bounds and reversed-range read guard
apply to committed selection. Reset, collection and profile transitions
replace the date controls; UNKNOWN clears and disables the bounds. Replaced
controls remove their listener. Synthetic EventTarget tests exercise
intermediate input, commit, repeated commit, clearing, teardown, UNKNOWN
and the committed range guard. UI-5 must exercise native picker and keyboard
date entry, clearing and focus in Chromium. It must observe the actual GET
requests and confirm that incomplete entry, reset, scope changes and
leaving the screen do not cause intermediate or late reads.

Accepted UI-2C follow-ups:

- F3: compare inventoryRevision and dictionaryVersion as well as calculation
  identity before merging evidence continuation pages.
- F4: keep already loaded evidence visible during continuation or retry
  while its context remains valid.

Verification on the final executable source: `npm run typecheck`,
`npm run test:vacancies` (13 passed), `npm test` (220 passed: 110 + 16 + 15 +
66 + 13, with zero failures, cancellations or skips), `npm run build`,
`npm run check:artifact` and `git diff --check` each exited 0 on the first
run. The artifact has index.html, .vite/manifest.json, assets/index-CWFidfIj.js
and assets/index-CNwlt4YZ.css. Installed dependencies were reused. Full
logs, commands, source hashes and the follow-up diff are in
`/private/tmp/ui2a-followup/evidence/`. The prior 217-test evidence is
preserved separately. Only this handoff append followed the final run.
Local results cover synthetic transport and event dispatch. Browser,
connected backend and remote Sonar acceptance remain outstanding.
