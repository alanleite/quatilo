# Artifact Review

## Round 1

Dispatched 2026-12-12T12:22:32Z: `openai/gpt-6.1-sol`
(`ses_d95cb3c57ffencJDcU74Q7A3tw`, 12:22:54–12:23:19 UTC) and
`claude-agent/sonnet` (`ses_d95cb3c56ffednQagMgO0sZkp7`,
12:22:54–12:23:05 UTC). Sol found no defects.

Sonnet's high findings on persistent refusal and exact history scope were
accepted as clarification and addressed: a restart encounters an unchanged
invalid fact, and the spec names the sequential and artifact-history reads.
The report identifies the fact and category. The actual history read is the
artifact read; there is no separate Orchestrator flow-run history operation.

The suggestion to exempt all external integration tests from the table check
was rejected: the requested boundary admits only the dashboard exception.
Existing integration tests instead use the fact-log package; the role tests
still exercise the database's real permissions. The concurrent initialization
and baseline points were accepted, as were the provisional-status clarification
and the research citation. The existing write-lock trigger guarantees fact
numbers become visible in order (`packages/fact-log/sql/schema.sql`).
The plan's Constitution Check is a design gate, not a claim that tests have
already run.

Verdict: corrected; additional round required for the high findings.

## Round 2

Dispatched 2026-12-12T12:24:21Z: `openai/gpt-6.1-sol`
(`ses_d95c99329ffe8f4EhyVBXevh6y`, 12:24:43–12:25:02 UTC) and
`claude-agent/sonnet` (`ses_d95c99326ffexjcE07WpJq5lHt`, start and finish
reported as 12:24:42 UTC). Sol found no defects.

Sonnet's report privacy, history-fact versus trigger position, watcher
failure, unknown-event rollback and test coverage findings were accepted.
The plan and tests describe and exercise those paths; the report prints only
identity and refusal category, never the payload. The check derives table names
from the owning package's schema and accepts qualified and quoted names.
The proposed Studio validation is outside the approved Orchestrator behavior
change and is not introduced by this feature.

Verdict: pass after in-scope medium and low corrections; no blocker or high
finding remained. No review follow-ups.

## Code Review

Dispatched 2026-12-12T12:44:06Z: `openai/gpt-6.1-sol`
(`ses_d95b71ff0ffe8yomc9pzflj45I`, 12:44:52–12:46:10 UTC) and
`claude-agent/sonnet` (`ses_d95b71febffeuWvxmYsn4NGVPw`,
12:44:53 UTC). Neither found a blocker or high issue.

- Medium, Sol: the merge watcher observed the code host before validating
  artifact history, contrary to this spec. Fixed by validating in the initial
  transaction as well as revalidating after observation. The test failed
  before the fix (two extra code-host calls) and passes afterwards.
- Low, Sonnet: moved the refusal import to the top of `facts.ts`; preserved the
  previous omission of a missing stop cause; and made the fake's refusal
  identity omit absent or mistyped fields like the adapter.
- Low, Sonnet: the table check may flag SQL-like prose. Rejected as an observed
  defect: no current file is falsely flagged, and replacing the simple check
  with a parser would exceed the review's fix limit. Dynamic identifiers and
  paths outside workspaces are outside the scoped check.

Verdict: pass after in-scope medium and low fixes; no blocker or high finding.
No review follow-ups.
