# Job Agent AI Frontend

## Independent delivery (F1)

Routine deployment is authorized by a green PR merge to protected main. The
single CI/CD workflow builds and validates the artifact, checks compatibility
with the deployed backend, then uses a main-only OIDC environment to publish
immutable assets and a conditional pointer. See [direct delivery and recovery](docs/ARTIFACT_DELIVERY.md).
The F1 implementation is pending review and the verified B1 transition.


Vacancies, Skills, Source Report and Market Analysis use React and TypeScript
with one cookie-session owner, protected transport and retained-write compatibility
layer. Foundation remains ineligible for production promotion.

The React header renders the brand mark as inline SVG. It requires no
backend image route, additional asset file or CSP exception. Publish this
version before retiring the legacy page assets in the backend.

## Local development and checks

Use Node.js **24.10.0** (pinned in `.node-version` and `package.json`).

```sh
npm ci --ignore-scripts
npm run dev
```

Open the localhost URL printed by Vite. Session/config/auth requests use the same
origin; use an isolated synthetic backend fixture for local authenticated checks.
No production proxy is configured. Without that API the shell reports unavailable
session/configuration instead of inventing account data. Four hash routes are wired;
Germany/Austria remain evaluation profiles. Skills gets its own scope UI in UI-3.

```sh
npm run typecheck
npm test
npm run build
npm run check:artifact
```

`npm test` runs the unchanged four imported Node suites, foundation tests, the
released session/recovery assertions against their new ESM adapters, and focused
UI-1 tests. Native Node 24 type stripping runs the pure TypeScript controllers.
The 110 imported tests exercise the retained JavaScript behavior with synthetic
transports/DOM. They do not prove React-screen parity or live acceptance.

The initial `infra/` source and fixtures were copied from the released
[backend revision](https://github.com/AlexS968/job-agent/tree/83306863aba9a7cc5f7b12fcc4e0ca2ed7960e10).
They remain unchanged and are not bundled into the preview.
The imported browser journeys require matching backend test servers; they are
not wired into this foundation CI. Verify cross-repository Actions access and pin
the backend revision before connecting those scenarios. No production transport
or credentials belong in a fixture.

## Module boundaries

Create directories when their first implementation arrives, not as empty placeholders.

| Area | Ownership |
| --- | --- |
| `src/app/` | React shell, screen navigation and active profile. Screens communicate through the shell. |
| `src/session/` | One session owner for all four React screens; identity, CSRF, expiration and logout lifecycle. |
| `src/api/` | Shared transport using that session; common read cancellation/error handling and exact write/recovery contracts. |
| `src/features/vacancies/` | Vacancies React screen; no direct access to Skills internals. |
| `src/features/skills/` | Skills React screen; no separate session or independent write transport. |
| `src/features/reports/` | Native React Source Report, diagnostics and Market Analysis with independent protected reads. |

There is one React entry, `src/main.tsx`, with `StrictMode`. The foundation uses
Vite's JSX/TypeScript build and strict TypeScript checking, without a router framework or
additional UI/test framework. Legacy scripts are not loaded by `index.html`.

### Routing migration contract (F2)

The shared UI-1 shell implements four hash routes: `#vacancies`, `#skills`,
`#source-report` and `#market-analysis`. An empty or unknown hash opens Vacancies.
Preserve direct links, browser Back/Forward and return to the requested screen
through the existing `sign-in-view` sign-in handoff. Paths such as `/vacancies`
remain API routes; they are not React screen routes. Hash routing is a migration
contract implemented by UI-1; screen rendering is still a later increment.

### Session, exact retry and cleanup migration contracts (F3)

The shared UI-1 session/transport owns account/session boundaries, CSRF and sealed
pending-write storage. The first React release must read and write the existing
`sessionStorage` keys and record formats for both decisions and Skills. Preserve
owner binding, and profile/vacancy binding wherever the original contract has it,
along with existing storage limits and rejection of corrupt records. Reuse the
retained browser-session/read-recovery behavior until its replacement is mapped
and tested.

An exact retry uses the original UUID, revision and serialized payload, including
its original scale. Switching frontend versions must not lose the retained record,
reconstruct its payload or assign a new UUID. Matching current values do not prove
that an uncertain write succeeded; navigation/unmount must not discard or replay
it. Feature components must not create parallel session owners or automatically
rebase uncertain requests. Preserve the `job-agent-vacancy-sort` preference key,
its existing storage location and format. Logout/account changes fence late
responses across all screens.

UI-4 supersedes the earlier report mount/dispose plan. Both reports use the
shell's authenticated outlet and transport. React cleanup cancels reads on
selection or context changes without touching retained writes. Connected
StrictMode and cross-screen acceptance belongs to UI-5.
See [UI4_HANDOFF.md](docs/UI4_HANDOFF.md) for the report contracts.

## Static artifact and CI

`dist/` contains only the new shell: `index.html`, hashed JS/CSS assets and
`.vite/manifest.json`. Vite uses relative asset URLs. `npm run check:artifact`
checks the single HTML entry, its emitted module/CSS references, manifest
imports and the exact file inventory. Missing, external, unsafe or unlisted files
fail validation. Hashed asset names may change between builds; the manifest is
the source of truth. No deployment, backend rewrite or hosting configuration is
part of this PR.

### Independent delivery and same-origin contract (F1)

The frontend is released independently of the backend while retaining the current
site origin shared with the API and its session. Serve HTML at `/` with
`Cache-Control: no-store`; preserve the existing CSP. Vite's hashed `dist/assets`
files are build output, not a new public `/assets/*` route contract. Production
release preparation must map those files and HTML references to existing routes,
for example `/app.js?v=<release-id>` and `/style.css?v=<release-id>`.
The release artifact contains exactly one JS entry and one CSS file, with no
code splitting, dynamic imports, or emitted asset files such as fonts or images
from CSS `url()`; serve images through existing routes such as `/?asset=brand-icon`.

Upload immutable version files to S3 and verify them before atomically switching
the active-version pointer. Keep the previous version available to open tabs and
for rollback, including its version-specific asset URLs. Fallback static files
remain packaged with the current API. A versioned JS or CSS request serves the
exact requested version or fails with 404 or 503, and packaged fallback serves
only its own index and matching assets as a complete set. Delivery implementation is a separate task;
this PR defines the contract without changing hosting, API routes or CSP.

PR and main-push Actions run the stable **Frontend CI** job: `npm ci --ignore-scripts`, typecheck,
all Node tests, build and artifact check. After its first successful remote run,
the owner adds **Frontend CI** as a required main check. Local results do not prove
remote CI or browser compatibility. The foundation review precedes screen migration.

Candidate publication and its production boundary are documented in
[ARTIFACT_DELIVERY.md](docs/ARTIFACT_DELIVERY.md).

### Shared compatibility code after UI-1

The imported backend snapshot at PR #3 head `517e6a82a4f2e2768a7e1e209eb7602a9604ed69`
remains the historical migration reference, not a second editable implementation.
`infra/page/lambda/browser-session.js` owns the classic/CommonJS session contract;
`infra/page/lambda/write-validation.js` owns retained-write validation and canonical
serialization. Thin ESM adapters expose those same functions to React. Vite bundles
only these two helpers from the imported directory, never the legacy app renderer.
The legacy renderer now consumes shared validators; its archived HTML and Node/VM
test setup load that dependency before app.js. Those fixtures are not a production
fallback package or a request to add a backend route. The production artifact still
has exactly one JS and one CSS. Imported test assertions are retained unchanged.
