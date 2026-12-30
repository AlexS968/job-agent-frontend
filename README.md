# Job Agent AI Frontend

I use this private web app to review job postings, see how each score was
calculated and decide which roles to pursue. The React client and the
[Java backend](https://github.com/AlexS968/job-agent) ship independently on AWS.

**React 19 · TypeScript · Vite · GitHub Actions · Amazon S3**

[Release diagram](docs/DELIVERY.md) · [Session diagram](docs/AUTHENTICATION.md) · [Backend evaluation](https://github.com/AlexS968/job-agent/blob/main/docs/MODEL_COMPARISON_REPORT.md)

[![Two job cards showing a Berlin role scored 90/100 and a Hamburg role scored 60/100, each with a separate review decision.](docs/images/shortlist.png)](docs/images/shortlist.png)

*Synthetic data. Both cards show “Required coverage: 100%”. The Hamburg
role scores 60/100 because the recorded Kotlin level falls short of the
employer’s requirement.*

## From a shortlist to a decision

| Screen | What I can do |
| --- | --- |
| [Vacancies](src/features/vacancies/) | Open a posting, inspect the score and supporting quotes, and record a decision. |
| [Skills](src/features/skills/) | Assess a skill, review saved assessments and resolve unconfirmed changes. |
| [Source Report](src/features/reports/SourceReport.tsx) | Compare channels and see where they overlap. Confirmed duplicates across channels count once in the overall total. |
| [Market Analysis](src/features/reports/MarketAnalysis.tsx) | Compare vacancy observations first stored in each of the last two complete calendar months (Berlin time). A posting can appear in both months if a second channel first stored it later. |

When I open a posting, I can compare my skill levels with the targets
and see the base points for each assessed group of requirements. The
[advisory view](src/features/vacancies/comparison/Advisory.tsx) shows the
requirements Claude extracted alongside the quotes Java checked against
the posting. These suggestions have no effect on ranking or exclusion.

## What happens if a save times out?

If I mark a posting as *Interested* and the request times out, the server
may already have saved my decision. Sending a new request could record
the same decision twice.

The [shared transport](src/api/transport.ts) can retry a protected read
after a session refresh. It does not retry the save automatically. If the
browser loses the response, the decision stays unconfirmed in that tab.
Switching screens won’t resubmit it.

When I choose [Retry saved request](src/features/vacancies/decisions/DecisionEditor.tsx),
the client sends the original request with the same ID, revision and payload.
The [decision coordinator](src/features/vacancies/decisions/coordinator.ts)
tracks the pending decision and handles conflicts.

## Architecture

- The [React shell](src/app/navigation.ts) uses hash routes so screen navigation
  and API paths can share one origin.
- A [single session owner](src/session/owner.ts) coordinates all four screens.
  OAuth tokens stay on the server. The browser sends a Secure, HttpOnly
  session cookie.
- Before publication, a [compatibility check](.github/workflows/ci.yml)
  runs the built client against real backend handlers with synthetic data.
  If the release job detects a different backend revision, the workflow repeats
  the check against that revision. The frontend can ship without rebuilding
  the Java service.

For details on how I used Codex and Claude, see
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
