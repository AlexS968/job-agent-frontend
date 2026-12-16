# UI-4 — Native React reports

Branch `codex/frontend-react-reports` starts at verified local main and origin/main
`6e9eb3f66db0f02b7d1964ca9433fd624daee320`. Uncommitted for independent review.

## Architecture decision

The owner approved native React and TypeScript for both reports. This supersedes
the legacy host/dispose strategy in FRONTEND_EXTRACTION_PLAN.md and the historical
UI-1 handoff. No consumers of ScreenServices or LegacyReportMount remained.
The unused src/app/contracts.ts was removed. Vacancies, Skills, Source Report and
Market Analysis now all render through React. The shared JavaScript session,
read-recovery and retained-write helpers remain in use. No legacy DOM renderer
is mounted or imported into the entry graph. Imported reference assets and tests
are unchanged. Existing report styles provide horizontal scrolling and responsive
controls.

## Released parity and contracts

References are infra/page/lambda/app.js, index.html, style.css, the imported
presentation and session tests, and backend handler.py and V30 at local backend
main `dbeee47e7ca0d13724c55c132c6943fd27683a95`.

| Released behavior | React implementation in src/features/reports |
| --- | --- |
| loadSourceReport, renderSourceReport, reportRow | SourceReport.tsx and contracts.ts. GET /source-report with days 30 or 7 and geography ALL, GERMANY, AUSTRIA, REMOTE_EUROPE, REMOTE_WORLDWIDE or UNKNOWN. Default 30 and ALL. Server order, unique total, overlap, channel-only counts, current DE/AT shortlists, policy evidence and employer expansion with truncation notice. |
| renderEnrichmentStatus and actionable notices | SourceReport.tsx. Pending and oldest observation, budget checkpoint timestamp, confirmed credits, held records and specific operator warnings. Missing status and missing checkpoint are explicit. No live balance inference. |
| loadQuality | Diagnostics.tsx. GET /quality with the selected profile. Exclusive funnel, overlapping evidence, small sample warning, version comparison summary and source versions. Example links use the existing HTTPS validator and opener isolation. |
| loadYield | Diagnostics.tsx. GET /yield with profile, offset and limit 20. Append server-ordered pages at actual nextOffset including shortened pages. Show pageLimitReached. Keep earlier rows on a transient failure and retry the failed offset. Drop private rows on access denial. |
| loadMarketAnalysis and renderMarketAnalysis | MarketAnalysis.tsx. GET /market-analysis. The server selects the last two completed Europe/Berlin months. Validate consecutive month identities and pair dimensions by stable IDs and matching labels. Preserve numeric zero for totals and geography and describe zero source counts as no stored observations. Show per-month board evidence, truncation, unknown coverage and withheld trends. |

The server owns eligibility, grouping, filters and counts. Advertised geography
does not establish eligibility. Invalid counts, incomplete comparison identities
or unexpected coverage fail the affected section without synthesizing zeroes.
No client clock selects months. No write path or provider request was added.

## Lifecycle

App.tsx mounts reports only in the authenticated outlet. Filter preferences
survive profile changes within a session. The report outlet remounts on
navigation, profile and authority changes. Summary filters replace only the
summary read. reads.ts and shared.tsx use separate section states with UI-1
runRead, protected transport, no-store reads and the existing shared database
wake-up and retry budget. Duplicate pending clicks are ignored. Cleanup aborts
the section and fences late completion. UI-1 also cancels transport slots on
route and session changes. No report-owned global listeners or storage.

## Original verification before F1/F2

All commands exited 0 on the first run. Before and after manifest SHA-256
`197b01ad0d1c5ba70239ac4731a7e61cc7217400f31383ec63d1de05b2d03358`.
Only this handoff was added afterwards. Local evidence is under
`/private/tmp/ui4/evidence/` including first/results.json and per-command logs.

| Command | Result |
| --- | --- |
| npm ci --ignore-scripts --offline | Installed from local cache |
| npm run typecheck | PASS |
| npm run test:reports | 18 passed |
| npm run test:shared | 66 passed |
| npm test | 443 passed across 13 groups including both focused groups and 110 imported tests. No failures, cancellations or skips |
| npm run build | PASS |
| npm run check:artifact | PASS, index.html, .vite/manifest.json, assets/index-C8JYqbMO.js and assets/index-CNwlt4YZ.css |
| git diff --check | PASS |

The receipt also records new-file whitespace, the reverse patch check, source
and artifact hashes. The local suite uses synthetic data. Static rendering
injects runtime snapshots at the context boundary. Separate transport tests
exercise actual UI-1 cancellation against simulated responses. No connected
browser, live account, PostgreSQL, remote CI or Sonar result is claimed.

## F1/F2 focused correction

- F1. A repeated source invalidates the accumulated yield rows and cursor.
  The user sees an inconsistency message. Only explicit Retry requests offset
  zero, replacing the rejected sequence. The regression checks offsets
  0, 1, 2, 0, 1 and a source shared between the old and new sets. Ordinary
  transient failures still retry the same offset. Access loss still clears
  private data. UI-1 cancellation and authority checks are unchanged.
- F2. App sets document.title from the current route label in a layout effect.
  Initial navigation and history updates use the existing navigation snapshot.
  No additional global listeners were added.
- The focused run used installed dependencies. npm run typecheck,
  npm run test:reports (19/19), npm run test:shared (66/66) and git diff --check
  exited 0 with no test skips or failures. Only this handoff changed after
  execution. See /private/tmp/ui4-followup/evidence/ for the incremental diff,
  tracked and untracked whitespace results, source hashes and logs.
  The previous 443-test run remains separate. Full regression, build,
  artifact checks and Sonar are reserved for PR CI.

## UI-5 acceptance

- Mount the application at each direct hash. Verify Job Agent Vacancies,
  Job Agent Skills, Job Agent Source Report and Job Agent Market Analysis
  as browser titles on initial load, route changes and Back/Forward.
- Start /source-report, /quality and /yield together against a slowly
  resuming database. Check shared wake-up feedback, independent success or
  timeout, explicit retries, and cancellation during profile or route changes.
  Exercise duplicate continuation recovery and a transient same-offset retry.

- Exercise real OAuth return to both hashes, Back/Forward, sign-out, account
  changes and StrictMode cleanup during delayed requests. Check no stale data,
  abandoned subscriptions or duplicate visible rows.
- Compare protected handler and PostgreSQL results for all periods, geographies,
  profiles, partial pages, empty samples, notices and completed months. Exercise
  waking database, independent errors, access loss, capacity and manual retry.
- Check keyboard focus, announcements, wide tables at narrow widths, employer
  expansion, month boards, safe outbound links and return navigation.
- Verify retained decisions, D7/N3, Skills recovery and export across all four
  screens. B1 remains a separate backend dependency before lineage dictionary
  release. Foundation remains production-ineligible.
