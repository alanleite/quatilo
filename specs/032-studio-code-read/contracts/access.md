# Read access contract

A flow step declares `code: { read: true }` for all services or `code: { read: true, services: [web] }` for a subset. `read: false` is refused. The work payload and Runner step request carry `readCode: {}` or `readCode: { services: [web] }`. `readCode` and the writable `code` request are mutually exclusive.

The Runner exposes `/run/input/repositories.json` with `repositories`, each containing `service`, `path`, and `base` (the branch name); each path is `/run/repos/<service>`. Without access no repository mount or list is provided. A request with no matching declared services is refused as `request-invalid` without retry; a repository preparation failure ends the attempt as `repository-failed`.
