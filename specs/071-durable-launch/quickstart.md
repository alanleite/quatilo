# Quickstart: Demonstrate a protected launch

From the feature worktree, with Docker available, run:

```bash
bun run test:integration apps/orchestrator/test/integration/orchestrator.e2e.test.ts
```

The rollout cases create a disposable PostgreSQL database, local Git repositories and local Studio users. They start the Studio API and the Orchestrator's `serve` composition. A scripted Runner plays work against the local repositories and a stand-in handles the code-host calls. The following cases exercise the same APIs as Studio Web:

1. `ready` writes `spec.md` and `rollout.json`, approves the version in Studio, plays the execution and verifies two checked local merges and one durable admission. A database lock delays launch consumption while the admission is written, and the provider journal shows that there is no effect yet. A fresh Orchestrator process picks up the unconsumed admission and confirms the fixed split and treatment targeting.
2. `ready` stops the Orchestrator, advances the fixture's clock to the persisted check and restarts it. A simulated treatment breach turns its flag off. A second restart reconciles a lost reply before ending the experiment. The case checks the confirmed alert separately and verifies that no deployment reversal was issued.
3. `person` supplies insufficient evidence. The pending launch appears in the authorized person's Needs me list. Studio refuses an unauthorized caller and an old request and records only one of two simultaneous submissions before the Orchestrator disables the launch.
4. `healthy` catches up an invalid interval at the final check, keeps treatment at the fixed split, and keeps checking while it waits for the comparison. `absent` and `external` exercise the pre-admission holds.
5. The queue case loses the targeting answer, queues launches behind the owner, accepts disable and restarts while protection is waiting for that answer. The simulated targeting result eventually confirms; only then does the controller confirm flag off and experiment end and let the next launch claim the resources.

The harness removes the database, processes and fixture directory. The flow, approval, merge evidence, durable schedule and recorded decisions are Quatilo behavior. Provider readings, flag and experiment effects, alert and time are simulated.

Before opening the PR, run the focused integration files affected by the feature, the synthetic checks and the two required reviews. The merge queue runs the full integration suite once on the rebased head before merge.
