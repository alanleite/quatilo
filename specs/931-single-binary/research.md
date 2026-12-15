# Research: Release format compatibility

The preceding CLI requires all seven paths in the manifest and invokes the
candidate's legacy paths for offline validation and SQL. Existing service
definitions are hashed in private installation settings. Rewriting them would
expand the upgrade transaction across the user service manager and disk.

Keeping the six old paths as POSIX `exec` scripts retains exact arguments, exit
status, environment and supervised PID. They differ from a second compiled
executable: each calls the single compiled `quatilo`. A fresh install uses
the subcommands directly. The release proof runs the actual predecessor's CLI
to ensure the compatibility scripts do not mask an incompatibility in the
version operators already run.

The dashboard was packaged but not registered by the prior installer. Fresh
installs register it on `127.0.0.1` with a separate port and include it in
health checks. An upgrade preserves the legacy service set and existing
manually managed dashboards; no new listener or unit is introduced there.
