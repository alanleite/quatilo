# Upgrade contract

- `quatilo install` starts a new installation from a trusted binary bundle and
  index. It registers the local services, makes a dedicated database and leaves
  configuration outside the package.
- `quatilo upgrade` finds an authenticated complete release, checks its archive
  and validates the candidate before stopping local writers. On a nonzero exit,
  its message distinguishes refusal, blocked progress, restored previous code
  and failed recovery.
- The command drains before stopping its Runner; `--force` requests cancellation
  instead. Force does not bypass validation, database safety or health checks.
- With writers stopped, the command dumps the installation's PostgreSQL and
  prepares schema through the candidate's spec 040 registry. Only the candidate
  starts after a successful migration. When recovery is needed, the prior
  executable checks the database history without changing it.
- Quatilo does not delete an installation database, restore a dump, or start
  the prior package after an unknown or incompatible committed migration.
- A release is discoverable only when both platform archives and index are
  complete. Reruns do not replace published assets.
