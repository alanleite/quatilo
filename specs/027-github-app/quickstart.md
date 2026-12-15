# Validation quickstart

1. Run the new provider and existing Runner, Orchestrator and CLI tests using `bun run test <path>`; integration tests use generated keys, stand-ins and disposable infrastructure.
2. Run `bun run check` with the required Runner test credentials and model override; capture its timing report.
3. Prove each critical invariant by temporarily breaking the guarded behavior and observing the relevant deterministic test fail; restore and rerun.
4. Review screenshots of each affected site page and complete the two-model reviews at the required points.
5. With an operator-installed GitHub App and securely supplied key, run a separate real integration proof: push, open a PR as the App, verify an eligible human can approve it when required, then verify a permitted merge and token renewal. Report this proof separately from stand-ins and do not alter staging.
