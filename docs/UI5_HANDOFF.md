# UI-5 integrated acceptance

Local integrated acceptance: **49/49 PASS**, process exit 0. Claude independently
verified this result and closed F1-F6. Chromium 156.0.8078.149 ran with the
approved native namespace and Seccomp-BPF sandbox. Final executed evidence:
 /private/tmp/ui5-final-followup/.

That 49/49 result belongs exclusively to executed harness identity
5a107b8ea995370339d3797ee7ec3b365658c501e96ce0ffc098880361f3d196.
The subsequent N1/N2 PR cleanup changes harness identity. The corrected version
has passed focused checks only; it has not rerun browser or integrated acceptance.
Do not attribute the previous integrated result to its new identity.

N1 verifies committed HEAD, index and working-tree application inputs against
baseline 0e071ab2038dae228d9afeedff14bc9d5d4a4384, including ignored/untracked
files in src/, infra/, public/ and all specified root inputs. It permits only
the existing exact acceptance-script line in package.json. An unrelated HEAD
with identical inputs is supported; ancestry is not required. The actual HEAD
and manifests for each layer are recorded and rechecked with artifact/harness
identity at the end. Temporary-Git tests cover all three change layers, new
application files, dependencies, other pinned inputs and unavailable baselines.
The N1/N2/N3 focused evidence is under /private/tmp/ui5-pr-cleanup/.

N2 records the complete clone, setns, unshare and chroot exception chain from
the Engine default, retaining intermediate provenance. The approved profile is
unchanged, SHA-256
864dd32cbf751b56e2678926a3a6a39339081dcdd364fa19dcd0894bb5598246.

Frontend branch codex/frontend-integrated-acceptance; application baseline above.
Backend pin dbeee47e7ca0d13724c55c132c6943fd27683a95. Existing production artifact
hashes remain unchanged. Production preparation remains blocked on the separate
release/activation and external acceptance gates. UI-5 closure is not asserted.
Remaining dependencies include B1 and genuine persisted specialist/lineage
acceptance, live OAuth/session acceptance, assistive technology and actual
clipboard/download/Word/Excel interoperability. Foundation is production-ineligible.
No application, backend, infrastructure or security-policy changes in this cleanup.

## Historical implementation and execution records

The entries below are preserved dated history, including failed attempts,
obsolete environment proposals and earlier Chrome versions. Current results and
limitations are stated above. Earlier plans are not current execution approval.


**BLOCKED for production preparation.** Foundation remains ineligible. This is
an uncommitted frontend test harness and a partial acceptance record. No
application, delivery, backend or released baseline changes.

- Frontend main and branch base 0e071ab2038dae228d9afeedff14bc9d5d4a4384,
  codex/frontend-integrated-acceptance. Backend dbeee47e7ca0d13724c55c132c6943fd27683a95.
  The runner archives only infra and src/main/resources/db from that commit.
- Local evidence root /private/tmp/ui5/evidence. Each phase has before.json,
  after.json, results.json and command logs. Browser phases add mounted/browser.json
  and per-fixture requests.json and PNGs. Keep logs private. Native Chrome
  diagnostic output includes updater identifiers. Never upload raw logs.
- Production bundle means the local Vite build. Chrome/159.0.8154.59 loaded
  index.html, assets/index-i7su-8cE.js and assets/index-CNwlt4YZ.css. The fourth
  artifact is .vite/manifest.json. See receipt.json for hashes. Local asset
  paths and test CSP do not exercise release routing, fallback or production CSP.
- The backend servers run migrations and synthetic seeds in disposable
  postgres:17.11-alpine containers. Mounted reads and writes go through the
  actual page handler, psql and the fixture reader/writer roles. The fixture
  SELECT wrapper cannot execute a decision INSERT. fixture.py dispatches only
  the two account-gated decision INSERT constants through the same fixture DB,
  feedback writer and psql row count. The handler performs its normal receipt read.
  No additional grants. The session handler checks the synthetic HttpOnly
  cookie, origin and CSRF before dispatch to the canonical synthetic owner.
  Session storage is in memory. No real OAuth, DynamoDB, JWT issuance, API
  Gateway, Data API, Java refresh, live user or production readiness claim.

## Final raw-identity follow-up, 2026-12-16

This entry supersedes the earlier failing specialist summaries; all previous
evidence remains unchanged. Final execution evidence is under
/private/tmp/ui5-final-followup. Local acceptance now passes. UI-5 closure and
production eligibility remain subject to independent review and outstanding gates.

Raw inventory and assessment responses use skillId; the application internally
normalizes it to id. The harness now uses rawSkillId() at both raw response
boundaries and retains id only in normalized harness metadata. rawSkillIds()
requires valid distinct UUIDs. Specialist request and response IDs must exactly
match the inventoried identity; undefined-to-undefined comparisons cannot pass.
A regression rejects absent, malformed, normalized-only and duplicate identities.

Before browser execution, the remaining assertions were checked against actual
Editor.tsx, model.ts and lineage.ts contracts: specialist selectors/expiry/degree,
incomplete lineage Save rejection, complete multi-page lineage, explicit owner
confirmation and zero POSTs remain required. No runtime application edits.

Executed once on the final runtime harness:
- Focused syntax checks, 12/12 harness tests and tracked/untracked whitespace PASS.
- One full six-fixture integrated invocation, exit 0.
- Inventory 30/30, required 3/3, preferred 3/3, alternative 3/3, unknown 3/3,
  strict 7/7. Total 49/49 PASS, zero FAIL/BLOCKED/NOT RUN fixture rows.
- Every check reports unusedInjections=[].
- Specialist requests cover LANGUAGE, CERTIFICATION and EDUCATION. Incomplete
  lineage reads offset 0; complete lineage reads offsets 0 then 1. The owner
  confirmation and enabled-Save assertions pass. This entire synthetic scenario
  sends zero POSTs; it proves GET projection and frontend behavior, not persisted
  specialist qualifications or backend B1 remediation.
- All F1-F6 prepared checks pass, including native sandbox, network-assets,
  activation lost-response/exact replay, filters, blocked-storage reservation
  and per-phase evidence binding. The earlier failed runs are preserved, not
  relabelled as successful.
- No separate redundant sandbox preflight was rerun. The previously passing
  standalone preflight is reused; each of the six fixtures independently
  executes the unchanged sandbox/isolation/identity checks.

Security profile, backend pin, browser/PostgreSQL images and production bundle
are unchanged. Harness snapshots and source manifests bind the final runtime
code; only this documentation update follows execution. Cleanup confirms all
12 browser/database container IDs absent; both images and shared caches retained.
No downloads, image builds, application changes or external application traffic.

Review-ready materials: incremental.diff, changed-files.txt, receipt.json,
source.json, SHA256.json, check-*.log and acceptance/ in the evidence directory.
Remaining dependencies: independent Claude review, B1 and genuine persisted
specialist/lineage acceptance, live OAuth/session acceptance, assistive technology,
and real clipboard/download/Word/Excel interoperability. The injected clipboard
tests and TSV assertions do not establish those real-product acceptance gates.
Foundation remains production-ineligible. No commit, push, PR or deployment.

## Inventory follow-up execution, 2026-12-16

This entry supersedes the earlier inventory failure summary; original evidence
under /private/tmp/ui5-final-execution is unchanged. Current evidence lives under
/private/tmp/ui5-inventory-followup. UI-5 remains OPEN.

The follow-up changes only acceptance/run.mjs, journeys.mjs, harness.test.mjs,
new faults.mjs and this handoff. Security profile, browser/image checks,
backend pin and production artifact are unchanged. FaultQueue binds injections
to a check owner and optionally an exact document query. Request ownership is
captured before asynchronous backend reads. Check boundaries require the bridge
to settle. finish() reports and removes unused injections on success, failure
and timeout without replacing the original failure. Old owner completions are
rejected. Relevant searches now safely handle fixture-control records with no
query. No timeouts or application assertions were relaxed.

Focused syntax/whitespace and all 11 harness tests passed. One integrated
invocation completed with exit 1, 48 PASS and 1 FAIL across all six fixtures.

| Fixture | PASS | FAIL | BLOCKED / NOT RUN fixture |
|---|---:|---:|---:|
| inventory | 29 | 1 | 0 |
| required | 3 | 0 | 0 |
| preferred | 3 | 0 | 0 |
| alternative | 3 | 0 | 0 |
| unknown | 3 | 0 | 0 |
| strict | 7 | 0 | 0 |

Original failures and final dispositions:
1. activation: fixed; PASS. Optional query access avoids fixture-control records,
   preserving activation, focused status and priorities assertions.
2. stale-assessment-discard: fixed; PASS. Exactly one rejected POST, no additional
   POST on inspection/discard, no retained request and unchanged DB counts.
3. specialists-and-lineage: original mutation-consumption race is prevented by
   document-specific injection and a quiet boundary. Request 416 in the new
   inventory log contains the intended synthetic specialist kinds. The check
   still FAILS due to a new harness identity mistake: it reads raw row.id instead
   of row.skillId (the production API maps skillId to internal id). Consequently
   specialist IDs are undefined, the LANGUAGE fault does not match request 418
   and the real TECHNOLOGY assessment conflicts with the injected LANGUAGE row.
   The screenshot shows the controlled could-not-verify editor state.
   The LANGUAGE injection is recorded as unused and removed. The asserted
   identity comparison also compares undefined values, so it is insufficient
   evidence and requires correction. Lineage and later specialist checks were
   not reached; do not count them as acceptance. No follow-up fix or rerun here.
4. storage-getter: fixed; PASS. No preceding LANGUAGE mutation leaks into Agile.
   The test requires the intended Agile editor, unavailable-storage warning,
   disabled Save and zero POSTs.

F1-F4 and F6 have passing evidence across the six-fixture run; F5 now PASS for
both throwing getter and enabled-Save reservation failure. This does not close
the separately failed specialist/lineage scenario. The specialist fixture is
synthetic GET projection, not persisted qualification or B1 remediation proof.

All 12 browser/database container IDs are absent after cleanup. Chromium and
PostgreSQL images are retained. No builds, downloads, security changes or source
edits outside the approved harness occurred. Source/artifact preservation passed.
Remaining acceptance dependencies include the harness skillId correction and
affected verification, B1 and persisted specialist/lineage fixtures, live OAuth,
assistive technology and real clipboard/spreadsheet interoperability.
Foundation remains production-ineligible. No application defect was established.
No automatic second correction or rerun cycle was started.

## Final sandbox integration and execution, 2026-12-16

This entry supersedes the earlier environment proposals. UI-5 remains OPEN.
The browser-only profile is acceptance/browser-seccomp.json, exact SHA-256
864dd32cbf751b56e2678926a3a6a39339081dcdd364fa19dcd0894bb5598246.
seccomp-provenance.json binds it to Engine 29.9.3 arm64 commit 70efc0e,
moby/profiles/seccomp v0.2.4. The only additions to the official default are
clone, setns, unshare and chroot permissions. Zero outer capabilities, NNP,
network none, read-only root and private IPC remain required. PostgreSQL's
default security profile is unchanged. This increases the available namespace
and chroot syscall surface without granting container capabilities.
The exact effective Docker profile is validated and raw inspect evidence saved.

sandbox.mjs strictly checks the five named fields, rejecting absent, duplicate,
negative and ambiguous values. Browser launch saves structured CDP version,
raw sandbox text, parsed fields and screenshot before application navigation.
All 9 focused harness tests passed, including positive/negative parser cases.
Syntax and whitespace checks passed.

Evidence root: /private/tmp/ui5-final-execution
- Corrected preflight PASS, process exit 0. Chromium 156.0.8078.149 reports
  Namespace layer 1, PID/network namespaces, Seccomp-BPF and TSYNC enabled.
  Isolation and privileges before and after passed.
- One integrated invocation, process exit 1. No retries or source fixes.
- Inventory: 26 PASS, 4 FAIL.
- Required/preferred/alternative/unknown: each 3 PASS.
- StrictMode: 7 PASS.
- Total: 45 PASS, 4 FAIL across 49 assertions. No fixture was skipped.
- Activation failure: query.action is read from a log entry without query.
  Fixture-control entries intentionally have no query; this is a harness defect.
- Stale-assessment-discard: the test waits for count+1 POSTs and subsequently
  expects count. Actual 12 vs 11 exposes a contradictory harness assertion.
- Specialists/lineage: timeout locating Edit LANGUAGE. Scenario uses synthetic
  GET projection, not genuine specialist/remap database persistence. Cause remains
  unresolved; later steps within that check were not reached.
- Storage getter: timeout waiting for the editor select. Exact cause unresolved.
  The separate storage-setItem reservation check PASS proves an enabled Save
  click, explicit reservation error and zero POSTs.

| Finding | Final executed evidence |
|---|---|
| F1 | PASS: isolation, native sandbox, image identity, network-assets in all six fixtures |
| F2 | PASS in strict activation-inspection: lost response, exact replay, one seed/calculation set |
| F3 | PASS: final interception/network checks in all fixtures |
| F4 | PASS: deterministic cohorts-filters and nonempty archive/decisions |
| F5 | PARTIAL: reservation failure PASS; throwing getter check FAIL |
| F6 | PASS: per-phase snapshots, profile, browser/artifact/backend identities and checksums |

Both reports, report retry/recovery, export/download, decisions and exact replay,
D7/N3, context changes and authority/logout checks have passing rows. Failed
scenarios are not acceptance. No application defect is established by the current
failure summaries. Further diagnosis must preserve these failed logs.
All 12 acceptance browser/database containers were absent after cleanup.
The verified Chromium and PostgreSQL images remain local; no build/download here.
Source and unchanged production-artifact preservation checks passed.
UI-5 still requires resolution of these four failures, real specialist/lineage
acceptance including B1, live OAuth/session acceptance, assistive technology and
real clipboard/spreadsheet interoperability. Foundation remains ineligible.
No production, backend, application source, commit, push or release action.

## Correction batch F1–F6 and proposed run

**Execution pending owner approval.** The matrix below describes the earlier
runs only. Their files and failed results remain under /private/tmp/ui5/evidence.
Incremental evidence lives under /private/tmp/ui5-followup/evidence.
No browser, container, VM, build, download or external probe is part of the
correction checks.

| Finding | Implementation | Still to prove in the six-fixture run |
|---|---|---|
| F1 | isolation.mjs checks the approved image and exact root-owned ELF, refuses wrappers, vendor paths, writable ancestors and links. Checks kernel state before version execution and again before each fixture and at finish. | Capture the Docker configuration, isolation receipt, binary, CDP and image identities. |
| F2 | seed.py adapts only the fixture namespace. Every activation still reaches the pinned handler. The first matched fresh receipt runs the original seed. Only the exact replay of that request, revision and identical seed skips the duplicate fixture step. SQL errors propagate. | strict activation-inspection requires one lost 503, inspection, same-body 200 with replayed=true, confirmed UI, released slot, one event and the same two source calculations before and after retry. |
| F3 | interception.mjs records method, sanitized path, protocol code and reason. Only invalid interception ID -32602 on an allowed URL with a matching unambiguous Network request and canceled loadingFailed can be tolerated. Events may arrive in either order. | Inspect per-phase interceptions and failures. The previous failure has no retroactive cancellation credit. |
| F4 | filters.sql adds local board and historical fixtures and dated observations after the real decision replay. Checks independently reset filters, exact ordered DOM IDs, server IDs, both counts, totals, dates, empty results and both nonempty cohorts. | Verify real cohort predicates, archive 88005, decision 88001, chronological reversal and combined filters with PostgreSQL. |
| F5 | Separate the throwing getter (already disabled) from a setItem failure for the pending key. Require enabled Save, a click, one failed reservation, exact visible editor status, no lease and no POST. | Rerun both mounted states. The earlier broad text match proves neither. |
| F6 | evidence.mjs snapshots harness bytes and build inputs at the start and per phase. browser.json, phase.json and SHA256.json bind identities, result rows and artifacts. Existing output directories are rejected. | Preserve the complete output including failed phases. Attach the command log and Docker evidence separately. |

New assertions also cover the decision count delta after replay, StrictMode
source/quality/yield and market rendering, horizontal keyboard scrolling,
Previous, Retry and Reload focus. Recheck the previously unexecuted Agile
event count, stale conflict/discard, revision mismatch on continuation and
GET-only specialist and remap cases. Real specialist persistence and B1
still require suitable backend fixtures. Assistive technology, live OAuth,
real clipboard/spreadsheet acceptance and existing release gates remain open.

### Docker Desktop isolation and resources

The Docker proposal supersedes the separate Linux guest plan. See
/private/tmp/ui5-docker/evidence for this incremental change. No container
runtime result is claimed. The existing Mac has Node 24, node_modules, dist,
the UI-5 venv (boto3 1.43.123, PyJWT 2.15.1), and the backend Git object.
The owner confirmed Docker Desktop and postgres:17.11-alpine. The prior
local ID is pinned in desktop.mjs. Reconfirm ARM64 and ID before use.
The local settings file lists 14 CPUs, 4096 MiB RAM and 61035 MiB disk
capacity for Desktop. Capacity does not establish available free space.

- Host runs the reviewed Node controller, loopback-only server, pinned
  Python fixture and Docker CLI via the local Unix socket. These trusted
  processes are outside the guest network boundary. The Mac itself is
  not disconnected. Run from a clean environment with no account secrets.
  Only the browser and database run in containers. Neither receives the
  Docker socket, host mounts, host networking, source checkout or credentials.
- Each fixture creates a read-only Linux ARM64 browser container by image ID,
  UID 1000, no capabilities, no new privileges, default Docker seccomp,
  private IPC, no published ports, network none. Docker inspect verifies the
  stopped configuration and the running container. The guest checks its live
  boot against the independently sampled container boot, PID 1 network
  namespace, loopback interfaces and routes, effective privileges, real
  distribution ELF path, ownership, hash and version. The host checks these
  again before database startup and at browser teardown. CDP checks the
  reported version and requires namespace and Seccomp-BPF sandbox evidence
  from chrome://sandbox/ before the Python fixture starts. No external probes.
  If default Desktop policy blocks user namespaces or evidence is unavailable,
  stop and retain the exact diagnostic. Do not disable sandboxing or relax
  Docker privileges. No such blocker has yet been demonstrated.
- Separate docker exec pipes carry CDP and a byte relay. The relay can
  connect only to the fixture's fixed 127.0.0.1 port. The guest cannot
  supply a destination. Browser HTTP, cookie, origin, CSRF and interception
  checks remain active. Only the known TSV path is read back via exec.
  database.py adapts the pinned launch at the Python subprocess boundary,
  using the pinned local image, network none and Docker inspection before
  migrations. SQL and grants remain the backend's. The browser never has
  direct access to PostgreSQL. Strict uses an in-memory development bundle.
- Six sequential browser/database pairs, two containers at a time.
  Browser 2 CPUs, 1536 MiB, 256 PIDs, 256 MiB shm and 512 MiB temporary
  filesystem within its memory budget. PostgreSQL 1 CPU and 768 MiB.
  Reserve 3–5 GiB free Docker storage and 1 GiB for host evidence.
  Allow 20–30 minutes for the fixtures plus image preparation. Estimates only.

### Separate approvals and commands

1. After approval, resolve the linux/arm64 manifest digest and compressed
   layer sizes for node:24.10.0-bookworm-slim and the signed Debian bookworm
   ARM64 Chromium package version, dependencies and download sizes. Check
   local image metadata and disk first. No additional Desktop VM or Mac
   installation. Budget roughly 200–500 MiB network for a cold disposable
   build including APT indexes and fonts. Exact sizes and availability are
   unknown offline. Record the approved digest, exact package version,
   independent executable digest from the verified package and numeric
   Chromium product version before accepting a browser image. No floating
   tag or opportunistic dependency installation in the acceptance run.
2. Only after build/download approval, use a Dockerfile-only build context.
   Keep the build log and compare its ELF checksum with the package pin.
   Review the resulting image ID. No registry push.

~~~sh
docker build --platform linux/arm64 --progress=plain \
  --build-arg NODE_BASE="node:24.10.0-bookworm-slim@sha256:${ARM64_DIGEST:?}" \
  --build-arg CHROMIUM_PACKAGE="${DEBIAN_VERSION:?}" \
  -t ui5-local:arm64 - < acceptance/Dockerfile
docker image inspect ui5-local:arm64 postgres:17.11-alpine \
  --format '{{.Id}} {{.Architecture}} {{.Size}}'
~~~

3. After separate execution approval, use a fresh private output directory
   name. Run from the reviewed frontend worktree with the previously verified
   dist hashes or separately approve a rebuild if they differ. Start the
   first fixture with all preflights enabled. A failed startup stops further
   fixture launches. Capture exit code and stderr outside the new directory.

~~~sh
set -eu
umask 077
export UI5_BACKEND=/Users/alex/Java-Projects/job-agent
export UI5_PYTHON=/private/tmp/ui5/venv/bin/python
export UI5_OUT=/private/tmp/ui5-desktop-run-01
export UI5_IMAGE="${APPROVED_IMAGE_ID:?}"
export UI5_CHROMIUM_SHA256="${APPROVED_ELF_SHA256:?}"
export UI5_CHROMIUM_VERSION="${APPROVED_PRODUCT_VERSION:?}"
test "$(git rev-parse HEAD)" = 0e071ab2038dae228d9afeedff14bc9d5d4a4384
git -C "$UI5_BACKEND" cat-file -e 'dbeee47e7ca0d13724c55c132c6943fd27683a95^{commit}'
env -i HOME="$HOME" PATH="$PATH" UI5_BACKEND="$UI5_BACKEND" \
  UI5_PYTHON="$UI5_PYTHON" UI5_OUT="$UI5_OUT" UI5_IMAGE="$UI5_IMAGE" \
  UI5_CHROMIUM_SHA256="$UI5_CHROMIUM_SHA256" UI5_CHROMIUM_VERSION="$UI5_CHROMIUM_VERSION" \
  node acceptance/run.mjs inventory required preferred alternative unknown strict
~~~

Keep each phase snapshot, sandbox.txt, phase.json, database.json, screenshots,
requests, browser.json and SHA256.json private. A failed preflight may have
only partial evidence. No automatic retry. The runner removes its browser
by ID in finally. The fixture stops its auto-removed database and anonymous
volume. On interruption inspect the specific IDs and use docker rm -fv only
for verified leftover UI-5 containers. After evidence review remove the
dedicated image tag with docker image rm ui5-local:arm64 after checking its
ID. Build cache can remain in Desktop. Never prune shared caches, volumes
or the existing PostgreSQL image. No workflow or promotion changes.

## Historical execution evidence before F1–F6

- first: image inspect, offline npm ci, typecheck, npm test (444 passed,
  including 110 imported, zero skipped), build and check:artifact all exited 0.
  npm run acceptance exited 1 before startup because the earlier venv was
  missing package sources. Recreated a private venv from 11 cached wheels
  with pip --no-index and the pinned backend test-requirements.txt. Real
  boto3 1.43.123 and PyJWT 2.15.1 imported. No package download.
- second and third exited 1 at nested sandbox initialization and DevTools
  timeout. A native arm64 Node/Chrome probe timed out on cookie setup.
  Disposable macOS mock keychain fixed that probe. Production-build tests
  used native Node 24.24.0, build and development used x64 Node 24.10.0.
- production exited 1. All four selector cases passed. Inventory had DOM
  serialization failures. mounted2 corrected boolean checks but raced a
  disabled recovery control and exposed the INSERT wrapper issue. dev failed
  before bootstrap with a blank Vite middleware page. Its cause is unresolved.
- mounted3 inventory exited 1, 26 of 27 checks passed. dev2 strict exited 1,
  4 of 6 passed. The entire chain never passed. Earlier successful checks
  have separate source receipts. Same app sources and production dist hashes
  across production, mounted3 and dev2. See reconciliation.log for request
  hashes. The wrapper stopped before whitespace on failure. Final whitespace
  and patch checks were performed separately.
- After these runs, fixed missing direct binding in the stale assessment
  scenario, added a D7 event count, continuation, specialist and lineage
  probes and added the browser isolation preconditions. Only syntax, offline
  evidence reconciliation and whitespace checks cover these last edits.
  No installed Chrome relaunch after discovery of updater traffic.

## Historical acceptance matrix before F1–F6

PASS applies only to the named observation. Unless noted, evidence is
mounted3/inventory under the mounted directory. Synthetic mutations are
labelled in requests.json. FAIL records an observed failed check, BLOCKED
an unmet dependency and NOT RUN an outstanding check.

| Contract | Status | Executable evidence or outstanding requirement |
|---|---|---|
| UI-1 shared runtime, routes, titles and profile | PASS | startup-routes, profile-demand, reports. Four routes, Back/Forward, stored sign-in-view return and three revisits with one inventory read each. |
| UI-1 session boundaries | PASS | access rejects missing cookie and missing CSRF. logout, storage, authority, refresh-contention and stale-report. Replacement, expiry and refresh contention use injected responses. |
| UI-1 U3/U6 and live identity | NOT RUN | Real provider return to every hash, stale return across runtimes, first-paint flash, two live accounts, tab contention and genuine token expiry. |
| UI-2A lists | PASS | cohorts-filters and short-vacancy-page. All cohorts, combined filters, oldest, committed date events, reset, two distinct IDs with totals and Previous. Bridge limits actual SQL reads to one row. |
| UI-2A native input and presentation | NOT RUN | Native picker, segmented keyboard completion and clearing, no late GET after incomplete edits, every sort and responsive focus across all filter permutations. |
| UI-2B decisions | PASS | decisions and conflict. Two reasons, save, history load, edit, filtered-out recovery, lost 201, same-body 200, injected 409, context refresh and explicit retirement. |
| UI-2B and UI-1 interop | NOT RUN | Bidirectional mounted legacy-to-React retained operations, comparison of every rendered history reason, history continuation. Imported and adapter tests alone are insufficient. |
| UI-2C exclusion | PASS | production/required, preferred, alternative and unknown, 3 checks each. Only required zero excludes. Source switch restores 2 normal and 0 excluded. Persisted calculation fixtures, no scorer execution. |
| UI-2C corrections, D7 and N3 | PASS | D7-assessment and D7-override-N3. Conflicting save blocked in each direction, override left in flight on navigation, explicit replay, pending comparison, single override event delta. |
| Exact retry evidence | PASS | Four original/retry pairs have identical serialized body SHA-256 including request identity and revision. Three Skills receipts report replayed=true. Migration and override event deltas were one. Decision replay returned 200 after committed 201. |
| Additional D7 and evidence pages | NOT RUN | Independent event count for Agile and per-request decision history count, continuation-context revision invalidation, positive later-page correction, duplicate recovery-card return focus. |
| UI-3A inventory and repeated demand | PASS | profile-demand, inventory-bookmark. DE/AT/ALL, 32 skills, page two restored, Next and Cancel focus, draft and scope lock, narrow viewport. |
| UI-3B stale revision and discard | FAIL | stale-assessment-discard failed in the harness before submit because direct was missing. Corrected binding needs an isolated repeat. |
| UI-3B additional interaction | NOT RUN | Failed discard keyboard return, read supersession, delayed retry with replacement lease and assistive announcements. |
| UI-3C editor and links | PASS | migration-replay, zero-link-return, telegram. Inline adjacency, zero draft, return focus, real source revision accepted, stale link rejected, no automatic reopen. Agile with Soft submitted and replayed. |
| UI-3C specialist inputs | NOT RUN | specialists-and-lineage adds GET-only synthetic language, certificate, education and lineage cases. No specialist seed or persisted specialist acceptance. |
| UI-3D matching | PASS | migration-replay and activation. Explicit Kotlin level 3 from GOOD, one migration history event, activation result focus, priorities endpoint returned one row. |
| UI-3D B1 | BLOCKED | No lineage dictionary release until backend exposes v2-only predecessors and resolves outdated combined legacy/v2 assessments. Never infer identities. |
| UI-3D remaining panel checks | NOT RUN | Priority editor, reload after save, multi-page priority ordering, already-active and failure focus, connected remap acceptance. |
| UI-3E export | PASS | export-download, export-clipboard-double, keyboard-cancel-export. Denied clipboard double, actual 33-line TSV, paging/reload and URL revocation. Synthetic formula and newline, 224 HTML cells, escaping, keyboard Cancel and interruption. |
| UI-3E live interoperability | NOT RUN | Real clipboard permission dialogs, Word, Excel, platform downloads and screen reader behavior. |
| UI-4 reports | PASS | reports, wake, yield-restart, stale-report. Real quality, yield, periods, geography, profile changes and market read. Injected concurrent waking responses, denied quality and retry, shortened duplicate yield and restart at offsets 0,1,0, late response cancellation. |
| UI-4 remaining | NOT RUN | Full period/geography/profile cross product, expanded tables, evidence and notices for nonempty real samples, safe and unsafe links with positive controls, transient continuation and capacity retry mounted. |
| Mounted accessibility | PASS | inventory-bookmark, keyboard-cancel-export, zero-link-return and activation focus. No viewport overflow at 390 CSS pixels in tested Skills and report views. |
| Accessibility remainder | NOT RUN | Assistive technology, all live announcements, complete tab order, physical devices, keyboard report table scrolling, Retry/Previous/Reload focus. |
| StrictMode | PASS | dev2 access, startup-routes, inventory-bookmark and strict-export including offsets 0,20,0. |
| StrictMode activation inspection | FAIL | Mutual inspection/export locks were exercised. Exact activation replay reached backend fixture skills_v2_browser_server.py:92–118, which reseeds calculations for every successful activation response. Duplicate skill_match_dependency_identity aborted response. The frontend fixture adapter now guards this seed, awaiting execution. No production handler defect established. |
| StrictMode request interception | FAIL | dev2 network-assets recorded a failed CDP interception. Cause unresolved. |
| Host network isolation | FAIL | Native updater exchange. Page checks cannot certify host egress. Require an isolated repeat. |
| Release | BLOCKED | Independent review, outstanding acceptance, PR CI, Sonar, real compatibility and approval gates remain. No production actions. |

Review the fixture boundary, isolation guard, decision INSERT adapter, replay
evidence and remaining matrix gaps. No release or UI-5 closure is requested.
