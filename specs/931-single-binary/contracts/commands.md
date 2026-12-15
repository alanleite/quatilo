# Command and archive contract

- `quatilo serve studio|studio-web|orchestrator|runner` accepts the corresponding
  existing service options.
- `quatilo serve dashboard [--port <n>]` binds only on IPv4 loopback, regardless
  of `DASHBOARD_HOST`.
- `quatilo db prepare [--coordinated] [--existing]` uses the bundle's schema
  files and the existing database environment and migration rules.
- `quatilo install` accepts `--dashboard-port <n>` (default `4360`), distinct
  from other port options. `quatilo up` does not register or start a dashboard.
- The five legacy service paths forward all arguments and the environment to
  `quatilo component <service>`, including offline `validate`, Studio account
  commands and Runner's `run-step`. The old `db-prepare` path forwards to
  `quatilo db prepare`. These internal routes preserve the existing entry points
  for the CLI and older releases. Current units point to
  `current/quatilo serve <service>`.
