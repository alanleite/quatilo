# Contract: Approved rollout and pre-merge check

## Workspace selection

An optional `rollout: true` on a Studio flow step makes `spec.md` and `rollout.json` required for that step's versions and approval. Studio freezes the flow when starting it and includes the true marker in `step.finished`; older facts omit it. An execution optionally declares `rollout: { flow: <flow-id>, step: <step-id> }`. Both names follow the workspace safe-name rules. An execution without this property keeps its old behavior. A selected execution requires exactly one marked and approved version matching both names and refuses any missing or ambiguous match.

Studio rejects an invalid selected version at the round boundary once all its fields are read-only, and rechecks its exact current files before every approval. A version containing editable questions may be recorded without a complete valid pair so that people can answer and request revision, but it cannot be approved. The checks require exactly one `spec.md` and `rollout.json`, successful hash-verified content reads, nonempty valid UTF-8 for the spec and valid UTF-8 JSON conforming to the following schema. A failed read or mismatched hash refuses approval, without a reaction or side effect.

The required paths are exactly the case-sensitive root paths `spec.md` and `rollout.json`; similarly named files at other paths do not replace them.

## `rollout.json` v1

An object has exactly these properties, with no implicit defaults:

```json
{
  "version": 1,
  "area": "checkout",
  "service": "api",
  "environment": "production",
  "flag": "checkout-v2",
  "experiment": {
    "name": "checkout-v2",
    "variants": ["control", "treatment"],
    "allocations": [50, 50],
    "treatment": "treatment"
  },
  "productMetric": {
    "name": "checkout-completed",
    "minimumSample": 1000,
    "anomalyRules": ["sample-imbalance"]
  },
  "protectionMetrics": [
    {
      "name": "checkout-errors",
      "worseWhen": "higher",
      "absoluteLimit": 0.01,
      "minimumSample": 1000,
      "anomalyRules": ["sample-imbalance"]
    }
  ],
  "minimumWindowDays": 7,
  "checkEveryHours": 24,
  "decisionCriteria": "Promote only after a valid comparison and no protection breach.",
  "irreversibleEffects": []
}
```

- `area` and `service` are workspace safe names; `environment`, `flag`, experiment and metric names and anomaly rule identifiers are nonempty strings. Every object is strict and every listed field is required.
- `experiment.variants` holds exactly two distinct names, control first and treatment second. `allocations` holds two positive integers below 100 totalling 100. `treatment` equals the second variant.
- `productMetric` is one metric; `protectionMetrics` is nonempty. Names are unique across both, and each `anomalyRules` array contains unique nonempty rule names; an empty array explicitly means no anomaly rules were declared.
- `minimumSample` is a nonnegative integer. `absoluteLimit` is finite and nonnegative. `worseWhen` is `higher` or `lower`: compare treatment minus control for `higher`, or control minus treatment for `lower`, to this absolute difference; zero is valid.
- Declare either `minimumWindowDays` and `checkEveryHours` as positive integers, or `minimumWindowMinutes` and `checkEveryMinutes` as positive integers. A document must use exactly one complete pair. The controller also checks at the end of the window, even when the interval does not divide it exactly.
- `decisionCriteria` is nonempty. Each `irreversibleEffects` entry has exactly nonempty `description` and `responsible` strings; an empty array declares none.
- Any unknown key, unsupported version, malformed UTF-8 or JSON, duplicate resource or inconsistent split is invalid.

## Execution and merge

At the first dispatch, select and persist the immutable flow-run, step, version and both approved hashes; reread and compare them before each later dispatch and merge. No public Studio response contains a hash.

For each merge attempt the Orchestrator calls `flags.exists` for the approved flag/environment and `metrics.exists` for the product and each protection metric with the approved service/environment. It accepts only valid `present` observations for the exact request, within 60 seconds at the locked decision. It binds observations to the run revision, frozen identity, PR/head and active plugin configuration generation; a relevant change invalidates them. Plugin errors and reasons exposed to Studio use safe categories, never plugin output or credentials.

These observations and the configuration generation are not a distributed transaction with the provider or the code host. A provider or configuration can change after the final locked check, including while a merge request is in flight. The host's expected-head check protects the pull request head, not that external state. The generation covers the registry, declared variables, manifest and entry files read by the adapter, not imported modules or external state the plugin reads.

When the running adapter detects a changed or unreadable configuration input, it refuses new calls for every capability until the Orchestrator restarts and validates the configuration again.

The checked intent and observations are persisted with `merging` before the host call. A lost answer is reconciled before retry, including after restart or plugin-generation change: the prior checked intent remains valid for reconciliation only, not for a new merge attempt. For multiple PRs, repeat the checks for each attempt. A PR externally merged without matching pre-merge evidence holds the execution, prevents all further merges and creates a pending person request with a safe reason, visible on the artifact and in the needs-me filter for people with the relevant role. No external notification, completion or automatic launch occurs. The company controls manual merges through its code-host rules.

`execution-rollout.wait-changed` records `pending: { kind, reason }` for `resource-check` and `external-merge`. Studio includes both in the same pending view and `executionStopped` filter as other stopped executions and uses the execution's `restart.roles` to match them in Needs me. A fresh valid resource check clears that request with `pending: null`; the watcher then rechecks before attempting a merge. An external-merge request does not clear this way. Both holds accept [manual resolution](../../096-rollout-resolution/contracts/resolution.md).

The completed run retains the frozen identity and merged PRs and atomically records one durable launch-admission fact keyed by execution run ID, containing that identity and the merged repositories, PRs, heads and commits. Duplicate completion or replay creates no second intent. This slice never starts a launch or deploys; the later controller must consume the intent idempotently.
