# Frontend foundation handoff

Date: 2026-12-14 (Europe/Berlin).

## Source and scope

- Repository: `AlexS968/job-agent-frontend`.
- Branch: `codex/frontend-foundation`.
- Base/unchanged HEAD: `cb37af2753a36b1dc8b987d0e29ced8bf183f4c3`.
- Worktree: `/Users/alex/.codex/worktrees/frontend-foundation/job-agent-frontend`.
- The clean seed at `/private/tmp/job-agent-frontend-seed.tOSbhM` is preserved.
- All imported `infra/` files and `.gitignore` remain byte-identical to the base.
- No backend, infrastructure, production, authentication or save logic changed.
- No commit, push or PR was created. Worktree attachment was attempted; the desktop
  API rejected the attachment. The checkout itself is a valid linked Git worktree.

## Changed files

- `.github/workflows/ci.yml`: PR/main check named Frontend CI, read-only permissions.
- `.node-version`, `.npmrc`: exact Node pin and install settings.
- `package.json`, `package-lock.json`: exact dependencies and reproducible commands.
- `tsconfig.json`, `vite.config.mts`: strict TypeScript and relative static output/manifest.
- `index.html`, `src/main.tsx`: one React entry and StrictMode.
- `src/app/App.tsx`, `src/app/style.css`: minimal responsive preview shell/profile/navigation.
- `scripts/check-artifact.mjs`: manifest, HTML JS/CSS and exact artifact inventory checks.
- `tests/artifact.test.mjs`: nine positive/negative artifact contract tests.
- `README.md`: development, module/session/retry/disposal boundaries and migration limits.
- `docs/FRONTEND_FOUNDATION_HANDOFF.md`: this evidence/disposition.

## Executed commands and results

Environment: Node 24.10.0, npm 11.6.0. Resolved direct dependencies are pinned:
React/react-dom 19.3.1, Vite 8.4.3, TypeScript 7.0.2, parse5 8.1.1,
@types/node 24.19.5, @types/react 19.3.3, @types/react-dom 19.3.0.

| Command | Result |
| --- | --- |
| `npm install --save-exact react react-dom` | PASS |
| `npm install --save-dev --save-exact vite typescript @types/react @types/react-dom @types/node@24 parse5` | PASS |
| `npm ci` | PASS; lockfile reinstall |
| `npm run typecheck` | PASS; repeated after config rename |
| `npm test` | PASS: imported 110/110; artifact validator 9/9; no skips |
| `npm run test:foundation` | PASS: 9/9 after validator correction |
| `npm run build` | PASS; final config has no earlier ESM-loading warning |
| `npm run check:artifact` | Initial FAIL; corrected final run PASS, four files |
| Ruby standard-library YAML parse + job name/permissions/command assertions | PASS |
| `git diff --check` plus changed tracked/untracked text checks | PASS; see receipt |
| Imported-source hashes and unchanged seed status | PASS; see receipt |

Logs, initial failure, command runner/results and final source/file hashes:
`/private/tmp/job-agent-frontend-foundation-evidence/`.
`results.json` deliberately preserves the first run's artifact-check failure;
`final-receipt.json` records final disposition and preservation evidence.
The imported tests were not repeated after changes confined to the new validator,
its fixtures, Vite config extension, its tsconfig include and documentation.

### Failure/correction history

The first real Vite build exposed an incorrect validator assumption: Vite's HTML
entry key is `index.html`, not `src/main.tsx`. Corrected both validator and its
fixtures; reran affected tests/typecheck/build/artifact validation. The application
still has the single `src/main.tsx` React entry. Renamed the config to `.mts` to
resolve Vite's CommonJS/ESM warning without changing imported CommonJS tests.
An optional Python YAML parse was unavailable (no PyYAML); no package was installed.
The available Ruby YAML parser succeeded after replacing an unsupported Ruby
`filter_map` call with `map(...).compact` in the one-off validation command.

## Verified static artifact

```text
dist/.vite/manifest.json
dist/assets/index-CMkKBT98.js
dist/assets/index-zPYi-qyc.css
dist/index.html
```

The validator parses HTML, verifies the single HTML entry, JS/CSS consistency,
manifest imports, local safe paths, file existence and absence of unlisted files.
The retained legacy app, fixtures and tests are not included in the bundle.

## Ownership and next gates

The shell owns navigation/profile. Planned `src/session/` and `src/api/` supply
one session/transport to every screen and legacy report. Sealed retained request
identity/payload/revision/scale must survive navigation and uncertain outcomes;
no retry implementation is replaced here. Reports will own only their isolated
mount and dispose listeners, reads, timers/subscriptions and late callbacks on
leave/logout, without deleting retained writes.

The 110 tests preserve imported behavior; they do not prove React-screen parity.
No actual browser acceptance, remote Frontend CI, cross-repository Actions access,
security scan, deployment or hosting integration is claimed. Imported browser
journeys are intentionally not run/wired until access and backend pinning are
verified. Auditor review of boundaries, session ownership, retry compatibility
and artifact format is required before screen migration. After the first remote
Frontend CI run, the owner configures it as required for main.

## Prepared PR

Title: `Set up the React frontend foundation` (owner-requested title).

```text
Set up a minimal React/Vite/strict-TypeScript shell with one entry and Node
24.10.0 pinned. Add a lockfile, development/typecheck/test/build commands,
static artifact validation, and the PR/main Frontend CI check.

Document shell, shared session/transport, feature and legacy-report boundaries.
Retain all imported JavaScript and fixtures unchanged; no screen, authentication
or save-flow migration is included.

Validation: npm ci and typecheck PASS; imported Node tests 110/110 PASS;
artifact-validator tests 9/9 PASS; build and four-file artifact validation PASS;
workflow YAML/command checks and tracked/untracked whitespace PASS.
The initial manifest-entry mismatch was fixed and affected checks repeated.

Limits: remote CI and React/browser parity are not established. Connect browser
scenarios only after cross-repo access/backend pinning; foundation audit precedes
screen migration. The owner adds Frontend CI to required main checks after its
first remote run. No backend/AWS/Terraform/production changes.

Task: owner's frontend foundation brief, recorded in
 docs/FRONTEND_FOUNDATION_HANDOFF.md and README.md.
```

## PR #1 Sonar correction (2026-12-14)

Reviewed commit/current HEAD: `d5ee1bc56be643eedde6d7f08a4cd2122bcb1f7d`;
branch remains `codex/frontend-foundation`. All corrections remain uncommitted.
The public Sonar API returned all six open new-code issues for pullRequest=1.
The project-status endpoint confirmed Reliability D (4) and Security C (3).

| Rule | Original location | Correction / gate impact |
| --- | --- | --- |
| githubactions:S6505 | `.github/workflows/ci.yml:22` | Disable lifecycle scripts with `npm ci --ignore-scripts`; security vulnerability. |
| jssecurity:S8707 | `scripts/check-artifact.mjs:10` | Remove the caller-supplied CLI directory; use repository-local dist; security vulnerability. |
| jssecurity:S8707 | `scripts/check-artifact.mjs:59` | Same CLI input reached HTML reads; fixed by the same root restriction. |
| javascript:S9382 | `scripts/check-artifact.mjs:69` | Collect independent recursive inventory branches with Promise.all; maintainability only. |
| javascript:S2871 | `scripts/check-artifact.mjs:78` | Use an explicit localeCompare comparator for both inventories; critical reliability bug responsible for D. |
| typescript:S6772 | `src/app/App.tsx:16` | Wrap the label text in a span to remove ambiguous JSX spacing; additional low reliability impact. |

The three vulnerabilities contribute to Security C. These six issues affect new
foundation code/configuration, not imported legacy code, tests or generated output.
No analysis exclusions, suppressions or Quality Gate changes were made.

Added a CLI regression: even a valid caller-supplied artifact directory is rejected
rather than read or reported as verified. Internal fixture-directory injection into
the validator remains available to tests. The production CLI verifies only dist
relative to its own module, independently of the caller's working directory.
The one-JS/one-CSS rule, delivery/routing/retry contracts and imported files remain
unchanged. README installation instructions now match CI's lifecycle-script policy.

Final code checks (Node 24.10.0, npm 11.6.0), each exit 0:

```sh
npm ci --ignore-scripts --offline
npm run typecheck
npm test
npm run build
npm run check:artifact
git diff --check
```

- Imported tests: 110 passed, 0 failed, 0 skipped.
- Foundation tests: 14 passed, 0 failed, 0 skipped.
- Artifact: index.html, .vite/manifest.json, assets/index-DxEaeYWx.js,
  assets/index-zPYi-qyc.css; exact inventory check PASS.
- No test/build failures in this correction pass. Initial browser/web-tool access
  was unavailable; read-only public REST API access succeeded after sandbox DNS
  escalation. No Sonar login or token was needed.
- Source hashes stayed unchanged during execution. Subsequent changes were only
  this evidence append and README command alignment; executable code is identical
  to the tested-source manifest. Final whitespace and preservation checks passed.

Evidence, raw Sonar issues/gate, separate command logs, tested/final manifests and
exact patch: `/private/tmp/job-agent-frontend-pr1-sonar/`.
The earlier foundation evidence above remains historical evidence, not a result
for this correction. No backend, deployment or provider operations occurred.
Only new remote Frontend CI and Sonar analysis on the owner's next commit in the
same PR #1 can establish final Quality Gate success. No remote pass is claimed.
