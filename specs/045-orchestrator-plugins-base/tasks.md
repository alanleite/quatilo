# Tasks: Orchestrator plugin foundation

## Foundation

- [x] T001 Define executable versioned schemas for all five contracts, target matching, operation reconciliation and the shared safe-result envelope in `packages/contracts/src/domain/`.
- [x] T002 Define the reusable conformance kit and fake capability host in `packages/contracts/src/testing/` and `apps/orchestrator/src/testing/`.
- [x] T003 Define the capability host port and pure registry validation in `apps/orchestrator/src/ports.ts` and `apps/orchestrator/src/domain/`.

## Provider startup and safety

- [x] T004 Implement workspace registry loading and node_modules resolution in `apps/orchestrator/src/adapters/`.
- [x] T005 Implement clean-environment process invocation, capability scoping, input/output validation and timeout in `apps/orchestrator/src/adapters/`.
- [x] T006 Validate all declared provider manifests before reading facts in `apps/orchestrator/src/main.ts`.
- [x] T007 Test errors, timeout, uncertain effect, missing/late/unknown signals, malformed or oversized output, unknown fields, nonzero exit, wrong target and window for each capability, unavailable or escaped package, malformed registry, duplicate capability, invalid timeout, changed or incompatible version, clean environments, missing variables, reserved names, no inherited handles, startup before reader, and no provider diagnostics or secrets in `apps/orchestrator/test/` and `apps/orchestrator/test/integration/`.

## Independent provider

- [x] T008 Create an independently installed example provider in `examples/third-party-plugin/` and run generic conformance on it.
- [x] T009 Prove the two critical invariants by mutation and record the commands and results in `specs/045-orchestrator-plugins-base/`.

## Documentation and delivery

- [x] T010 Amend the scripts-only decision to allow capability plugins beside company execution scripts; update Product, Architecture, Status, `apps/orchestrator/AGENTS.md` and `specs/016-orchestrator/contracts/workspace.md` in English.
- [x] T011 Record decisions and one handoff paragraph per capability in `decisoes.md`.
- [x] T012 Run synthetic, integration and visual checks, converge, perform the required model review and open the PR.

## Dependencies

T001–T003 precede T004–T008. T009 depends on T007. T010–T012 follow the implemented behavior. Each later capability PR depends only on this foundation.

## Follow-ups from review

- [x] T013 Requested effect values match observed values; accepted by the maintainer on 2026-12-14; fixed in the domain and contract.
- [x] T014 Fixed failure reason codes distinguish retry and person request; accepted by the maintainer on 2026-12-14; fixed in the domain and contract.
