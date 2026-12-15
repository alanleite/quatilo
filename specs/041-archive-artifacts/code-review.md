# Code review, round 1

Scope: the branch diff from `9ce0a4a41acbbfe2c4b434ed4e205e9c44e6cf85`, including the then-untracked Orchestrator integration test. Intent and deployment context are in [the spec](spec.md). Both reviewers received the same closed brief at 2026-12-13T19:25:01Z.

| Reviewer | Model | Session | Started | Finished |
| -------- | ----- | ------- | ------- | -------- |
| Sol | `openai/gpt-6.1-sol` | `ses_d8f22251effekmBJhGcn8CCyHd` | 19:25:20Z | 19:26:30Z |
| Sonnet | `claude-agent/sonnet` | `ses_d8f222515ffeK0v3K2CUqb3SId` | 19:25:19Z | 19:28:35Z |

Sonnet completed its reading of the required rules after its initial response. Neither reviewer found an in-scope blocker or high finding.

| Scope | Severity | Finding | Found by | Decision |
| ----- | -------- | ------- | -------- | -------- |
| In scope | Medium | Archived detail could offer a restart that the API refuses | Sol | Fixed: availability returns `artifact-archived`, with a test |
| In scope | Medium | Unexpected Runner start/result on archive lacked reader rollback proof | Both | Fixed: PostgreSQL test checks both failures, position, artifact and queue |
| In scope | Medium | Fake duplicated the blocker decision | Sonnet | Fixed: fake and adapter call the same pure domain decision |
| In scope | Low | Fact fixtures bypassed validation | Sonnet | Fixed: test facts now pass through `writeFacts` |
| In scope | Low | Some test names and the concurrency header described the previous archive rule | Sonnet | Fixed in touched test files |
| Out of scope | — | The pending-fact read may need an index at scale | Sonnet | Needs decision: T026, after measurement; a new fact-log migration exceeds this round's fix limit |
| Rejected | — | Pending informational activity should not block archive | Sonnet | The approved plan explicitly treats a relevant lagging reader as pending; late informational facts still project without stopping the reader |
| Rejected | — | The queue read needs an architecture exception | Sonnet | The fact-log-only table ownership rule does not apply to the shared work queue; the approved design explicitly has Studio read it |
| Rejected | — | The read-only function grant is a defect | Sonnet | The role and narrow grant are the approved coordination design; Runner and Orchestrator share that role |
| Rejected | — | Historical spec 037 and `docs/architecture/orchestrator.md` need to repeat the archive rule | Sonnet | Those files were outside the review read list and not touched; the rule has one owner in Studio and the approved exception in Decisions. A link was subsequently added to Orchestrator to complete T018 without duplicating the decision |
| Rejected | — | No maintainer approval is recorded | Sonnet | The accepted archive-state decision is recorded in the feature spec and plan; the later generic fact-log read was explicitly directed by the lead |
| Rejected | — | The use case must receive all raw facts rather than the store's boolean | Sonnet | The decision is a pure domain function called by both adapters; the project permits adapters to import domain functions. A port redesign is not required for the identified fake mismatch |

Verdict: **pass**, with T026 as a needs-decision follow-up.
