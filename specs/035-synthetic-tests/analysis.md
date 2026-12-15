# Artifact review

## Round 1

Dispatched 2026-12-10T02:05:35Z. Both reviewers started at 02:05:58Z.
Sol finished at 02:06:21Z and Sonnet at 02:06:34Z.

- **High, Sol**: OpenCode must bind the container interface, not loopback.
  Fixed in the plan; only the scripted provider binds container loopback.
- **High, Sonnet**: unexpected provider requests could be hidden by fallback.
  The lead approved a test-visible failure record; added to the plan and tasks.
- **High, Sonnet**: the plan did not say how to attach the internal network.
  The lead approved the test-only Docker relay and wrapper; added to the plan.
- **Medium, Sonnet**: test ambient sentinel credentials, prove the network path,
  specify cleanup and scoped ownership, and identify stale instructions.
  Added to the plan, research and tasks.
- **Low, Sonnet**: choose ledger removal, verify compile target and consider
  whether the test fixture changes Decisions. Added to the plan and tasks.

Verdict: fix and run round 2. The internal network alone did not publish the
session port on Colima; the approved relay prototype returned authenticated
HTTP 200 and blocked a direct external TCP connection from the session.

## Round 2

Dispatched 2026-12-10T02:09:36Z. Both reviewers started at 02:10:00Z.
Sol finished at 02:10:14Z without findings; Sonnet finished at 02:10:50Z.

- **High, Sonnet**: invariant mutation checks need explicit safeguards against
  real provider calls. The existing no-real-provider rule is now explicit in
  the plan, task and quickstart: fake credentials, offline targets, one guard
  broken at a time. Implementation evidence is tracked as T018 and T011.
- **Medium, Sonnet**: specify wrapper inheritance, preserve Docker arguments
  and protected mounts, build the image before tests, scope resource cleanup,
  and enumerate stale guidance. The plan and tasks now state these mechanics;
  T015 names the affected current instructions and requires a stale-term search.
- **Low, Sonnet**: map all changed scenarios and safely induce the network
  guard failure. T010 now covers all changed scenarios; the quickstart
  requires unreachable or loopback targets and one guard at a time.

Verdict: continue with follow-ups T018 and T019. A live-provider smoke test is
out of scope for this gate and remains a decision, not an implementation task.
