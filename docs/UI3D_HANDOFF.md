# UI-3D Skills migration, remapping, activation and priorities

Frontend main and origin/main were verified locally at
`214a74e2ec2ad6d96ccfd391c3c1c113e901b963`. Branch
`codex/frontend-skills-migration-activation` contains an uncommitted review
candidate. The released renderer in infra/page/lambda/app.js and the local
backend reference `dbeee47e7ca0d13724c55c132c6943fd27683a95` (handler,
V52, V57 and V58) supplied the read and write contracts.

## Parity and owner actions

| Released flow | React implementation |
| --- | --- |
| renderSkillEditor suggestions | editor/lineage.ts and editor/Editor.tsx show NONE → 0, BASIC → 1 or 2, GOOD → 2 or 3, EXCELLENT → 3 or 4. Only active numeric identities with legacy proficiency and no v2 record qualify. |
| Assessment Save | editor/model.ts uses migration_confirmed for an explicitly saved suggested level and self for other levels. An existing v2 record with a null level suppresses suggestions. Classification alone uses skills_v2_classify. |
| Prior assessments | The editor follows each returned assessment nextOffset before enabling confirmation. It checks the complete target, scope, revision pair, dictionary, source set, classification and assessment values across pages. It shows original names, IDs, assessments, evidence and earlier lineage. |
| Enable new skill matching | Skills.tsx and matching.ts expose an explicit account action. A fresh ALL inventory read supplies v2Revision. If already enabled, the UI refreshes without a POST. Otherwise it seals skills_v2_activate with confirm true. |
| What to assess | Priorities.tsx uses the selected scope and server order, required and preferred counts and returned offsets. It opens the existing editor directly under the selected priority and obtains the kind from the authoritative assessment. The ordinary list retains its scope, view and offset. |

Open Inventory or Repeated demand, choose Edit, review any suggestion and
select a level explicitly. For a remap, compare all displayed sources, resolve
conflicts yourself, then check the confirmation box and Save. Editing a field
clears that confirmation. Incomplete lineage prevents reservation. The
request includes the sorted UUID set for the selected target only. Retired
identities remain read-only. Cancel makes no write.

Enable new skill matching separately when ready. Unassessed skills may
remain. Activation refreshes the current list. What to assess uses retained
requirements and comparisons may still await batch processing.

The UI-1 pending adapter and protected transport own sealing, reservation,
submission and exact receipt validation. UI-3B handles explicit replay and
discard. The existing owner-wide Skills slot also covers vacancy overrides.
Navigation and session checks fence writes after asynchronous reads.
UI-3C contextual validation and history remain in the editor.

## Original verification before review

The offline install passed. The first typecheck stopped with TS2345 because
the target ID was still unknown at the source-set membership check. An
explicit UUID guard fixed the narrowing and rejects invalid identities.
The subsequent sequence used the existing installation. Every command
below exited 0 on the corrected sources.

| Command | Result |
| --- | --- |
| npm ci --ignore-scripts --offline | Passed in the first sequence |
| npm run typecheck | Passed after correction |
| npm run test:skills-matching | 14/14 |
| npm run test:skills-editor | 23/23 |
| npm run test:skills-browse | 16/16 |
| npm run test:skills-recovery | 41/41 |
| npm run test:comparison | 58/58 |
| npm test | 407/407 including the focused groups, zero skipped or cancelled |
| npm run build | Passed |
| npm run check:artifact | Passed, HTML, Vite manifest, one JS and one CSS |
| git diff --check | Passed |

The full suite includes test:skills-matching. The UI-3A and UI-3C static
React loaders include the new priorities component. The matching suite
exercises production code with synthetic transport and static rendering.
It covers incomplete and conflicting lineage, provenance, authority changes,
activation races, exact receipt recovery, pagination and stale reads.
The final executable source hashes matched before and after the checks.
Only this handoff was added afterwards.

## Limits and remaining acceptance

### F1 — B1 backend dependency and release restriction

Do not release any dictionary containing lineage until the backend fixes
B1. V52 reads predecessor values from skill_inventory_current. V57 checks
the union of legacy and skill_match_current predecessor identities on write.

1. A v2-only predecessor may be missing from the review and submitted source
   set. The server can reject the remap with SKILLS_EXPLICIT_REMAP_REQUIRED.
   The sealed request then remains in UI-3B recovery.
2. A predecessor with both legacy and v2 records can appear with an outdated
   legacy assessment. Its identity still matches the expected source set,
   so the server can accept the remap even though the owner reviewed an
   obsolete value. Receipt success cannot establish review accuracy.

The frontend uses only returned predecessor identities. UI-5 must verify
both cases against the corrected backend with isolated data, including
the displayed authoritative assessment, complete source set and resulting
write. No backend changes are part of this correction.

### Other limitations

- Priorities have an offset ceiling of 1000 and no multi-page snapshot token.
  Duplicate identities fail the append. A reload obtains a fresh list.
- UI-5 must verify mounted focus, cancellation, draft protection, activation
  and already-active refresh, shortened pages, split-sibling preservation,
  history and provenance in PostgreSQL, connected D7/N3 recovery, and
  comparison freshness after the batch. No live accounts or database were
  used. UI-3E owns export. UI-4 owns reports.
- Independent review, PR CI and remote Sonar remain outstanding. The
  Foundation artifact remains ineligible for production.

## Targeted review corrections

F2 moves focus to the persistent result status after activation succeeds,
is already active or fails. The completion and focus checks both require
a live signal and the current session and navigation authority.

F3 captures the open state of What to assess before refresh. A fresh panel
discards old rows, stays open and requests offset zero in the selected scope.
The ordinary list keeps its page and scope. Cleanup cancels queued refreshes
and aborts obsolete reads. Closed panels stay closed.

All commands exited 0 on the first attempt. Typecheck passed. The focused
npm scripts test:skills-matching (16/16), test:skills-editor (23/23) and
test:skills-browse (16/16) passed 55 tests with zero skips. git diff --check
and whitespace checks for untracked files passed. Only this handoff changed
after execution. The original 407-test evidence remains separate. Full
regression, build, artifact verification and Sonar are PR CI gates.

Static React markup, synthetic reads, cancellation and authority tests
cover the component contracts. UI-5 must verify mounted focus after all
three activation outcomes, navigation away during activation and the
open/closed panel behavior under StrictMode, including one fresh read
after Save, preserved list position and no stale rows.
