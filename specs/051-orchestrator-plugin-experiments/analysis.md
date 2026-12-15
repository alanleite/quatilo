# Specification analysis

Artifact review scope: all feature artifacts and the closed read list in the
`quatilo-review` skill. Out of scope and deployment context are in `spec.md`.

## Round 1

- `openai/gpt-6.1-sol`, session `ses_d957105f8ffeMIdQEsH8JHOHK7`, dispatched 2026-12-12T14:01:10Z, started 14:01:26Z, finished 14:01:58Z.
- `claude-agent/sonnet`, session `ses_d957105f5ffejPtSklFEjgpYLr`, dispatched 2026-12-12T14:01:10Z, started 14:01:27Z, finished 14:01:35Z.
- High: conflicting replacement operations and unresolved retries lacked a guard and tests. Both reviewers. Fixed in FR-006 and T012–T013.
- Medium: ordered configuration identity could not be verified. Sol. Fixed by requiring the ordered configuration in assignment requests and responses.
- Other accepted mechanical corrections: base contract fields, replacement configuration, freshness boundaries, disk failure tests and pure hash direction. Sonnet.
- Rejected: a simulator must reject an initially absent state file: a new installation needs an empty initial state; corrupt or inaccessible existing state must not be mistaken for empty state.

Verdict: fix and run one more round.

## Round 2

- `openai/gpt-6.1-sol`, session `ses_d956f4f06ffe5Y4EKK7Zml41yI`, dispatched 2026-12-12T14:03:02Z, started 14:03:21Z, finished 14:03:51Z.
- `claude-agent/sonnet`, session `ses_d956f4f03ffeRUl02FiSrLr31r`, dispatched 2026-12-12T14:03:02Z, started 14:03:19Z, finished 14:04:40Z.
- High: operation uncertainty must be recorded before dispatch and recovered after crash. Both reviewers. T022 records a constitution IV exception pending maintainer decision: durable launch facts are outside this capability.
- High: file-key encoding and collision constraints are not specified. Sonnet. T023 records the finding.
- Medium: mock must survive fresh processes; assignment schema fields must be required; observation resolution, fault injection, tests and exact allocation encoding need clarification. Address as implementation details within the existing scope where possible.
- Out-of-scope proposals: production launch facts, operator clearing of unknown operations, rate limits, real-vendor tests, cross-configuration stickiness and sandboxing.

Verdict: continue with follow-ups; no third artifact review round.

## Coverage

FR-001–FR-008 map to T004–T014; SC-001–SC-004 map to T005–T014 and T019.
CI-001 maps to T015 and CI-002 to T016. Entity-field constraints map to T004,
T006, T011 and T013. Exact provider paths remain dependent on the final host
layout and must be made concrete before implementation.

## Code review, round 1

- `openai/gpt-6.1-sol`, session `ses_d955385deffekBhASVxYJ3Fn26`, dispatched 2026-12-12T14:33:10Z, started 14:33:40Z, finished 14:34:41Z.
- `claude-agent/sonnet`, session `ses_d955385d1ffedRzgvsVUXkF4Hx`, dispatched 2026-12-12T14:33:10Z, started 14:33:40Z, finished 14:34:44Z.
- Medium: operation ids were unique only within an experiment; fixed global identity checks and added a shared conformance test. Sol.
- Medium: failure tests used the real clock and could pass solely as stale; fixed with an injected clock, positive control and reason assertions. Both.
- Medium: killed process can leave a disk lock and block reconciliation. Sonnet. The suggested time-based lock removal is unsafe without proof the original process cannot still write; recorded as T024 instead.
- Low: fixed Unicode hash input, rejected relative data paths, moved port declaration and clarified clock and manual mutation evidence. Sonnet.
- Rejected: nonexistent unused guard import; the file has no such import.
- Out of scope: durable launch history, filesystem/network sandbox, cross-configuration stickiness and real vendor services.

Verdict: pass with T024 recorded; no high or blocker finding required a second code review round.
