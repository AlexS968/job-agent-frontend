# Job Agent AI Frontend

I use this private web app to review job postings, check why a role received
its score and decide which opportunities to pursue. The React client and the
[Java backend](https://github.com/AlexS968/job-agent) ship independently on AWS.

**React 19 · TypeScript · Vite · GitHub Actions · Amazon S3**

[Release diagram](docs/DELIVERY.md) · [Session diagram](docs/AUTHENTICATION.md) · [Backend evaluation](https://github.com/AlexS968/job-agent/blob/main/docs/MODEL_COMPARISON_REPORT.md)

[![Two job cards showing a Berlin role scored 90/100 and a Hamburg role scored 60/100, each with a separate review decision.](docs/images/shortlist.png)](docs/images/shortlist.png)

*Synthetic data. Both postings have 100% assessment coverage. The Hamburg role
scores 60/100 because its Kotlin requirement exceeds the recorded skill level.*

## From a shortlist to a decision

| Screen | What I can check |
| --- | --- |
| [Vacancies](src/features/vacancies/) | Open a posting, inspect the score and supporting quotes, and record a decision. |
| [Skills](src/features/skills/) | Assess a skill, review saved assessments and resolve unconfirmed changes. |
| [Source Report](src/features/reports/SourceReport.tsx) | Compare channels and see how shared job identities affect the total. |
| [Market Analysis](src/features/reports/MarketAnalysis.tsx) | Compare the two most recent completed calendar months in Berlin time. |

The vacancy details separate two questions. **How did the rules calculate the score?**
The comparison shows assessments, target levels and points. **What else did the
employer ask for?** The [advisory view](src/features/vacancies/comparison/Advisory.tsx)
shows requirements extracted by Claude alongside source quotes checked by Java.
These suggestions have no effect on ranking or exclusion.

## What happens if a save times out?

A reviewer marks a posting as *Interested*. The server may have committed the
decision before the browser lost the response. Sending a fresh decision could
duplicate the action.

The [shared transport](src/api/transport.ts) keeps reads and writes separate.
A protected read can recover after a session refresh. An unconfirmed write
keeps its original request ID, revision and payload for an explicit retry.
Switching screens does not resubmit it. The [decision coordinator](src/features/vacancies/decisions/coordinator.ts)
tracks the pending decision and handles retry conflicts.

## Architecture

- The [React shell](src/app/navigation.ts) uses hash routes so screen navigation
  and API paths can share one origin.
- A [single session owner](src/session/owner.ts) coordinates all four screens.
  The server holds OAuth tokens. The browser sends an HttpOnly session cookie.
- A [compatibility check](.github/workflows/ci.yml) exercises the built client
  against backend handlers with synthetic data before publication. The release
  job can switch the active version without rebuilding the Java service.

For my work with Codex and independent review, see
[How I build with AI](https://github.com/AlexS968/job-agent#how-i-build-with-ai).

## Local development

Use the Node.js version in [.node-version](.node-version) and npm.

```sh
npm ci --ignore-scripts
npm run dev
```

Open the loopback URL printed by Vite. The development server starts the UI
shell. Authenticated screens also require the same-origin API. Without the
API, the shell reports that the session or configuration is unavailable.
Use isolated fixtures for browser checks and keep production credentials out
of local test data.

Run the following checks from the repository root in a separate terminal.

```sh
npm run typecheck
npm test
npm run build
npm run check:artifact
```

These commands check the client and its build output. The connected browser
journey runs separately in CI. See the [release and recovery guide](docs/ARTIFACT_DELIVERY.md)
for publication and rollback procedures.
