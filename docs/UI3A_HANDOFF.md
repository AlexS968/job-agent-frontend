# UI-3A Skills inventory and repeated demand

Frontend base is `67f409d47b8fdf29de33b417a88401f2dcc501b1`. Local main and
origin/main agreed before branching. The branch is
`codex/frontend-skills-inventory-demand` in
`/Users/alex/.codex/worktrees/frontend-skills-inventory-demand/job-agent-frontend`.
The read-only backend reference is `dbeee47e7ca0d13724c55c132c6943fd27683a95`.
The handler and V52/V57/V58 projections establish sample deduplication,
inventory ordering, repeated-demand membership and the separate completeness
and observed-frequency fields. The older local backend main was not used as
the provider contract.

## Behavior and ownership

The authenticated Skills route loads Inventory (A–Z) or Repeated demand via
`GET /vacancies?view=skills`. It sends the concrete scope or ALL, the inventory
or demand action, offset and a limit of 20. The backend owns row membership
and order, including repeated demand from at least two distinct Interested
vacancies. ALL is one request for the distinct vacancy union. The browser
uses the returned sample and withEvidence counts independently of each row's
observed frequency and completeness. It preserves complete zero, positive
partial lower bounds and Unknown.

The Skills API module validates scope, action, offset, row identity, page
size and plausible forward continuation. It preserves optional active,
lineage, revision and matching metadata for later increments. Pagination
follows the returned offset and the stack of visited offsets. If the next
offset exceeds the inventory/demand ceiling of 1000, the current rows stay
visible and the screen announces the limit. The shared lifecycle helper used
by Skills and Vacancies aborts local disposal and publishes a recoverable
error for an active externally interrupted read. UI-1 still owns session,
navigation, authority fences and shared wake-up recovery.

Skills owns sample selection independently from the Vacancies profile. It
recognizes the existing skillProfile query or uses Germany as fallback. A
live UI-2C assessment intent supplies its originating profile and starts at
the first page. Ordinary same-authority return restores the last selector
and page position for the same query, and reloads the rows. The shell's memory
holds only the selection and visited offsets. Scope or mode changes reset
pagination. Owner or session replacement creates fresh memory. The UI-2C
target remains with the application runtime. The screen acknowledges the
target or a legacy assess link and can return to Vacancies. No query keys are
added or consumed. Zero remains an unsubmitted intent.

The read-only table uses the existing responsive styles. It shows the
server-provided classification and v2 assessment when present, preserving
numeric zero and typed language, certification and education facts.
Malformed assessments display an unavailable state. Previous proficiency and
theory/practice values retain their original labels and never promote into
v2. Matching status comes from the explicit v2Active flag. Missing metadata
is not activation evidence.

The pending notice reads the existing owner-wide Skills slot. It identifies
the operation type and scope and, for a retained override, shows its vacancy
reference where available. A visible associated row shows Save unconfirmed.
Other owners' records remain outside the adapter's lookup. Invalid or
unavailable storage is reported without blocking browsing. This screen
provides read-only visibility and performs no reservation or submission.

| Released area | Implemented and tested locally |
| --- | --- |
| Scope, view, server list and reload | Scope/query parsing, request parameters, distinct ALL fixture, page stack/reset, offset limit, same-authority bookmark, failed read and same-page retry |
| Inventory/demand rows | Server order, inactive rows, classification projection, complete/partial/unknown frequency, empty inventory/demand and sample metadata |
| Assessments | v2 numeric and specialist facts, legacy language, qualification and proficiency, theory/practice, malformed values and precedence |
| UI-1 read lifecycle | Actual skills-list supersession during DATABASE_RESUMING, local cleanup, delayed route/logout completions and synthetic transport |
| Pending and linked navigation | Shared lease awareness, separate decision bytes, owner isolation, corrupt storage, zero draft and return without a write |
| React presentation | Real static rendering of selectors, table semantics, safe text, empty/error states, matching, pending and assessment link |

UI-3B owns recovery discovery details, exact retry, explicit local discard and
comparison reconciliation under D7/N3. UI-3C owns source validation and
consumption of targets, draft editing, typed saves and history. UI-3D owns
migration, remapping, activation and priorities. UI-3E owns export. UI-5
still needs mounted React and browser navigation, live authority replacement,
responsive interaction and connected API/PostgreSQL evidence. The candidate
remains Foundation-stage and production-ineligible.

## Verification

Node 24.10.0 and npm 11.6.0. The merged baseline contributes 313 passing
cases (110 + 16 + 15 + 66 + 13 + 35 + 58). The first sequence passed with 14
new cases. Released-route source review then prompted the same-authority
position bookmark and one more focused regression. The final executable
source passed:

| Command | Result |
| --- | --- |
| `npm ci --ignore-scripts --offline` | 0, cached installation in the first sequence |
| `npm run typecheck` | 0 |
| `npm run test:skills-browse` | 0, 15 passed |
| `npm test` | 0, 328 passed, zero failures, cancellations or skips |
| `npm run build` | 0 |
| `npm run check:artifact` | 0, index.html, .vite/manifest.json, assets/index-CrbGEM69.js and assets/index-CNwlt4YZ.css |
| `git diff --check` | 0 |

No check failed. The final source hashes matched before and after the
sequence, followed only by this handoff. Logs, command and source receipts,
and the uncommitted patch are in `/private/tmp/ui3a-stage/evidence/`.
The local tests use synthetic I/O and static React rendering. Browser and
connected backend checks remain at UI-5. Remote Sonar remains a PR check.

Suggested independent review scope covers decoder and pagination bounds,
presentation of assessments and frequency, list/authority cancellation,
pending-lease preservation and the linked target boundary for UI-3C.

## Review corrections F1–F3 and UI-5 acceptance F4

F1 keeps the Skills status and pagination container mounted throughout a
read. The polite atomic status announces loading, the visible result range,
empty results, pagination limits and failures. It sits outside the results
region so aria-busy does not suppress status announcements. Next and
Previous focus that status before the result rows change. Reload and Retry
use the same button. Initial loading, scope selection and background updates
leave focus to the caller. Read results are associated with their request
and transport, so obsolete rows disappear immediately on selection change.
The existing read cleanup and authority fences still govern publication.
Future UI-3C drafts can live above the replaceable results region.

F2 places shared demand guidance above results in both views. The text
covers distinct Interested vacancies, source mentions, negation, display-only
competencies, omissions from incomplete evidence, the absence of historical
rescanning, the sample boundary, assessment privacy and partial frequency.

F3 gives a linked assessment visit its own temporary browsing context.
The bookmark writer ignores the selection and visited offsets while an
authenticated assessment target is active. An ordinary return restores the
earlier same-query position or its query defaults and fetches fresh rows.
Tests call the production bookmark writer during a linked zero-draft visit,
then exercise ordinary return, an empty bookmark and incompatible queries.
Navigation neither reserves nor submits a Skills operation.

F4 remains mounted UI-5 acceptance. Exercise App and Skills navigation, an
ordinary return to the last page, a linked visit followed by an ordinary
return, logout, replacement owner and session/navigation generation changes.
Check actual focus after Next, Previous, Reload and Retry, including when a
page button disappears. Observe live-region announcements and busy-state
transitions with assistive technology. Exercise StrictMode setup/cleanup
and preserve future editor drafts under the agreed navigation and reload rules.
Local static rendering verifies the markup and messages, while the synthetic
transport tests verify request behavior.

UI-3B still owns exact retry, local discard and comparison reconciliation.
UI-3C must consume the target with target.profile and authoritative source
validation. Changing the Skills sample does not grant assessment authority
for a different originating profile. Legacy zero-link messaging belongs to
that target-consumption flow. Keep education field validation aligned with
backend character counting when writing assessments. New dictionary kinds
require a coordinated consumer contract.

The focused run passed typecheck, test:skills-browse (16 cases, zero failures,
cancellations or skips) and git diff --check on its first attempt. Changed
untracked paths passed the additional whitespace check. The earlier complete
328-test run and one-JS/one-CSS artifact check cover the reviewed baseline.
PR CI will perform broad verification, the build and Sonar for the correction.
Exact commands, logs, source manifests and incremental diff are in
`/private/tmp/ui3a-followup/evidence/`.
