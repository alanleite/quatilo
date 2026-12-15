# Validation guide

The branch is based on `origin/045-orchestrator-plugins-base`; install with `bun install` before validation.

Run `bun run check:fast`, `bun run check`, and `bun run test:integration`; record the measured durations. Each must pass; fast and full checks stay below their documented budgets.

Run the metrics contract test on the fake, disk simulator and mock. A matching configured observation returns its exact identity, source, timestamp and explicit value; before availability or on an unconfigured identity it cannot succeed. Exercise the provider through the actual child-process host, including timeout, malformed data, stale and future timestamps, unavailable package and wrong version. No real service, network or token is needed.

The bundled plugin packages are `examples/metrics-disk` and `examples/metrics-mock`. Install the selected package under the workspace's `node_modules` and declare its package name, version 1 and variables in `plugins/plugins.yaml`. The disk package declares `METRICS_SCENARIO_FILE`: an absolute path outside the workspace to JSON containing `now` and `observations`, each with `availableAt` and `observation`. The mock declares `METRICS_MOCK_SCENARIO`, containing the same JSON directly. An observation contains `metric`, `service`, `environment`, `windowStart`, `windowEnd`, `value`, `source` and `observedAt`. For a simulated clock change update the disk file or restart the mock host with updated variables; neither plugin reads the system clock.

Temporarily break the safe-hold path and record that CI-001's test fails; restore it and rerun. Review screenshots of every changed site page using the browser-pool workflow. This guide does not claim a complete rollout or person notification.
