# Implementation Plan: Metrics provider

**Branch**: `050-orchestrator-plugin-metrics` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Implement the metrics contract on the plugin foundation using explicit, exact-match scenarios, a disk-backed simulator, a network-free external-service mock and an in-memory fake. All three run the foundation's generic plugin conformance and one additional metrics suite. The host validates observations; it returns a hold or refusal on uncertainty. No launch loop is claimed.

## Technical Context

- TypeScript, Bun, Zod and existing workspace conventions; no new dependency.
- The disk simulator reads scenario data and simulated time from a declared file outside the workspace and never writes it. The mock receives its in-memory service fixture and simulated time via declared environment variables; the fake takes parameters. None reads the system clock.
- Tests are synthetic except the real disk and child-process adapter contract tests, which run in the integration suite. No real service, network or token.
- Foundation PR #85 defines `metrics.observe`, the `CapabilityPlugins` port and the generic `pluginConformance` helper. Its request schema already enforces `windowStart < windowEnd`; verify the actual host's refusal rather than adding a second validator.
- Budgets: `check:fast` under 60 seconds and `check` under 480 seconds. Run integration separately.

## Constitution Check

I: scenarios are company-selected; no rollout policy hard-coded. II–III: no approval or release decision delegated. IV: missing and invalid results hold; mutation proof required. V: metrics are read-only. VI: plugin processes are not agent sessions; no filesystem or network sandbox is claimed. VII: no vendor dependency. VIII: simulated evidence is labeled. IX: reuse the base host and kit; three implementations are explicitly required. The design adds no cross-cutting technology. Post-design: same result.

## Project Structure

The foundation's loading rules govern exact package names and exports; the following paths are planned within `apps/orchestrator/`:

- `src/domain/metrics-scenario.ts`: pure scenario matching and availability rules; no real clock.
- `src/ports.ts`: use the foundation `CapabilityPlugins` boundary; the providers are plugin packages behind that port, not a separate Orchestrator port.
- `src/testing/metrics-provider.contract.ts`: one metrics suite parameterized by provider fixture, invoking `@quatilo/contracts/testing` generic kit as well. `src/testing/metrics-provider.fake.ts` is the in-memory fake; `test/metrics-provider.contract.test.ts` runs the suite on it.
- Provider package entrypoints: disk simulator and in-memory mock external service, each loaded as a separate process by the host. `test/integration/metrics-provider.contract.test.ts` runs the identical suite on each, including actual disk for the simulator.
- Plugin entrypoints and manifests are placed where the foundation's loading rules permit; `src/main.ts` remains the composition point. Integration tests load packaged providers through the real host; fast tests invoke the in-memory fake directly.
- `src/domain/capability-plugins.ts` and its tests: reuse the foundation's validation and safe interpretation rather than creating another host.
- `docs/architecture/orchestrator.md`, relevant Product pages and `docs/status/build.md`: update only what the implementation changes; review screenshots of every changed site page.

Disk files are scenario inputs, not mutable workspace state. A test compares the workspace before and after operation. The mock runs through a real child-process adapter in integration tests. Timeout, malformed output and isolation need actual process-boundary tests as well as fake-domain tests; a fake alone is not evidence of isolation.

## Complexity Tracking

No constitutional exception is proposed. Multiple implementations and their common suite are explicitly required.

The Orchestrator owns validation and safe holds; company-selected providers only observe.
