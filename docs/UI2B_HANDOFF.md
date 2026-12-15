# UI-2B — vacancy decisions, history and recovery

Frontend base: `7fa4690e47e652d9d40c87c4c55651caccf400d5` (clean local main
and origin/main). Branch: `codex/frontend-vacancy-decisions`. Worktree:
`/Users/alex/.codex/worktrees/frontend-vacancy-decisions/job-agent-frontend`.
Read-only backend reference: `dbeee47e7ca0d13724c55c132c6943fd27683a95`.
POST validation, request-ID replay, 409 responses, exact vacancy lookup and
history pagination were checked against that revision's handler and SQL.

## Ownership and behavior

App scopes one coordinator to the active authority, route and concrete profile.
A list card and a recovery card share the same operation state. Retained
identity and bytes come from the UI-1 pending adapter. Only existing UI-1
transport submits or confirms a write. The coordinator locks each vacancy
during submission and reads the adapter again before consequential actions.
The current validated feedbackEnabled flag is required for writes. History
and protected recovery reads use the existing transport when writes are off.

The shared released validator exposes the authoritative ordered reason sets
and canonicalization. Interested uses scalar null, Not a fit uses one scalar
reason, and Needs clarification uses a canonical nonempty array. Previously
retained scalar or array requests keep their exact bytes and UUID. Save against
a newly discovered lease requires an explicit Retry click. Cancel changes only
an editable draft. Acknowledgment comes from the existing transport's verified
receipt and current-lease removal. The backend receipt is bound to the POST by
the server's request-ID lookup and does not echo the UUID.

The recovery panel uses listDecisions for the active profile and exact lookup
by profile, source=ALL, status=ALL, vacancyId and limit=1. It checks the original
lease again after the read and uses the same vacancy presentation as the list.
The panel is independent of ordinary-list failures. History explicitly loads
from history=decisions. It verifies descending IDs and uses nextBefore from
the server. The first page replaces the prior history. Further pages append
only after validation. External cancellation is retryable using UI-2A startRead.

Confirmed decisions update both representations and invalidate the affected
history. My decisions, reviewed/owner-filtered lists and ranked Current lists
read authoritative results again from the first page. A refresh error is separate from the
confirmed save. Recovery retirement binds to the same rejected request and
the refreshed context, including a recheck immediately before removing the
local record. List grouping, exclusions and ranking remain server owned.

| State | Transition |
| --- | --- |
| Editable draft | Choose a supported decision and its reasons or cancel. |
| Retained | Save validates and reserves one new request before POST. An existing request must be reviewed before Retry. |
| Submitting | One explicit action uses the saved bytes. Concurrent actions for the vacancy are blocked. |
| Confirmed | UI-1 validates the receipt and clears the matching lease. The coordinator projects the verified decision into the current view. |
| Unconfirmed | Retain the request. Retry explicitly using the original lease. |
| Rejected | An HTTP 409 for the still-current lease allows a context refresh. The lease stays on disk. |
| Refreshed for retirement | Exact read verifies the card context and same retained lease. The owner sees the current saved decision. |
| Explicitly retired | Remove that local retry record after current-authority and lease checks. Earlier server actions and history are independent of this action. |

HTTP 409 evidence lives in the current screen coordinator. Reload preserves the
request and discards the in-memory retirement authorization. A later retirement
requires a new confirmed 409 and authoritative refresh. A transport/receipt
failure other than a confirmed 409 cannot authorize retirement.

## Verification

Node 24.10.0 and npm 11.6.0. The original 220 test results remain represented
in the complete suite. UI-2B adds 35 Node-reported cases including subtests.
The synthetic write fixture models a committed request with a lost response,
then proves an exact replay sent twice yields one logical simulated event. This
is frontend transport evidence with a synthetic server, separate from database
idempotency acceptance. Tests also cover duplicate controls, disabled writes,
receipt mismatch, profile/logout/replacement races, scoped recovery, rejection
and retirement, storage failures, history pagination and supersession, and
save confirmation when subsequent list refresh fails.

| Command | Result |
| --- | --- |
| `npm ci --ignore-scripts --offline` | 0, cached installation in the first sequence |
| `npm run typecheck` | 0 on final source |
| `npm run test:decisions` | 0, 35 passed |
| `npm test` | 0, 255 passed (110 + 16 + 15 + 66 + 13 + 35), zero failures, cancellations or skips |
| `npm run build` | 0 |
| `npm run check:artifact` | 0, index.html, .vite/manifest.json, assets/index-BH-NhhN4.js, assets/index-CNwlt4YZ.css |
| `git diff --check` | 0 |

The first sequence stopped at TypeScript TS6133 for an unused local copy of
the retention message. Removing it preserved the UI-1 adapter's wording.
The next sequence passed. Source inspection then established that Current
DEFAULT and SKILL_MATCH order also depend on owner decisions. Added that
refresh trigger and a regression before the final passing sequence.
See `/private/tmp/ui2b-stage/evidence/` for exact commands, full logs, source
manifests, receipt and complete uncommitted diff. Only this handoff followed
the last executable-source verification.

React static rendering covers visible decision, disabled/history and pending
presentation. Mounted Save/Cancel and recovery interaction, focus and actual
browser navigation, cross-owner OAuth replacement, real PostgreSQL replay and
history parity, and production configuration are UI-5 checks. F3 continuation
inventory/dictionary identity and F4 retaining visible Skills evidence remain
UI-2C. Remote Sonar and connected compatibility remain to be verified. Unsafe numeric history IDs
are rejected instead of advancing with an imprecise JavaScript cursor. The
artifact remains Foundation stage and production-ineligible.
