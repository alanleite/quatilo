# Code review

## Round 1

Scope: the branch diff against `23a09f93ec0c3932590dfbe2af2d9bdc37e1b8f8`,
including the working tree. Dispatched 2026-12-10T03:00:32Z.

| Reviewer | Session | Started | Finished | Findings |
| --- | --- | --- | --- | --- |
| openai/gpt-6.1-sol | `ses_da21a1d99ffexaSPUs5eURa7jU` | 03:01:19Z | 03:03:05Z | One medium, one low |
| claude-agent/sonnet | `ses_da21a1d8dffekclVEa4EKGxd2H` | 03:01:19Z | 03:02:12Z | Two medium, six low |

| Finding | Severity | Found by | Decision |
| --- | --- | --- | --- |
| The credential-refusal queue test accepted unrelated failures. | Medium | Both | Fixed: assert one attempt, `provider-failed`, and the recorded `provider.auth` 401. |
| The synthetic Docker test created resources outside its supervisor's cleanup scope. | Medium | Sonnet | Fixed: use the supervisor's network and scope, and place its files under the supervisor's folder. |
| A stop during setup could start the suite anyway. | Low | Sonnet | Fixed: check the stop flag before spawning. |
| An unwritable unexpected-request log could hide a failure. | Low | Sonnet | Fixed: the scripted provider exits if it cannot record the request; an unwritable log is tested. |
| Descriptions and feature artifacts contained stale wording or a stale override. | Low | Both | Fixed the descriptions, research, spec status and override. The historical mutation count is labeled as such. |
| Synthetic error and malformed-input paths needed focused coverage. | Low | Sonnet | Fixed with local error, malformed round and invalid endpoint tests. |
| Strip every possible host token using a general environment filter. | Low | Sonnet | Rejected: the Runner passes an explicit environment to the session container, synthetic sessions have no external route, and the sentinel test checks the boundary. A general filter is additional hardening beyond this change. |
| Restore removed source headers as comments. | Low | Sonnet | Rejected: the user asks not to add code comments; the repository instructions and test names describe the suites. |

Verdict: **pass**, with the in-scope fixes above. Follow-up T020 records the
out-of-scope proposal for an offline cold-cache build; T018 and T019 remain
from artifact review. Bare `bun test` is already explicitly excluded by
`AGENTS.md`, not a new follow-up.
