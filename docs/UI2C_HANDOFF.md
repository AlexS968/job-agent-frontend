# UI-2C — Skills comparison, corrections and assessment links

Frontend base: `bc5ed5c033be0e56bb3e7bd43e565a3ba9915049`. Local main and
origin/main agreed before branching. Branch: `codex/frontend-vacancy-skills-match`.
Worktree:
`/Users/alex/.codex/worktrees/frontend-vacancy-skills-match/job-agent-frontend`.
Read-only backend reference: `dbeee47e7ca0d13724c55c132c6943fd27683a95`.
The Skills card handler, the V52 legacy projection, V57 request shape, and
V58/V59 freshness and exclusion contracts were checked from that revision.

## Comparison and snapshots

Vacancy Cards reuse the protected exact lookup and card endpoint. The same
Skills card reader handles Details and correction preflight. It checks the
returned scope, action, offset and expected calculation ID when sent. A v2 ID
stays a decimal string. The legacy comparison's opaque hash stays an identity
for snapshot checks and is never sent as expectedCalculationId. The feature
uses actual nextOffset, honors the server's 1024-position bound and preserves
the returned rows at the limit.

React renders current legacy AND/OR groups, provenance, coverage/constraints,
parent and display-only/negated rows, plus v2 requirement importance,
alternatives, group eligibility and point contributions, assessment facts
including zero, floors, targets and provenance, uncertainty and quotes.
Existing non-current summaries and server-owned ranking, exclusion and counts
remain in use. Quotes and notes are rendered as text. Matching and eligibility
remain backend decisions.

F3: capture the profile, vacancy, source, applicable source revision,
calculation identity, inventory revision, dictionary version and formula of
the original current page. Reject changed versions, missing current context,
malformed responses and updated reason context during continuation. Drop the
old "current" claim and show Refresh comparison. Exact lookup handles source
changes. A valid legacy payload may omit source revision. Current v2 needs it.

F4: show validated evidence during continuation and after transient read
failure. Retry the same continuation and append only when the cursor and
snapshot still match. Hide evidence after identity mismatch, denied access
or invalidation. Local disposal cancels silently. A superseded active read
uses UI-2A's retryable error path. Each alternative retains the evidence
position for preflight, independent of presentation order.

## Requirements and D7

The override coordinator is scoped to the current session authority and
shared by list and decision recovery cards. It permits one preparation at a
time. Before a new override it verifies writes are enabled and the shared
Skills slot is empty. Preflight rereads the actual alternative's position,
checks current calculation, source, versions and alternative membership,
then takes the authoritative writeRevision. Recheck authority, navigation,
open Details, cancellation and pending slot before reservation. UI changes
cannot substitute inventoryRevision for writeRevision.

The request is skills_v2_override with a v4 request UUID, concrete profile,
expectedRevision, and the vacancyId, sourceId, decimal identity,
sourceRevision, alternative UUID, target and importance payload. Unchanged
fields are null. Target 1–4 changes the score target only. The backend
performs permission checks and evaluates any requested change to importance.
Reserve through the UI-1 shared Skills slot before a single explicit POST.
The existing transport checks the complete request and saved revision in
the receipt before clearing the lease. Uncertain replies preserve the
original UUID, revision and canonical bytes for Skills-side recovery.

Immediately after reservation the coordinator masks current evidence for
that vacancy/source across its representations and profiles. An affected
in-flight read cannot repaint evidence after the mark changes. A protected
refresh can show authoritative non-current state or accept a replacement
calculation. A refreshed old identity is not evidence that recalculation
has finished. An unresolved retained override restores its scoped mark when
the coordinator is recreated. No scheduled refresh or POST retry is triggered
by rendering. The user sees separate saved, unconfirmed and pending messages.
Decision drafts and their storage/reconciliation remain separate.

D7 fixtures exercise assessment-blocks-override, retained override blocking
an assessment, exact replay through UI-1 after runtime recreation and the
independent vacancy decision key. The released UI-1 tests cover owner-bound
lookup/discard. The actual Skills-side resolution UI remains UI-3, including
the explicit local discard step and its separate server-outcome wording.

## UI-3 integration contract

`runtime.assessment.current()` exposes a typed, in-memory AssessmentTarget on
the Skills route. It carries skillId, concrete profile, vacancyId, sourceId,
sourceRevision, decimal calculationId, optional draft=zero and returnTo with
route, profile, query and vacancyId. The Vacancies producer checks unassessed
state; explicit zero is limited to TECHNOLOGY and COMPETENCY. The Skills
placeholder acknowledges the intent and offers Return to Vacancies. It does
not render an editor. The producer uses the existing hash navigation. Existing
legacy query keys and sign-in return handling remain available. No owner,
payload or draft is added to the URL by the new producer. Authority or
navigation replacement makes the in-memory intent inaccessible.

UI-3 must read the target under the active authority, revalidate the exact
source/calculation and the current assessment, and treat zero only as an
editable draft. It must handle existing legacy query links with the same
source validation. Resolve a shared retained Skills request before allowing a
replacement. Use the existing exact-submit/discard contract. Restore the
originating route/profile and vacancy context and reread comparison after
relevant confirmed writes. Browser focus and list-position restoration remain
connected acceptance work. Navigation alone reserves nothing and sends no
write.

## Verification

Node 24.10.0, npm 11.6.0. The first run installed from cache and stopped at
typecheck for an unused import and a missing refresh anchor in a state update.
The second stopped at 33/34 focused tests because a fixture did not expose its
host. The third sequence passed after fixing the fixture and exercising
retained-mask restoration. A final audit tightened the mandatory card
envelope and added a bound regression. Final executable source passed:

| Command | Result |
| --- | --- |
| `npm ci --ignore-scripts --offline` | 0 in the initial run, no reinstall |
| `npm run typecheck` | 0 |
| `npm run test:comparison` | 0, 39 passed |
| `npm test` | 0, 294 passed (110 + 16 + 15 + 66 + 13 + 35 + 39), zero failures, cancellations or skips |
| `npm run build` | 0 |
| `npm run check:artifact` | 0, index.html, .vite/manifest.json, assets/index-Lk13kubg.js, assets/index-CNwlt4YZ.css |
| `git diff --check` | 0 |

Evidence: `/private/tmp/ui2c-stage/evidence/` preserves all runs, separate logs,
source manifests and the exact uncommitted diff. The final executable tree
matched before and after the last run. This handoff is a documentation-only
append to that evidence.

Local coverage combines real React static rendering and synthetic requests
through the real UI-1 runtime. Mounted browser events and focus, cross-screen
Skills recovery, live role enforcement and single-write verification against
PostgreSQL remain UI-5 checks. The UI-2B mounted coordinator and editor
lifecycle checks stay with UI-5. Remote Sonar and connected compatibility are
outstanding. The candidate stays Foundation-stage and production-ineligible.

## Independent review follow-up C1–C8

C1. List, exact Details and decision recovery reads capture a ticket before
starting. A response begun before or during a later mutation cannot restore
current evidence. Replace the displayed projection only after that projection's
own authoritative read. An accepted result in one profile or representation does
not bless older data in another. A confirmed override fences the old origin
calculation; the other profile uses its own post-submit V58-authoritative read
rather than the account write revision as proof of recalculation. A preflight
mismatch without a write can be cleared by a fresh list read. A later mismatch
does not remove an existing write fence. A non-current server state can be
displayed without asserting recalculation. Retire completed operation metadata
when its applicable profiles refresh, retaining the ticket fence for old cards
or reads. Source fences stay in memory for the coordinator's lifetime. The
retained operation, if any, is recovered from the shared adapter on coordinator
recreation.

C1/C5. UI-3 must discover the owner-scoped override, display its original
request context and offer explicit exact replay and local discard as appropriate.
It must explain that discard does not establish server failure and handle
permanently rejected or conflicting operations. After either resolution,
call the coordinator's reconcilePending(), or let the next beginRead()
reconcile the current shared slot. Resolution retires the matching lease
state only. Re-presenting current evidence still requires a protected read
started after reconciliation. Its current projection is independent of the
historical outcome of the retained request. A later operation's lease and
invalidation survive older completion or discard. No Vacancies discard or
retry workflow was added. The backend serializes Term.mandatoryAllowed into
the comparison alternatives and forbids promotion if any alternative lacks
mandatory evidence. The editor offers REQUIRED only when every alternative
has the boolean mandatoryAllowed=true. Preflight applies the same check to
the authoritative page before reservation. Missing, null and malformed
values cannot authorize promotion. The backend remains authoritative.

C2/C8. The production Details transition adopts the successful current
projection as its next request anchor. An UPDATED first page for M replaces a
list anchor for N; More and Retry now send the accepted M. The continuation
still compares all snapshot dimensions, including formula, dictionary and
inventory, and rejects UPDATED continuations. Compatible rows remain visible
while the request is pending or after a transient failure. The transition,
live protected reads and React presentation are exercised separately in Node.

C3. Arm the intent for the exact expected next generation before notifying
navigation subscribers. It becomes readable only in the intended Skills
route with matching profile, query and authority. Failed or replaced navigation
cannot expose it later through unrelated Back or Forward. Navigation does not
reserve or send writes.

C4. Remove private evidence on 401, 403 or SESSION_ENDED and display the
shared access-expired/denied message. Malformed evidence gets its own refresh
message. A confirmed context change continues to require a new authoritative
snapshot. Authorized transient failure retains compatible evidence.

C6/C7. Evidence remembers the original page offset, row and requirement
signature. Preflight can read offset 1024 and verify a later returned row
without using an invalid absolute offset or substituting another occurrence.
The backend keys corrections by alternative skill identity, so one correction
may affect multiple occurrences of that alternative. The correction editor
uses the shared UUID helper and a React key derived from the immutable
snapshot and position/alternative identity. Restore the legacy unmapped
NOT_ASSESSED explanation.

Final follow-up checks ran using the existing Node dependencies:
typecheck, test:comparison (49), test:vacancies (13), test:decisions (35),
npm test (304, zero skips or failures), build, check:artifact and git diff --check
all exited 0. Earlier passing runs are preserved, with subsequent repeats
covering the same-skill group, replacement lease, cross-profile write fence and
local reconciliation changes. The final artifact contains index.html,
.vite/manifest.json, assets/index-FeTbkN4T.js and assets/index-CNwlt4YZ.css.
Final before/after hashes and the exact incremental diff are under
/private/tmp/ui2c-followup/evidence/. Only this handoff append followed.
Mounted browser behavior, connected backend acceptance and Sonar remain
outstanding. UI-3 owns the rendered Skills recovery and draft consumer.

## Final targeted correction N1/N2

N1 removes the cumulative source-count gate. Existing source marks, read
tickets, retirement and lease reconciliation remain in place. The regression
confirms 65 distinct synthetic corrections with unique request UUIDs and
verifies that an old read for the first source is still fenced. The evidence
page offset ceiling remains 1024.

N2 uses the same explicit boolean predicate in the React editor and
authoritative preflight. Every alternative must return mandatoryAllowed=true
before REQUIRED can be selected and reserved. The React rendering and
transport regressions cover explicit true/false, missing, null, and malformed
values. A stale editor cannot reserve or send a REQUIRED correction when the
authoritative group no longer permits it. Optional importance and target-only
corrections retain their existing contract.

N3 remains a UI-3 dependency. Skills must discover retained overrides, present
their original context, provide exact retry and explicit local discard, explain
the limits of local retirement, and reconcile comparison marks after resolution.
Mounted browser and connected backend acceptance remain UI-5 work.

The final focused run passed typecheck, test:comparison (58 passed, zero
failures, cancellations or skips), and git diff --check. All exited 0 on the
first attempt using installed dependencies. Whitespace was also checked for
changed untracked files. The earlier complete 304-test run and one-JS/one-CSS
artifact check cover the previous reviewed revision; the full suite and build
were not repeated for N1/N2. Final CI and Sonar remain PR checks. Exact commands,
logs, hashes and incremental diff are in /private/tmp/ui2c-final/evidence/.
