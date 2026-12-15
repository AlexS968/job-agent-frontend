# UI-1: shared shell, session and protected transport

## Source and scope

Frontend base: b0b319fcb63c8db5d2da36a87ad686a82d25bb1d.
Backend read-only reference: dbeee47e7ca0d13724c55c132c6943fd27683a95.
Branch: codex/frontend-shell-session-transport.
Worktree: /Users/alex/.codex/worktrees/frontend-shell-session-transport/job-agent-frontend.
Frontend main was clean and fast-forwarded from 80d6dbf to the specified b0b319f.
Existing worktrees/owner planning edits were preserved; no backend files changed.
The five imported app/session/recovery/HTML/CSS files match the backend reference
byte-for-byte; receipts are in /private/tmp/job-agent-ui1/reference-assets.json.

This increment is NOT full Vacancies (UI-2), Skills (UI-3), reports (UI-4) or integrated
browser/live acceptance (UI-5). The publisher still marks applicationStage=foundation;
backend admission stays authoritative. No production eligibility/activation changes.

## Shared contracts and ownership

- src/app/navigation.ts: four hash routes, invalid/empty fallback, profile DE/AT,
  query preservation during navigation, Back/Forward listeners and sign-in-view
  route return. Existing sign-in-view remains the same route string. Supplemental
  job-agent-sign-in-query-v1 stores only the six released Skills link parameters
  (skillProfile, assess, skillVacancy, skillSource, skillContext, draft), with an 8192
  character fail-closed limit; no OAuth parameters are retained. The root callback
  restores these values without overwriting parameters already present in its URL.
  This is a compatible shell addition, not a pending-write schema change.
- src/session/owner.ts: one owner/lifecycle boundary around released-session.mjs,
  in-memory CSRF, authoritative refresh/expiry, focus and BroadcastChannel ended,
  account/session-generation fencing and cleanup. React effect replay reconnects
  after aborting/invalidating the old connection; obsolete callbacks cannot restore it.
- src/api/transport.ts: same-origin existing protected GET routes, caller decoders,
  source read-recovery semantics, one active protected-read HTTP attempt, per-read
  AbortSignal, and global cancellation on session/profile/route boundaries.
  HTTP status/body are retained on read errors. Writes never use recovery: submit
  performs one POST /feedback with existing headers and ORIGINAL serialized bytes.
- src/api/pending.ts: owner-bound decision keys and independent owner-wide shared
  Skills/override slot. Reads never reserialize old payloads; reservation is explicit;
  confirmation requires the released receipt contract and unchanged stored bytes.
  Only explicit discardLocal removes an unresolved record without a confirmed receipt;
  it makes no claim about server execution. Duplicate simultaneous submit is fenced.
- src/app/context.tsx/runtime.ts: one application runtime created outside StrictMode;
  features use the shared context, not independent session/auth/write factories.
  Provider cleanup cancels reads, aborts session/config requests, closes channels and
  removes listeners. Private outlet keys include authority generation/profile/route;
  signed-out states render no private outlet.
- src/app/contracts.ts: ScreenServices (profile/route/query/shared API/pending/signal)
  and LegacyReportMount(host, services) -> dispose. UI-4 owns report DOM/listeners;
  its disposer clears only its host and aborts its reads. No empty feature directories.
- src/api/config.ts: typed public config boundary; feedbackEnabled is a boolean.

Released browser-session.js logic is unchanged apart from ESM export wiring.
Read-recovery is ESM-unwrapped and adds per-call AbortSignal subscription/removal
plus post-response cancellation checks; retry budgets, status categories, keys and
single-attempt queue are retained. Released write validators/canonical functions
are extracted without changing their bodies. All imported files/tests stay intact.

## Storage compatibility

Decision prefix job-agent-pending-decision-v1:, owner/profile/vacancy key, scalar
reason and canonical multiple reasons: 1024-character payload, 20 retained decisions,
24-entry bounded discovery scan. Skills prefix job-agent-skills-pending-v1: remains
one owner/issuer slot for legacy skills_inventory and all released skills_v2 actions,
including override and activation. Preserve the existing field limits, UUID/revision,
legacy scale/facts and canonical key ordering. There is no newly invented overall
Skills payload cap: retain the released validator's field limits. A foreign owner
cannot read/confirm/discard an earlier owner's lease. Corrupt records block replacing
that slot without silently clearing it. job-agent-vacancy-sort is preserved untouched.

D7 shared-layer fixtures: assessment blocks override with no second POST/replacement;
retained override is readable/retryable from the same shared slot with original
profile/vacancy/source context. Explicit local discard never asserts server failure.
Full rendered cross-screen D7 and one server history/write on exact replay remain UI-5.

## Verification plan and evidence boundaries

Use cached dependencies only, no new package; npm ci --ignore-scripts --offline,
typecheck, npm test, one build, artifact check and whitespace/preservation receipts.
The existing 110 assertions are unchanged; two session/recovery suites additionally
run against the new ESM helpers through a Node resolve hook. New controller tests
cover attach/detach/attach (StrictMode sequence), subscriptions, stale callbacks,
expiry/refresh/logout, route/profile/account changes, cancellation, exact raw retries,
receipt rejection, corrupt/foreign storage, D7 and released limits.

These are synthetic Node tests of shared controllers plus TypeScript/production build
checks. They do NOT constitute actual React-in-browser StrictMode acceptance or a
connected backend/session/SQL/browser run. Those remain explicitly unexecuted UI-5
gates. No SDK/JWT stub or production account is used. A React rendering test does not
replace those gates; none is claimed here.

## Next increments / review scope

UI-2/3 consume the shared context and decode real API envelopes; they implement their
own view/draft state without their own session or storage schema. Catch WRITE_UNCONFIRMED
and offer explicit exact retry/reconciliation; do not generate replacement IDs.
Use caller AbortSignal and cancel on feature dispose. Normal navigation never clears
uncertain records. Authenticated placeholders must be replaced with actual screens.
UI-4 consumes mount/dispose and its host only. Supplemental sign-in query recovery
covers the released Skills link keys; arbitrary unknown query fields are not stored
across OAuth. Normal hash navigation preserves the existing URL query. No actual
provider redirect or live session was exercised; UI-5 must verify that connected flow.

Independent Claude review should inspect helper-delta parity, session/StrictMode
cleanup, cancellation and authority/profile fences, both storage formats and D7,
one-shot write/receipt semantics, module ownership and one-JS/one-CSS output.
No claim of remote CI/Sonar, production, full screen parity or owner acceptance.
Final checks/results and source receipts follow below.

## Executed checks and final-source coverage

Environment: Node 24.10.0, npm 11.6.0; existing lockfile/dependencies unchanged.
Evidence root: /private/tmp/job-agent-ui1/.

| Command/group | Result and final-source applicability |
| --- | --- |
| npm ci --ignore-scripts --offline | PASS; cached dependencies only, no downloads |
| npm run typecheck | PASS initially and after final pending/transport edits |
| npm run test:imported (inside initial npm test) | 110/110 PASS, no skips; imported code/tests unchanged |
| npm run test:foundation (inside initial npm test) | 16/16 PASS, no skips; artifact/publisher code/tests unchanged |
| npm run test:released-adapters | 15/15 PASS after loader correction; helper modules unchanged afterwards |
| npm run test:shared | Initial 26/26 PASS; final 28/28 PASS after final guard/error regressions |
| npm run build | PASS before and after the final guards; final artifact below |
| npm run check:artifact | PASS, exactly four files, one JS and one CSS |
| git diff --check + new-file whitespace/preservation | PASS; see final receipt |

Final artifact:

```text
dist/.vite/manifest.json
dist/assets/index-CNwlt4YZ.css
dist/assets/index-CvDoCQb-.js
dist/index.html
```

The initial npm test command FAILED in the NEW parity loader: CommonJS resolution
rejected a file:// URL before either helper test module executed. Original 110 and
foundation 16 had passed. Changed the loader to fileURLToPath; parity 15 then passed.
The shared 26 and first build/artifact checks also passed. Targeted source inspection
then added exact lease/request coherence and preservation of status for non-JSON
HTTP error responses, with two meaningful regression tests. Repeated ONLY typecheck,
shared (28) and build/artifact/whitespace; all passed on final executable source.
Earlier successful groups apply through explicit byte-identity checks. These are
sequential affected results, NOT one clean full final npm test run or independent
browser acceptance. No successful baseline suite was repeated for ceremony.

Tests using native Node type stripping emit MODULE_TYPELESS_PACKAGE_JSON warnings
for .ts modules. They pass; root CommonJS mode is retained for imported tests.
No warning/quality rule was suppressed and no new dependency/framework was installed.

### Assertion map

| Released assertions | New target/evidence |
| --- | --- |
| browser-session.test.js: bootstrap, refresh, uncertain write, logout/late read, unavailable storage, ended cookie, denied read | SAME suite against src/session/released-session.mjs via Node resolve hook; session.test.mjs adds shared owner/refcount/StrictMode-sequence/focus/channel/expiry lifecycle |
| read-recovery.test.js: retry budgets, waking, cancellation/queue/terminal cases | SAME suite against src/api/released-read-recovery.mjs; transport.test.mjs adds per-call AbortSignal, post-response JSON fence and profile/route late-data rejection |
| presentation.test.js / session-app.test.js pending/recovery behavior | Original suites remain untouched; pending.test.mjs covers extracted validator/storage boundaries and D7; transport.test.mjs covers sealed bytes, one POST, exact replay receipt and retained state after errors |
| sign-in-view/profile/navigation in app.js | navigation.test.mjs covers all hashes, query/Back/Forward/cleanup and root-return query recovery; runtime.test.mjs connects auth/config and retained storage across mounts |

No claim is made that the unchanged presentation suites validate React feature
rendering. UI-2/3 must map their rendered assertions separately; real connected
cross-screen/browser/session/SQL acceptance remains UI-5.

### Preservation and review

The imported infra tree, release candidate publisher and policy eligibility were
not edited. src/app/style.css equals the released stylesheet byte-for-byte.
The ESM browser-session body and extracted write validator bodies retain released
semantics; the documented read-recovery AbortSignal delta is covered separately.
No original app.js import, old screen renderer or global listener startup is in
the new entry graph. No backend file, schema, AWS setting, provider or live account
was touched. No Docker/build publication, commit, push or PR was performed.

Final hashes, exact patch, tested-source manifests and preservation receipts are
under /private/tmp/job-agent-ui1/. Any later code edit invalidates affected evidence.
The desktop worktree attach API was attempted but rejected the linked checkout;
the Git-created worktree itself is valid at the exact path above.

Suggested Claude review: UI-1 only. Inspect single-owner/provider lifecycle and
StrictMode cleanup, source-helper deltas, per-read/session/profile fencing, both
retained-write formats and D7, receipt/raw-byte coherence, sign-in query safety,
module boundaries and artifact contract. Keep full feature/browser/production
acceptance separate; do not infer authorization to activate or deploy.

### Exact changed files

- README.md
- docs/UI1_HANDOFF.md
- package.json
- src/api/config.ts
- src/api/pending.ts
- src/api/released-read-recovery.d.mts
- src/api/released-read-recovery.mjs
- src/api/released-write-validation.d.mts
- src/api/released-write-validation.mjs
- src/api/transport.ts
- src/app/App.tsx
- src/app/context.tsx
- src/app/contracts.ts
- src/app/navigation.ts
- src/app/runtime.ts
- src/app/style.css
- src/main.tsx
- src/session/owner.ts
- src/session/released-session.d.mts
- src/session/released-session.mjs
- tests/ui1/fixtures.mjs
- tests/ui1/navigation.test.mjs
- tests/ui1/pending.test.mjs
- tests/ui1/released-loader.mjs
- tests/ui1/runtime.test.mjs
- tests/ui1/session.test.mjs
- tests/ui1/transport.test.mjs
- tsconfig.json

## Claude follow-up — U1/U2/U3/U5

This section records the incremental correction; all earlier execution history is
retained in /private/tmp/job-agent-ui1/. New evidence is separate under
/private/tmp/job-agent-ui1-followup/. Base/worktree/branch and foundation-stage
production ineligibility remain unchanged. No architecture redesign or helper,
backend, dependency, publisher or storage-format change is included.

| Finding | Correction / focused regression |
| --- | --- |
| U1 | listDecisions validates Number.isSafeInteger(id), id > 0 and String(id) === raw suffix BEFORE lookup. Negative, 007, empty, zero and unsafe keys require review without mutating storage, leasing canonical aliases or issuing POST. Canonical positive IDs still work. |
| U2 | rememberSignIn is best-effort: clear old nav records, preserve the route where possible, skip oversized/failed supplemental retention and warn without throwing. Runtime signIn always reaches its single login call despite retention failures. Current-attempt skip flags prevent stale supplemental restoration after a failed attempt. |
| U3 | restoreSignIn validates before URL mutation; corrupt/oversized/unsupported/orphan metadata is handled once, warns once and best-effort removes only sign-in-view and job-agent-sign-in-query-v1. Failed cleanup does not block authentication or repeated active notifications. |
| U5 | Decision reservation converts read/capacity/write/read-back storage failures into the released controlled message: the request could not be retained and no request was sent. Existing data remain untouched; failed reservation yields no lease for transmission. |

A separate public runtime returnNotice is rendered in App as a status message; it
contains no query/record values and is independent of config loading/errors. The
six allowed query keys and OAuth exclusion are unchanged. Physical nav-key removal
is necessarily best-effort when browser storage rejects removal; the current
navigation instance quarantines handled/failed returns rather than reading or
restoring them again. Actual browser storage-permission transitions across an
OAuth reload are not claimed as tested; connected browser acceptance remains UI-5.
No pending write is silently deleted, replaced, reserialized, replayed or rebased.

### Retained U4 / U6 dispositions

U4: Preserve WRITE_UNCONFIRMED when a successful response arrives after navigation
or profile generation changes. UI-2/UI-3 MUST present explicit exact retry or
reconciliation using the retained UUID/revision/serialized payload, and MUST NOT
create a replacement request based on that late response or matching values.
The existing late-response regression remains in the complete chained suite.

U6: Startup presentation is an explicit UI-5 real-browser acceptance item. This
correction does not implement full screens or claim browser/OAuth/owner acceptance.

### Final verification sequence — approval required before execution

From the same frontend worktree, Node 24.10.0 and the existing offline cache:

```sh
npm ci --ignore-scripts --offline
npm run typecheck
npm test
npm run build
npm run check:artifact
git diff --check
```

Run the complete chain once on corrected executable source, stopping on failure.
The final npm test must execute every chained group; earlier overlapping focused
runs are NOT a substitute. Retain all failures; propose only necessary affected
follow-up if any command fails. New source identity/whitespace/preservation evidence
includes untracked files. No tests/builds have yet been run for this correction
at the time this plan was recorded; executed results follow separately.

Suggested targeted Claude re-review: U1 discovery predicate/order and no-write
invariant; U2 non-blocking login and stale-link isolation; U3 one-shot cleanup/notice
with failed storage; U5 controlled no-send reservation errors; unchanged U4/U6 and
existing retained-write/session/D7 contracts. Do not reopen full feature migration.

### Follow-up final execution result

The owner-approved COMPLETE sequence ran once on the corrected executable tree:

| Command | Exit / result |
| --- | --- |
| npm ci --ignore-scripts --offline | 0 / PASS |
| npm run typecheck | 0 / PASS |
| npm test | 0 / PASS; all four chained groups executed |
| npm run build | 0 / PASS |
| npm run check:artifact | 0 / PASS; one JS, one CSS, index and manifest |
| git diff --check | 0 / PASS |

Node 24.10.0, npm 11.6.0; existing offline cache, no dependency upgrade/download.
Final npm test group counts: imported 110/110, foundation 16/16, released-adapter
parity 15/15, shared UI-1 56/56 (Node-reported counts include nested subtests and
containers). Every group has zero failures, skips and cancellations. The 15 parity
cases intentionally re-exercise released assertions against the new ESM modules;
they are not claimed as independent product/browser acceptance.

Unlike the earlier pre-review sequential evidence, THIS correction has a complete
successful final npm test chain. No command failed and no correction/repeat occurred
after the approved sequence started. Sources were identical before/after execution;
only this evidence append followed. Final executable hashes match tested-source.json.
Earlier failures/results under /private/tmp/job-agent-ui1/ remain untouched.

Exact commands/exit codes/durations: results-final.json; full per-command logs:
install-final.log, typecheck-final.log, tests-final.log, build-final.log,
artifact-final.log and whitespace-final.log under /private/tmp/job-agent-ui1-followup/.
Complete final file hashes: final-source.json. Before correction: before-source.json
and before/. Incremental follow-up patch: correction.diff. Final receipts include
tracked/untracked whitespace, preservation and tested/final executable identity.

U1/U2/U3/U5 are implemented with their focused regressions in the complete run.
U4's existing WRITE_UNCONFIRMED contract remains unchanged and is covered by the
late successful-write/profile-generation case. UI-2/UI-3 still own the explicit
retry/reconciliation presentation without replacement IDs. U6 remains UI-5 browser
acceptance, not an accepted implementation omission or a claimed test pass.

No live browser/OAuth/backend/provider/network/AWS action, feature migration,
production activation, commit, push or PR. Candidate stage remains foundation.
Request targeted Claude re-review of U1/U2/U3/U5 and directly affected contracts;
no architecture redesign or duplicate whole-UI audit is requested.

## Final targeted correction: V1 / V2

Reviewer disposition carried forward: U1, U3 and U5 are closed. U2's remaining
startup acquisition issue is addressed here and awaits targeted final re-review.
The prior accepted complete 197-test chain above remains separate historical
evidence; it was not rerun or relabelled as evidence for these final edits.

V1: `src/app/browser-storage.ts` introduces `acquireSessionStorage(host)`.
`src/main.tsx` now obtains storage through that boundary before creating the
runtime. A throwing `window.sessionStorage` getter returns an unavailable adapter:
all Storage operations explicitly throw SecurityError. It never substitutes
in-memory persistence. Existing navigation error handling allows runtime mount
and explicit login to proceed; pending-write reservation fails before any POST.
Normal acquisition returns the original Storage object unchanged.

V2: decision retention errors now state: "Pending decision may not have been
retained. Check session storage before retrying. No request was sent."
The regression covers successful setItem followed by failed readback, preserved
serialized bytes/UUID and other records, zero automatic POSTs, and an explicit
exact retry after storage becomes readable. No retained record format changed.

Final executable changes: src/main.tsx, src/app/browser-storage.ts,
src/api/pending.ts, tests/ui1/storage.test.mjs and the affected U5 assertion in
tests/ui1/transport.test.mjs. Only this handoff append followed execution.

| Exact command | Result |
| --- | --- |
| `npm run typecheck` | PASS, exit 0 |
| `node --test tests/ui1/storage.test.mjs` | PASS, 4 tests, 0 failures/skips |
| `node --test --test-name-pattern='^U5 quota/unavailable decision storage' tests/ui1/transport.test.mjs` | PASS, 5 Node-reported tests (parent + 4 scenarios), 0 failures/skips; unrelated cases intentionally not selected |
| `npm run build` | PASS, exit 0 |
| `npm run check:artifact` | PASS, exit 0; index.html, .vite/manifest.json, one JS and one CSS |
| `git diff --check` | PASS, exit 0 |

No command failed or required a repeat. The existing native-TS
MODULE_TYPELESS_PACKAGE_JSON warning remains a diagnostic only; package/module
configuration was not changed. No dependencies were installed. Build output:
assets/index-QyXh5bhC.js and assets/index-CNwlt4YZ.css. The one-JS/one-CSS and
foundation-only candidate contracts remain unchanged.

Evidence directory: /private/tmp/job-agent-ui1-v1-v2/. results.json records exact
commands, exit codes and durations; each group has its own .log. tested-source.json
and after-checks-source.json match exactly. before-source.json and before/ preserve
the accepted pre-correction work. final-source.json, correction.diff and receipt.json
record final hashes, incremental scope, tracked/untracked whitespace and preservation.
Unchanged files retain the earlier accepted evidence; the modified paths are covered
by the targeted checks above, not by an asserted new complete suite.

The mount regression uses the real runtime mount lifecycle with a synthetic host;
no live browser, real React DOM startup or OAuth session was exercised. U4's existing
WRITE_UNCONFIRMED behavior is unchanged. U3 cross-runtime stale-return handling and
U6 startup presentation remain UI-5 verification work. No backend/network/AWS action,
production activation, commit, push or PR occurred. Foundation remains ineligible
for production delivery.

Request Claude's final targeted re-review of V1 acquisition and explicit unavailable
storage behavior, startup/login/no-write regression, and V2 readback-uncertainty
wording with preserved exact retry. Preserve prior review dispositions; no duplicate
whole-UI review is requested.


## PR #3 Sonar correction: consolidation and explicit ordering

Correction base: 517e6a82a4f2e2768a7e1e209eb7602a9604ed69, same branch/worktree.
The supplied Sonar report identifies released-session.mjs against imported
browser-session.js (157 duplicated lines) and released-write-validation.mjs against
app.js (51 duplicated lines). Local source inspection confirms the repeated bodies.
No remote issue query was needed or performed; remote percentages/categories are
owner-supplied evidence, not newly measured local Sonar results.

Ownership adjustment (supersedes earlier byte-identical/extracted-body statements):
keep browser-session.js unchanged as the single authoritative classic/CommonJS
session implementation. released-session.mjs is now a thin ESM adapter. Move write
validators from the legacy renderer into write-validation.js, shared by classic
script/VM/CommonJS and the React ESM adapter. The legacy app and its archived HTML
fixture consume this helper. The two imported VM test setups load it first; no
existing test assertion is removed or weakened. The historical byte-identical
baseline remains available at the correction base and in the evidence snapshot.
No backend file, public delivery route or deployed fallback package is changed.

Vite's existing CommonJS transform includes only the two shared helpers plus
node_modules. app.js stays outside the React entry graph. No duplicate generated
copy, Sonar exclusion, threshold change, suppression or dependency is introduced.
The expected impact is removal of both reported implementation duplication pairs;
the actual new-code duplication percentage requires the next remote analysis.

Confirmed issue mapping:
- javascript:S2871, former validation lines 21/25: exact decision/context key sets,
  with no ordering requirement.
- javascript:S2871, former lines 41/43/54: exact Skills root/classification/legacy
  payload key sets, preserving required and unexpected-field rejection.
- javascript:S2871, former lines 37/64: explicit string relational comparator for
  object-key canonicalization and UUID remap ordering. This is JavaScript UTF-16
  ordering, equivalent to released default sort for these string inputs; no locale,
  Unicode normalization or retained-byte reserialization is introduced.
- typescript:S2871, navigation line 30: exact two-key saved-query validation.
- javascript:S6638, former validation line 55: remove redundant `true &&` only.

Additional regression tests cover shared implementation identity and classic VM
consumption, explicit canonical nested/Unicode/numeric-key bytes, valid/reversed/
duplicate/invalid UUID sequences, missing/unexpected keys for decisions and every
Skills action, plus legacy nested key validation. Existing session bootstrap,
refresh/expiry/logout, D7, U1–U5, V1/V2 and exact retained-byte tests remain in npm test.
U4 behavior and UI-5 cross-runtime stale-return/startup/browser gates are unchanged.

Execution evidence will be recorded separately in /private/tmp/job-agent-ui1-sonar/.
No remote Sonar success, live browser acceptance, feature migration or production
eligibility is claimed. Foundation stage remains unchanged.

### Final local execution and preservation

Node 24.10.0, installed dependencies reused, no install/download. The first complete
sequence passed 206 tests and all checks. A subsequent source review identified that
the build-only CommonJS transform also needed Vite development prebundling. Added
explicit optimizeDeps entries for the same two helpers and one test that runs the
real optimizer in a disposable local cache, imports its ESM outputs and exercises
validation. It does not open an HTTP server or browser. This justified one final
complete sequence; the first result remains separately preserved as first-* files.
No test failure, hidden skip or assertion relaxation occurred in either sequence.

| Final command | Result |
| --- | --- |
| `npm run typecheck` | PASS, exit 0 |
| `npm test` | PASS, exit 0; imported 110, foundation 16, released-adapter parity 15, shared 66; total 207, zero failures/skips/cancellations |
| `npm run build` | PASS, exit 0 |
| `npm run check:artifact` | PASS, exit 0; one JS, one CSS, index.html and manifest |
| `git diff --check` | PASS, exit 0 |

Final artifact contains assets/index-Dl1ZAm9_.js, assets/index-CNwlt4YZ.css,
index.html and .vite/manifest.json. There is no separate runtime helper file in dist.
The archived legacy fixture's write-validation.js script is not a new public API
route, backend packaging instruction or production fallback. It records the shared
module dependency solely in this frontend repository's legacy/test reference.

Final source manifests before/after execution are identical. Only this evidence
append followed. All other source paths not listed in receipt.json remain identical
to the correction base; browser-session.js itself, recovery, owner, transport,
pending-write storage/reservation, package/lock, publisher and workflows are unchanged.
The existing native-TypeScript MODULE_TYPELESS_PACKAGE_JSON warning remains; package
mode was not altered to hide it. Full outputs and exact command/duration/exit results:
/private/tmp/job-agent-ui1-sonar/{typecheck,tests,build,artifact,whitespace}.log and
results.json. before-source.json and before/ preserve the original source. Final
source hashes, artifact hashes, tracked/untracked whitespace and preservation are in
final-source.json and receipt.json; correction.diff includes new files against PR head.

Local checks establish behavior/artifact compatibility, not Sonar's new-code metrics.
Both original duplicate implementations are consolidated; remaining CPD percentage,
resolution of the seven JavaScript S2871 findings, TypeScript S2871 and JavaScript
S6638, Reliability A and the overall Quality Gate require the next remote PR analysis.
No Sonar threshold/exclusion/suppression, backend change, cloud action, live browser,
commit, push, new PR or activation occurred. Keep the existing branch and PR #3.

Targeted Claude re-review: authoritative classic/CommonJS-to-ESM boundaries and Vite
build/dev consumption; documented baseline ownership adjustment; exact key sets and
UTF-16 canonical/UUID ordering; retained records/session/U1–U5/V1/V2/D7 regression
coverage; legacy renderer exclusion from React entry graph and unchanged artifact
format. Do not reopen independent feature migration or claim UI-5 acceptance.
