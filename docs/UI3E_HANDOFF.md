# UI-3E — Skills assessment export

Branch `codex/frontend-skills-assessment-export` starts at verified local main
`7eca57d348df22933da57543040dde66d7ce12b7`. Uncommitted for independent review.
Foundation remains production-ineligible.

## Parity and boundaries

- The released references are `infra/page/lambda/app.js` lines 1210–1303,
  `index.html` and the presentation export tests. They remain unchanged.
  The backend reference is `dbeee47e7ca0d13724c55c132c6943fd27683a95`,
  read_skills, skills_bounded and the V50/V57/V58 inventory projections.
- `Skills.tsx` offers Copy assessments in Inventory and Repeated demand.
  An explicit click reads all inventory identities in the selected scope from
  offset zero, including retained identities. No draft or retained request is
  serialized. Frequency lacks a snapshot revision and stays excluded.
- `export.ts` reuses UI-1 protected reads and UI-3A decoding. It checks actual
  returned progress, unique identities, classification, supported assessment
  values and all four snapshot fields. Up to 51 data pages of 20 rows through
  offset 1000 are supported. A further page fails closed pending a backend
  continuation contract. The extra 0/1 read checks revision, first identity,
  exported first-row values and continuation even for one page or no rows.
  A consistent revision describes the server snapshot at verification time.
- The seven released columns use the existing assessment labels and separate
  legacy years, exact version and notes within Legacy value. Zero, an unset
  level and a specialist fact are distinct. Both formats neutralize spreadsheet
  formulas after NUL removal. HTML is escaped and TSV uses quoted fields and
  CRLF. Combined UTF-8 output is limited to 8 MiB. Clipboard denial leaves
  the complete skills-assessments.tsv Blob available.
- The transport exposes active writes through the recovery coordinator.
  Submission and settlement invalidate export state synchronously. A write
  takes precedence over a read. Activation inspection and browsing share
  the inventory transport slot. The panel and export coordinate that slot.
  Scope, authority, session and route changes cancel reads and revoke
  URLs. A late outcome cannot replace a newer export. Browser clipboard
  writes already handed to the OS cannot be recalled. No export storage,
  logging, POST or external service was added.

## Original verification before F1/F2

All commands exited 0 on the same implementation. The SHA-256 of both
before.json and after.json was
`330c3f80decf69919cb5786b173db4606e3d9aa54a1098e6bbed465c715aac07`.
Only this handoff was added afterwards. Local evidence is under
`/private/tmp/ui3e/evidence/` including first/results.json and logs.

| Command | Result |
| --- | --- |
| npm ci --ignore-scripts --offline | 73 packages |
| npm run typecheck | PASS |
| npm run test:skills-export | 13 passed |
| npm run test:skills-editor | 23 passed |
| npm run test:skills-browse | 16 passed |
| npm run test:skills-recovery | 41 passed |
| npm run test:skills-matching | 16 passed |
| npm test | 422 passed across 12 groups including the focused suites, no skips, cancellations or failures |
| npm run build | PASS |
| npm run check:artifact | PASS, HTML, Vite manifest, one JS and one CSS |
| git diff --check | PASS |

The final receipt covers tracked and new file whitespace, source hashes and
reverse application of the full review diff. No remote CI or Sonar claim.

## F1/F2 targeted corrections

- F1. Legacy proficiency accepts both the omitted scale and explicit
  PROFICIENCY_V1. The export tests compare complete HTML and TSV for all
  five legacy states and reject unsupported scales and malformed values.
- F2. Same-scope paging and list reload keep the completed TSV and status.
  Before a conflicting list read, interrupt only an active export and offer
  an explicit retry. Abort the read, revoke any transient URL and ignore late
  read or clipboard results. A replacement export, context teardown or
  transport write still clears the previous output. No automatic recopy.
- Focused verification in /private/tmp/ui3e-followup/evidence/ used installed
  dependencies. npm run typecheck, npm run test:skills-export (16/16),
  npm run test:skills-browse (16/16), npm run test:skills-recovery (41/41)
  and git diff --check exited 0. No skips or failures. Only this handoff
  changed afterwards. The original 422-test evidence is preserved separately.
  Full regression, build, artifact verification and Sonar remain PR CI gates.

## UI-5 acceptance still required

1. Use a protected synthetic database with multiple pages and retired IDs.
   From later pages of either mode verify DE, AT and All exports against
   server order. Keep an editor draft, open priorities and retained operation
   intact. Check focus, status announcements and list position.
2. Paste into Word and Excel and open the downloaded TSV. Verify all seven
   columns, Unicode, formula safety, quoted tabs/newlines, zero, specialist
   facts and legacy evidence. Deny clipboard permission and verify download.
3. Exercise slow reads, terminal revision changes, scope changes, sign-out,
   navigation, Save and retained retry. Check cancellation, obsolete links
   and status cleanup in the mounted application. Local tests use synthetic
   transports, server rendering and browser API doubles.
4. UI-3D B1 remains a separate backend dependency. No lineage dictionary
   release until predecessor visibility and remap validation agree. UI-4
   owns reports. No backend, live account, cloud or release operations.
5. With a retained activation, start a slow export and check that activation
   inspection waits. Start inspection first and verify Copy assessments waits
   until it settles. Check one read per action and intact retained bytes.
6. Deny clipboard access, complete an export, page forward and back and reload
   the same scope. Verify unchanged status and a working identical TSV without
   extra export reads. Submit a save and verify immediate invalidation. Page
   during export and check the interruption message and explicit retry.
