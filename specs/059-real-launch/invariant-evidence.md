# Critical invariant mutation evidence

Date: 2026-12-14. Commands were run from the repository root with Bun 1.4.5.
The focused tests passed before either mutation.

## CI-001: insufficient evidence is not accepted

Temporarily removed only the `actual.sampleCount < expected.minimumSample`
condition from the `observeEvidence` validation in
`apps/orchestrator/src/domain/capability-plugins.ts`. The test supplies a
sample count of 9 against a minimum of 10.

```sh
bun test apps/orchestrator/test/capability-plugins-launch.test.ts -t 'evidence matches group, window, sample and every requested anomaly rule'
```

With the guard removed, the command exited 1:

```text
Expected: "hold"
Received: "ok"
(fail) evidence matches group, window, sample and every requested anomaly rule
0 pass
6 filtered out
1 fail
5 expect() calls
```

After restoring the condition, the same command exited 0: 1 pass, 6 filtered
out, 0 fail, 16 `expect()` calls.

## CI-002: a different split is not accepted

Temporarily removed only the comparison of response and requested `allocations`
from `apps/orchestrator/src/domain/capability-plugins.ts`. The test requests
`[50, 50]` and receives `[40, 60]`.

```sh
bun test apps/orchestrator/test/capability-plugins-launch.test.ts -t 'enriched effect confirmations match every configuration and target field'
```

With the guard removed, the command exited 1:

```text
error: expect(received).toMatchObject(expected)
- "effectMayHaveHappened": true
- "kind": "hold"
+ "data": { "allocations": [40, 60], ... }
+ "kind": "ok"
(fail) enriched effect confirmations match every configuration and target field
0 pass
6 filtered out
1 fail
2 expect() calls
```

After restoring the comparison, the same command exited 0: 1 pass, 6 filtered
out, 0 fail, 8 `expect()` calls.

The complete focused test file also passed after restoration:

```text
$ bun test apps/orchestrator/test/capability-plugins-launch.test.ts
7 pass
0 fail
73 expect() calls
```

## Restoration

The host file already had uncommitted changes before these proofs. Its SHA-256
before either mutation, after restoring CI-001, and after restoring CI-002 was
identical:

```text
e88fdc80f1ad423ca355422a37979f108c78fa6bb39eeb8f52cfb19a2b93146d  apps/orchestrator/src/domain/capability-plugins.ts
```

These mutations demonstrate detection of an insufficient sample and a
mismatched allocation; they are not independent mutation proofs for every
other group, window, anomaly or targeting field.
