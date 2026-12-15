# Review round 1: code review of spec 084

Scope: `git diff 7faa5e04d2c64df1a6a38164fe33f825db032477` after convergence.
Both reviewers received the same closed brief and read list.

| Reviewer | Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d87387537ffeKd5ZejrKgcW2df` | 08:17:27 | 08:17:54 | 08:18:37 | 0 |
| Sonnet | `claude-agent/sonnet` | `ses_d87387530ffeNxemF3RoIbwmdC` | 08:17:27 | 08:17:55 | 08:18:40 | 2 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C001 | In scope | Low | Quoted simulator state paths might change when parsed. | `scripts/prepare-example-launch.ts`, `.env` write | Sonnet | Rejected: a round-trip with the Orchestrator's `parseEnv` preserved literal dollar signs, quotes and backslashes. Newlines are already rejected. |
| C002 | In scope | Low | Missing percentage alone does not prove no effect was recorded. | `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`, simulation journal assertions | Sonnet | Fixed: require the expected effect with its percentage on the matching scenario and require no such journal entry on the others. |
| C003 | Out of scope | | The product account's `outsiderBearer` name can be clearer. | `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`, account fixture | Sonnet | Needs decision: T009. |
| C004 | Out of scope | | A resolution port that throws would leave the control busy. | `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx`, `ResolutionPanel` | Sonnet | Needs decision: T010. |

Verdict: pass. No blocker or high findings.

Follow-ups from review: T007–T010 in `tasks.md`.
