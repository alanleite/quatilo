# Validation

Run `bun run check:fast`, `bun run check` and `bun run test:integration`. The integration suite installs the example into a disposable workspace's `node_modules`, starts the host against it and exercises version refusal, process errors, timeouts, invalid outputs and separate environment variables.

Run the package's conformance suite against the standalone example. A passing synthetic suite does not prove isolation of the filesystem or network, access to any real vendor, or a complete launch.

The integration fixture copies the local example into its disposable workspace's `node_modules` without a network install.

Run `bun scripts/prove-plugin-invariants.ts` to exercise the critical-invariant tests against temporary mutations. The check first verifies the unchanged tests pass, then requires the effect-value test to fail when the hold is replaced with success and the environment test to fail when the child inherits the host environment. It removes its own temporary files in either case.

On 2026-12-12 the command reported: `Both invariant tests rejected their deliberate mutation.`
