# UI-3B Skills retained request recovery

Frontend branch `codex/frontend-skills-request-recovery` starts at
`138f8e91e307e399f7ef4fb646d93f71db83b132`. The backend reference inspected
locally was `dbeee47e7ca0d13724c55c132c6943fd27683a95`. The changes are
uncommitted. The bundle remains a Foundation candidate.

## Recovery contract

- Skills mounts one recovery panel outside inventory rows and inventory loading
  states. The app supplies its existing session, transport, pending-write
  adapter and vacancy comparison coordinator. The panel owns its transient
  readback, confirmation and status presentation.
- Supported operations are legacy assessment, v2 assessment, v2
  classification, v2 activation and v2 vacancy requirement override.
  After F1 the panel describes the original operation, request ID, revision, profile
  and applicable skill, vacancy, source and values. It renders a bounded
  summary of the original request rather than raw stored JSON.
- Retry requires an explicit action and the existing feedback configuration.
  It rereads the owner slot, checks the exact lease, validates the supported
  shape, and calls the existing protected transport with the original
  serialized body. The backend remains authoritative for authorization,
  lineage and business validation. The transport requires the original
  request and a valid matching receipt before clearing the slot. Failures
  retain the exact record if it is still the current lease.
- Current-state inspection reads the original assessment for legacy and v2
  skill writes, activation metadata from one inventory row, or the comparison
  card for the original profile, vacancy and source. Matching values never
  resolve an operation. Access, identity and expired-context errors remain
  separate from server confirmation.
- Discard requires explicit confirmation. It checks the current owner/session
  and exact lease, blocks while the shared transport has a matching POST,
  then removes and verifies that local record only. The server outcome
  remains unknown. Feedback being disabled prevents POST but does not prevent
  local discard of an accessible retained operation.
- The transport exposes its existing runtime write lock and state
  notifications. A POST started in Vacancies remains guarded after navigating
  to Skills. Route and authority fences reject obsolete actions or responses.
  Corrupt, unavailable, foreign or replaced records are never recovered
  through a replacement request. Pending vacancy decisions have a separate
  slot and keep their original flow.
- Recovery resolution refreshes the current Skills read while preserving its
  scope, mode and page. The shared UI-2C coordinator reconciles resolved or
  replaced overrides. It invalidates stale comparison tickets and uses fresh
  comparison reads for the original context. Until recalculation, comparison
  data may stay pending. Resolution of a Skills write does not prove a
  recalculation has completed.

| State | Transition or effect |
| --- | --- |
| No retained operation | No recovery actions are offered. |
| Retained and available | The panel identifies the original write and offers explicit actions. |
| Reading current state | A protected GET may succeed, fail or be cancelled. The write remains retained. |
| Retry in progress | The shared runtime lock blocks another retry and discard. |
| Confirmed | A valid receipt resolves the matching lease and prompts a fresh read. |
| Unconfirmed | The original record remains available when the same lease is retained. |
| Discard confirmation pending | Keep leaves the record intact. Confirm rechecks its identity and the lock. |
| Locally discarded | Only the browser retry record was removed. Server outcome remains unknown. |
| Replaced or inaccessible | The old operation cannot be submitted, cleared or presented as confirmed. |

## Original verification before independent review

The cached offline dependency install and first typecheck passed. The first
focused run was 33/34, exit 1. Its concurrency regression found that the
transport set its lock without notifying observers of acquisition. The final
code publishes both acquisition and release.

On identical before/after code hashes, the final sequence returned 0 for each
command below. The source manifest also includes this handoff, added after
execution. The evidence receipt records that documentation-only difference.

| Command | Result |
| --- | --- |
| `npm run typecheck` | Pass |
| `npm run test:skills-recovery` | 34/34 |
| `npm run test:shared` | 66/66 |
| `npm run test:skills-browse` | 16/16 |
| `npm run test:comparison` | 58/58 |
| `npm run test:decisions` | 35/35 |
| `npm test` | 363/363, zero skipped. Includes the focused groups. |
| `npm run build` | Pass |
| `npm run check:artifact` | Pass. HTML, Vite manifest, one JavaScript bundle and one stylesheet. |
| `git diff --check` | Pass |

D7 exercises the actual shared slot and transport using synthetic HTTP. It
covers a pending assessment blocking a vacancy override, an override retained
across navigation and runtime recreation, lost receipt after a simulated
server commit, byte-identical retry with one logical synthetic mutation,
cross-screen in-flight discard protection and preservation of decision slots.
N3 covers invalidating old comparison reads after resolution and keeping the
mark for a replacement request when an older response completes.

The tests use synthetic session/API responses and static React rendering.
They do not establish live idempotency, connected browser acceptance or
remote CI/Sonar status. Live browser, real authentication, PostgreSQL,
network and production operations were outside scope. UI-3C should reuse the
same pending adapter, transport lock, receipt validation and refresh callbacks
for new editors without replacing an unresolved lease. UI-5 must verify real
screen navigation, accessible focus and actions, refresh, re-entry and
connected API behavior. The Foundation artifact is ineligible for production.

## UI-3B targeted corrections after review

- F1 shows Request ID and Original expected revision from the validated
  retained lease for each of the five actions. Current readback appears
  separately and cannot replace these identifiers.
- F2 opens a labelled fieldset with focus on Keep saved request and associates
  the consequences with that choice. Keep returns focus to the Discard button
  when available. Discard reports the local outcome through the focusable
  status. Busy or replaced operations close obsolete confirmations.
- F3 isolates each synchronous subscriber exception during both acquisition
  and release of the transport lock. Remaining subscribers receive both
  events. The original receipt or transport error controls the outcome.
- F4 uses the same Skills list loading state for inventory, demand and the
  activation inspection control. The control explains the wait during list
  reads, including database wake-up. Starting another list read cancels and
  clears activation inspection. The user can inspect again after completion
  or failure. Assessment, classification and override reads stay independent.
- HTTP 404 identifies the missing skill, unavailable vacancy/source context
  or unavailable activation status according to the original action.

The focused correction run passed on its first attempt. All commands exited
0 and the before/after source manifests matched. Only this handoff changed
after execution. Typecheck and git diff --check passed. The five npm run
groups passed 216 tests with zero skips, including both D7 paths and N3.

| Script | Passed |
| --- | ---: |
| test:skills-recovery | 41 |
| test:skills-browse | 16 |
| test:shared | 66 |
| test:comparison | 58 |
| test:decisions | 35 |

The earlier 363-test suite, build and artifact results apply to the previous
reviewed tree. Full verification, build, artifact checks and Sonar remain PR
CI gates. Local evidence uses static markup and synthetic protected reads.
The reverse read-interleaving test explicitly invokes the read cleanup.
Mounted event wiring still requires UI-5 verification.

### UI-5 mounted acceptance (F5)

Mount through App and Skills under StrictMode. Check subscription cleanup,
coordinator replacement on navigation, owner replacement and control changes
on acquisition and release. Start a POST in Vacancies and return to Skills
while it is active. Verify Retry closes obsolete discard confirmation and
successful resolution refreshes the applicable list. Verify keyboard and
assistive technology behavior on opening, keeping, confirming and failing
discard. Exercise activation inspection during list loading and list changes
during inspection. Check connected D7 replay and comparison freshness.

A corrupt record cannot establish a matching lease. Older overrides lacking
the required source revision cannot safely replay. The shared write timeout
covers response headers. A stalled body remains a transport concern.
Comparison readback alone cannot prove a particular mutation. New editors and
creation of assessments remain UI-3C work.
