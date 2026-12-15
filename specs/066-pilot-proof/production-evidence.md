# Historical Prod evidence

This is a sanitized observation of Quatilo Prod, not a test to run against Prod.
It was independently checked on 2026-12-14 against a private backup and
GitHub. The backup is a snapshot from 2026-12-12; it does not describe current
production or prove future behavior. The synthetic proof is separate. The
backup and the repository where these pull requests were merged are private, so
this record keeps only what the check found, without paths, identifiers or the
procedure used to read them.

## Merges

The backup contains a `pull-request.merged` fact for each of PRs #73, #74 and #75,
merged into `main` on 2026-12-10 and 2026-12-11. Each fact names
`orchestrator` as producer and `component` as actor kind. GitHub independently
reported each PR merged into `main` by Quatilo's GitHub App, with the same merge
commit as the fact.

These show that the Orchestrator recorded those merges and that GitHub confirms
the commits. They do **not** by themselves prove which process sent each merge
request: a bot identity is not a component identity, and an Orchestrator merge
fact can also record a merge observed at the code host.

## Linked session for #75

For the artifact and flow run behind PR #75, the backup records, in fact order:

1. A person approving plan version 3, the plan step finishing and the flow
   finishing. The next fact starts an execution from the listener
   `implement-after-change`, caused by the flow's end, and then its
   `implement` step with a work item.
2. Runner facts for that work item and attempt 1 record a container start,
   instructions sent to a session, and evidence stored for one session with
   zero unreadable sessions. A fact records PR #75 opened. The attempt's result
   records success, `claude-agent/opus` with no fallback, and usage of
   16,082,082 input and 112,413 output tokens. Its repository result names
   PR #75 and an end commit that matches the PR's head on GitHub.
3. The `implement`, `validate` and `review-claude` steps ending `done`, then the
   `merge` step starting. Review waiting becomes true and then false. Then the
   merge, the merge step ending `done` and the execution finishing with
   `quatilo` merged.

These records link a reported AI session and its usage to the same work item,
execution and PR. The session content, provider-side logs and billing were not
examined: the model and token figures are Runner-reported, not independent
confirmation of the provider, model version, billing or quality. The stored
facts do not demonstrate that every model in every configuration works.

## How it was checked

The check read only the `facts` table of the backup through a field allowlist,
without restoring the backup, connecting to any database or reading session
content, and compared the PR numbers, branches and merge commits with GitHub's
read-only record of the three pull requests. No Prod service, container, volume
or database was started, stopped or changed.
