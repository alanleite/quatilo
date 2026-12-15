# Code review

Scope: working tree against merge base `19aa8a1af13adbf4ae5bd6fe98aed4855cf8e340`.
Deployment context and exclusions are in `spec.md`.

## Round 1

- `openai/gpt-6.1-sol`, session `ses_d94ff9f67ffeHZpK8P1TV2hFEO`, dispatched
  2026-12-12T16:04:57Z, started 16:05:19Z, finished 16:06:56Z.
- `claude-agent/sonnet`, session `ses_d94ff9f4cffeFZy6qZbUHZZCc7`, dispatched
  at the same time, started 16:05:18Z, finished 16:06:47Z; reported partial reading.
- `openai/gpt-6.1-terra`, session `ses_d94fdc756ffe5drTpz1wD3sO0a`, substituted
  for the partial review; started 16:07:19Z, finished 16:07:46Z.

An interrupted metric decision could discard an already persisted observation;
recovery now evaluates it before asking the provider again. Metric facts now
record the request and replay validates the target and window. Concurrent
controllers now derive the same non-alert action identity. A recovered failed
action records a person request, and a rollout policy must end at 100%.
Tests cover the interruption and metric tampering.

The dispatch/reconciliation race requires coordination beyond the review fix
limit and is recorded as T028. The earlier-stage freshness behavior was
conservative rather than an unsafe advance; its interaction with a later
breach was found in round 2.

## Round 2

- `openai/gpt-6.1-sol`, session `ses_d94f9148affe9ZKvjudDraoQLf`, dispatched
  2026-12-12T16:12:08Z, started 16:12:27Z, finished 16:13:54Z; initially
  partial, then completed the read list and full diff at 16:20:31Z in the same
  round. The follow-up tasks and this review record were added before that
  continuation; implementation files remained unchanged.
- `claude-agent/sonnet`, session `ses_d94f91488ffe1AC02KNQwC9PTl`, dispatched
  at the same time, started 16:12:28Z, finished approximately 16:15:30Z;
  partial reading.
- `openai/gpt-6.1-terra`, session `ses_d94f748a1ffe14meSBSxcoRnJx`, substituted
  for partial reading; started 16:14:25Z, finished 16:14:44Z. Its initial
  reading was partial; it completed the original read list and full diff in
  the same round from 16:16:17Z to 16:17:12Z.

Verdict: **continue with follow-ups**, not a clean review. T028–T034 record
the remaining safety risks, exceptions and decisions. The alert identity
finding conflicts with the specifically requested content-bound identity and
needs a contract decision. A newer plan version blocking dispatch is retained:
constitution III requires the latest approved plan at dispatch, so the
proposed exemption was rejected. The suggested rule for irreversible effects
is a design decision, not a requirement that an empty declaration is invalid.
The provider-specific failure and terminal-history cases remain test gaps
and are not claimed as covered by integration.

## Authorized corrective review

The lead authorized the T028–T031 and T033–T034 corrections. Sol and Sonnet
reviewed the frozen corrective diff in parallel at 2026-12-12T16:36:35Z,
sessions `ses_d94e2b0c8ffe4HTWwGPaxBdSBg` and
`ses_d94e2b0c5ffehdMIoU6ZZWgDo0`; both reported partial base-diff reading.
Terra, session `ses_d94e03b94ffeWjK4cXS7nCGwzK`, substituted and completed
the full read list and base diff at 16:41:24Z.

The reviewers identified the session-lock lifetime and pool exhaustion risks,
premature hold for an incomplete window, the fake lock, invalid breach
classification, and missing links from recovered decisions to metric facts.
The lead then chose a transaction-scoped lock and accepted the documented
post-commit dispatch/hold race; the session lock and its fake were removed.
Invalid metrics cannot count as breach. An incomplete window currently holds
early and asks a person; T035 records the wait/scheduling follow-up. Recovery
records previously unconsumed metric observation IDs on the next decision.

## Transaction-lock review

Sol (`ses_d94d963c6ffezrUamd1ADdkOBu`) and Sonnet
(`ses_d94d963c3ffePJXYwdNkK67XlZ`) reviewed the authorized transaction-lock
revision; Sonnet reported partial reading. Terra
(`ses_d94d6b519ffermwVB1bEAPJbh8`) substituted and read the full requested
scope. Sol and Terra found that slow persistence could make live metric
evaluation disagree with replay. The original observation timestamp now
anchors both; a slow-commit test covers the boundary. Terra also found that
replay did not verify decision input links; replay now checks all unconsumed
metric identities and rejects missing, repeated or unrelated links.

The PostgreSQL test now gates an in-flight provider action while another
controller observes it, asserting the same operation is not resent. Sonnet
identified that a newer protective intent can suppress an earlier protective
dispatch; T036 records the necessary decision about the lead's last-intent
rule. The lead subsequently decided that latest-intent and hold checks apply
only to advancing actions; alert, disable and rollback remain eligible after a
later hold or intent. T036 tests both paths. The accepted post-commit hold race
and deferred T032/T035 are documented in the contract and task list.

## Capability boundary and architecture review

Sol (`ses_d94c01f2bffeAa56DpyS8y56q2`) and Sonnet
(`ses_d94c01f2affeIYIBFd8j4iEcbT`) reviewed the specific boundary check and
architecture update, dispatched 2026-12-12T17:14:27Z. Sol read the requested
scope; Sonnet reported partial reading. Terra (`ses_d94bf5331ffebjOV6n0W7v1nnr`)
substituted, reviewing the same requested scope rather than the full branch.
Sol and Terra found example and installed provider manifests missing from
discovery, bracket-form spawning bypassing the check, and comments causing
false positives. The checker now discovers example and declared installed
provider manifests, recognizes literal bracket access, and skips comments and
string literals. Sonnet found the bare adapters-folder import and overly broad
adapter exemption; both are corrected. Tests cover these cases. The open
question about execution fact names is distinguished from the named launch
facts. The rule is a static check, not a sandbox against arbitrary dynamic
code; company plugins remain trusted code.
