# Verified frontend candidate publication

## December 18, 2026 — direct publication

F1 replaces cross-repository promotion with same-run publication after protected
main CI and the exact Sonar check. The unprivileged build validates the Vite
manifest and prepares versioned assets with release version and SHA-256
identity. The unprivileged connected probe checks actual backend production
revision using the frontend-owned journey and a loopback-only browser sandbox.
Before publication, the production environment job freezes the backend journal
revision and pointer/ETag. A changed backend requires an additional unprivileged
probe. The final job obtains the scoped OIDC role, verifies same-run assets and
report, creates immutable objects and conditionally updates the pointer. No npm
installation or build happens in either privileged job. Failed smoke/overlap
restores only the previous verified immutable pointer using its exact ETag.

Use the original run's **Re-run failed jobs** when a pointer write has an unknown
outcome. The deploy job consumes the exact context, release and compatibility
artifact names emitted by their producing jobs, retaining the original bindings.
If the backend changed or a pointer conflict made the frozen context stale, first
confirm readback has resolved any previous pointer mutation. Then use **Re-run all
jobs** while that revision remains current main. The new attempt uses distinct
artifact names and obtains fresh compatibility and context; it cannot overwrite
prior attempt evidence. The freeze waits up to 30 minutes for the backend lock,
within a 40-minute job and a 60-minute credential lifetime. A new main merge is a
new release. A backend baseline marked `recovery_required` blocks publication
until the verified forward fix completes. Manual emergency recovery dispatches the same workflow
on `main` with `restore_version` equal to an existing immutable version and runs
fresh connected compatibility before any conditional switch. This does not
require legacy admission/signing APIs. The `FRONTEND_AUTOMATION_ENABLED` switch gates
production publication. The [delivery record](https://github.com/AlexS968/job-agent/blob/47ab888508b859159064c45d56143eed50f8c024/docs/PROJECT_HANDOVER.md)
covers the rollout and the verified restore. See the [release diagram](DELIVERY.md)
for the current path. The archive publication contract below is historical.

## Browser icon delivery

Deploy the compatible backend before publishing this frontend. The Vite build
renders the shared BrandIcon into favicon.svg. The unversioned HTML and all
asset bytes determine the release version before rewriting the HTML URLs.
Hash the final bytes of index.html, app.js, style.css and favicon.svg. Serve
the declared icon at /?asset=favicon&v=VERSION on the current origin. A browser
request for /favicon.ico is independent and can return 404.

Restore either inventory through restore_version. Legacy HTML requires just
the original three objects. Icon-bearing HTML must have the corresponding
immutable SVG. Before rolling the backend back to a legacy reader, restore
and verify a three-file frontend first, then hold four-file publications.
Check both public origins, the tab icon and the release hashes after delivery.

## Historical record

The sections below describe the former release process. If a release fails,
see [when to rerun failed jobs or all jobs](#december-18-2026--direct-publication).
For routine releases and emergency restores, follow the
[frontend release and recovery procedure](https://github.com/AlexS968/job-agent/blob/main/docs/FRONTEND_DELIVERY.md#normal-release-and-emergency-frontend-recovery).

Base: `80d6dbfc30c69a1d35a662abe1396e15a2fa3b37`.
Branch: `codex/frontend-artifact-delivery`. No deployment is performed here.

Frontend CI retains its stable name and existing checks. After build and artifact
validation, a main push runs `npm run publish:candidate` and uploads
`.frontend-candidate/` with hidden files included. PR runs do not publish.
Artifact retention is 30 days; already staged production versions have a separate
retention/recovery contract and must not disappear when a CI artifact expires.

The archive contains candidate.json, candidate.sha256, and the exact four files
under dist/. Metadata binds repository ID 1496282955, workflow path, commit SHA,
run ID/attempt, static contract, file sizes/hashes and a bundle digest. The bundle
digest hashes the ordered lines `sha256  path\n`. candidate.sha256 hashes the
exact metadata bytes. GitHub supplies a separate ZIP digest, checked by intake.
No dependencies were added. The imported legacy implementation is unchanged.

This remains a foundation candidate. applicationStage is descriptive, not an
authority to deploy. Backend-controlled exact pair admission and connected API
compatibility evidence are both required for production preparation. Backend
production admission is empty in this increment.

The paired backend implementation is `infra/release/frontend_delivery/` at backend base
83306863aba9a7cc5f7b12fcc4e0ca2ed7960e10. Local rehearsal consumes the same emitted
candidate files. Its synthetic run/deployment evidence does not establish real
cross-repository access or live API compatibility. Production polling, permissions,
static-reader installation and protected promotion require separate review/setup.

A successful backend deployment should publish its verified identity/contract
receipt after production verification and restoration. Frontend compatibility
and candidates then bind that exact receipt, without automatic commits in this
repository. That backend-controller integration is not installed here.

## Executed local evidence (2026-12-14)

Evidence root: `/private/tmp/job-agent-independent-delivery/`.

- `npm ci --ignore-scripts --offline`: PASS; no dependency downloads.
- `npm run typecheck`: PASS.
- `npm test`: imported 110/110 and foundation 16/16 PASS, no skips.
- `npm run build` and `npm run check:artifact`: PASS; one JS + one CSS.
- `npm run publish:candidate`: PASS with explicitly SYNTHETIC run 424242/1
  and frontend source identity 80d6dbfc30c69a1d35a662abe1396e15a2fa3b37.
- Initial backend unit run: 15/15 PASS; initial localhost rehearsal PASS.
- Namespace-correction backend run after moving the package under release tooling:
  `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest infra.release.frontend_delivery.tests.test_delivery -v`:
  16/16 PASS, including unchanged runtime-artifact classification.
- Namespace-correction rehearsal:
  `PYTHONDONTWRITEBYTECODE=1 python3 -m infra.release.frontend_delivery.rehearsal --candidate-directory /Users/alex/.codex/worktrees/frontend-artifact-delivery/job-agent-frontend/.frontend-candidate --output /private/tmp/job-agent-independent-delivery/rehearsal-2`:
  PASS; seven steps, including duplicate poll suppression, stop before approval,
  wrong-approval rejection, exact served hashes after test approval, retained old
  assets, and separately approved rollback to the exact previous site.
- Candidate ID: f4c5e57c91a90a28004c3cb2391346c0d09f9db2fed647738a30286791acaf4c.
- AWS calls / production changes: zero. No test/build failures occurred.
- The duplicate-ZIP negative test intentionally emits Python's duplicate-entry
  warning; rejection is asserted. It is not a skipped/failed check.

The first successful run is preserved in results.json. The namespace correction
moved tooling from infra/frontend_delivery to infra/release/frontend_delivery so
it does not trigger a Java/runtime rebuild through the existing classifier.
The classifier itself is unchanged. Only affected backend tests/rehearsal were
repeated, recorded in affected-results.json. Frontend executable hashes were
unchanged, so its successful evidence is reused; subsequent edits are documentation.
Final-source/preservation/whitespace receipts and exact diffs accompany the logs.

The rehearsal uses a real built frontend candidate and actual delivery/reader code,
with synthetic GitHub and deployed-backend evidence. It does NOT prove real API
compatibility, S3/SDK/IAM behavior, protected GitHub approval or installed scheduling.
Request affected review of publication, validation, journal/context/approval fences
and local serving/rollback. Production hookup and activation remain separately gated.

### Final admission-fenced source

A final contract check extended production environment/policy admission to recovery
and rollback as well as promotion. Added a regression proving that production cannot
reconcile or restore a rehearsal state. Only affected backend checks were repeated:
17/17 PASS in backend-tests-fenced.log; the seven-step localhost cycle PASS in
rehearsal-fenced.log and rehearsal-3/result.json. No failures or skips.
Source receipts: fenced-tested-source.json and final-receipt.json. Previous results
and namespace-correction runs remain preserved separately. Frontend executable
sources remain identical to their successful 110+16/typecheck/build/publish run.
No code changed after this final affected run; only evidence documentation changed.
