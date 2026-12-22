# Phase 10.3 | Advisory Skills discovery UI

**Consolidated F2 correction (December 21):** stale inventory/dictionary
comparisons retain source evidence and live suggestion states with match
conclusions pending refresh. Successful decisions reload the current evidence
page. A definitive server conflict reloads the current revision and releases
only the exact conflicted local retry lease; unconfirmed writes keep their
original request UUID and bytes. Consecutive decisions on the same/another
vacancy no longer wait for a batch. All 101 focused comparison/recovery tests
and TypeScript passed; browser execution and review/broad verification remain
pending. The earlier focused results below are preserved.

Uncommitted review candidate based on frontend main
`170707663355df674cc3234fde9d6e39f62e6956`. Release after the backend V61 has
passed its normal CI/CD and deployment identity checks. Existing frontend
publication, session, CSRF, retained-write and immutable asset contracts stay
in use.

The authenticated vacancy Details displays the bounded advisory comparison,
including independent AND/OR requirements, source evidence, importance, match
state, unknown and rejected suggestions, partial extraction and unavailable
states. The owner can accept, reject or link to a same-kind skill using the
existing Skills protected request slot. Acceptance/linking opens the existing
Skills assessment editor using its normal assessment link. Comparison refresh
is asynchronous through the next backend batch; user actions never call a model.

The connected browser journey covers a new synthetic skill, a deliberately lost
successful rejection receipt, recovery through Skills and exact-byte replay.
Backend postconditions verify one stored mutation from two submissions; all nine
existing connected check keys remain. The actual Chromium run and broad build
are still required. Offline focused results: 138/139 initial PASS, one existing
SSR loader fixed to include the new TSX module and its single affected repeat
passed. Final TypeScript and 12/12 existing browser journey unit tests passed.
The new retained dictionary decision unit test passed in the initial group.

Independent review should inspect stale source and dictionary revision fencing,
write protection, exact pending byte replay, explicit partial/unavailable and
unknown UI, scoped rejection and the existing assessment navigation. The broad
verification and live owner acceptance must confirm the complete discover,
accept/link/reject, assessment and refreshed comparison loop. No browser,
external API, deployment or provider inference was used by this increment.
