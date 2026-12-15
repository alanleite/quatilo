# Artifact review

Round 1, dispatched 2026-12-09T15:17:03Z, reviewed the feature directory against the project rules.

- Sol (`openai/gpt-6.1-sol`): started 15:17:31Z, finished 15:17:50Z.
- Sonnet (`claude-agent/sonnet`): reported started and finished 15:17:31Z.

Both found medium ambiguity around overlapping review waits and unknown observations. Sonnet also found medium ambiguity about known failures, ended runs and outdated docs, and low gaps in URL safety, schema export, race tests and test ordering. The design and tasks were mechanically clarified to preserve an existing pause through unknown observations, pause for any unmerged PR, handle detected failures first, clear the displayed wait on step or execution end, reject unsafe URLs, export schemas and test the head race. Task T011 explicitly lists affected documentation.

Sonnet's proposed new alerts and separate identity are outside scope. Its concern about GitHub App wording is addressed by identifying it as the separately requested 027 dependency for the later real proof, not a change in this feature. The maintainer approved the constitution amendment. Its author-review observation is a documented GitHub constraint, not a simulated approval test. The Runner fact's envelope does not contain an artifact: the plan was corrected to resolve its flow run through Studio.

Verdict: pass with the mechanical corrections above. No extra round is required; no accepted high or blocker finding.

## Code review

Round 1, dispatched 2026-12-09T15:44:09Z against `42af354` and the working tree:

- Sol (`openai/gpt-6.1-sol`, session `ses_da4858127ffeVuUA7ZWZ2BEqmW`), finished 15:45:28Z. Its start time was not reported.
- Sonnet (`claude-agent/sonnet`, session `ses_da4858120ffeE1ysi5lqHKU60K`), started 15:44:46Z and finished 15:46:00Z.

No high or blocker findings. Both found duplicate PR entries and missing tests for a review invalidated by a changed head or dismissal. Sonnet also identified missing tests for failed checks and closed PRs during review, an optional Studio projection dependency that could silently drop Runner facts, and unverified Enterprise GraphQL endpoint behavior omitted from status. These were fixed in scope, with 42 focused tests passing. The contract now states that an unknown observation preserves the pause.

The prior claim that GitHub had never been exercised was not restored: the read-only GitHub observation in [research.md](research.md) and the sandbox history show otherwise. The status instead names the still-unverified protected-review and Enterprise cases. The Runner test change is included because the requested full check exposed a retry-state race in that free test; the isolated corrected test passed with no paid requests. The remaining import ordering is formatting only. The proposal for API-wide URL validation and monitoring GraphQL request volume are beyond the requested reference-client and merge scope.

Verdict: pass after the in-scope medium and low fixes; no additional review round required.
