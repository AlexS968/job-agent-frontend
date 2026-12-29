# How the frontend ships independently

[Frontend overview](../README.md) · [Workflow](../.github/workflows/ci.yml) · [Release implementation](../scripts/release.py)

A frontend change can pass its own tests and still break a deployed API.
The release workflow checks a specific frontend build against a specific
backend revision. It checks again if the backend changes before publication.

```mermaid
flowchart TD
    change[Pull request or push to main] --> build[Typecheck, test and build]
    build --> verify[Check manifest and prepare versioned files]
    verify --> probe[Run browser journey against backend handlers]
    probe --> gate{Frontend CI passed?}
    gate -->|No| stop[Stop]
    gate -->|Yes| event{Main push with automation enabled?}
    event -->|No| done[Checks complete]
    event -->|Yes| freeze[Check Sonar and capture release state]
    freeze --> changed{Backend revision changed?}
    changed -->|Yes| again[Repeat compatibility check]
    changed -->|No| publish[Upload and verify immutable files in S3]
    again -->|Passed| publish
    publish --> switch[Conditionally switch active version]
    switch --> smoke{Release checks pass?}
    smoke -->|Yes| live[Serve verified version]
    smoke -->|No| recover[Attempt guarded restore]
```

## What the checks prove

The build job prepares a release artifact. A separate job runs a
[Chromium journey](../acceptance/probe_browser.cjs) on loopback with real API
handlers and synthetic storage responses. Neither job receives deployment
credentials. The check covers the exercised interactions with that revision.

On an eligible main push, the production job records the backend revision,
active frontend pointer and its S3 ETag. If the backend changed since the first
check, another unprivileged job tests the new pairing. A failed check blocks
publication.

## What happens during a release race

Both the state capture job and the deploy job use GitHub OIDC to obtain scoped
AWS credentials. The deploy job verifies the tested artifact and checks the
backend release lock and revision. It uploads missing files to S3 and verifies
the immutable objects before switching versions. Existing version URLs remain usable. The pointer change is conditional
on the ETag observed earlier.

If a post-switch check fails, the job attempts to restore the previous verified
version only while it still owns the active pointer. A concurrent change can
prevent automatic recovery. The two repositories cannot switch in a single
transaction, so a brief overlap remains possible.

In the other direction, the [backend release](https://github.com/AlexS968/job-agent/blob/main/docs/adr/0012-independent-automatic-delivery.md)
tests its candidate with the published frontend. See the
[operator guide](ARTIFACT_DELIVERY.md) for retry and emergency restore procedures.

The diagram covers the normal release path. The workflow listens to every
push to main, including documentation changes. The release version includes
the Git revision, so identical application files can still produce a new
release version.
