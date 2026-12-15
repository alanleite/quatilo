---
pageClass: entries-page
---

# How we work

These Contributing files describe how we build Quatilo; they live in the repository and are not part of the site. What Quatilo delivers to companies is in [Product](../product/why.md), and how its code works is in [Architecture](../architecture/overview.md). Our harness gives people and agents the same decisions, workflow and checks.

## Workflow

**Constitution and decisions**\
The [constitution](https://github.com/alanleite/quatilo/blob/main/.specify/memory/constitution.md) sets the principles and quality gates. [Decisions](../architecture/decisions.md) records cross-cutting implementation choices. Every plan follows both. Use `/speckit.constitution` to propose constitution changes.

**One component at a time**\
We build Quatilo one component at a time, starting with the [Runner](../architecture/runner.md). Before a component's spec, the component gets one architecture page that says what it does, its input and output, its ports and what is decided, as the final design. The maintainer approves that page in its own pull request, and only then does a spec implement it. What is built and what comes next live in [Build status](../status/build.md), which each spec updates as it lands.

**From spec to implementation**\
Use `/speckit.specify` to describe what and why, `/speckit.clarify` to resolve ambiguity, `/speckit.plan` for the technical approach and constitution check, `/speckit.tasks` to break it down, and `/speckit.analyze` to check the artifacts before any code. Then use `/speckit.implement` and `/speckit.converge` to implement and converge on the evidence. A spec chooses no technology, but it may name one already recorded in [Decisions](../architecture/decisions.md) when the feature is about it or depends on it.

**When nobody can answer**\
When an agent runs `/speckit.specify` or `/speckit.clarify` in a session no person answers, the command works in delegated mode: it returns all its questions at once, each with a recommended answer, and stops. When the answers come back, it records them under Clarifications in the spec and adjusts the requirements; `/speckit.clarify` also corrects checklist notes the answers make outdated. Questions beyond the three markers `/speckit.specify` allows are not lost: they stay in Assumptions as open questions, with the answer the spec assumes, until someone answers them. When `/speckit.clarify` follows in the same delegated session, it returns one list: the specify questions still open, once each, then only new questions. In delegated mode the clarify limit of five questions does not drop a question with real impact.

**Model review**\
Two models review the work at two points only, the artifacts in `/speckit.analyze` and the code after `/speckit.converge`, before the pull request; a round fixes only in-scope defects and turns the rest into follow-ups. A constitution violation still left after the one extra round becomes an exception pending the maintainer's decision, listed in the pull request, and starts no new round. The [`quatilo-review` skill](https://github.com/alanleite/quatilo/blob/main/.opencode/skills/quatilo-review/SKILL.md) holds the rules: who reviews, what they read, what a round may fix and how follow-ups are recorded.

**Docs stay current**\
Every feature updates the docs it leaves outdated, such as `AGENTS.md`, this page or an architecture page, even when its spec does not name them. A spec never lists that update as out of scope.

**Critical invariants**\
A spec lists its few critical invariants, the rules whose silent breakage would do real harm. Only these need proof that their test fails without the behavior: the behavior is broken on purpose, the test fails, and the behavior is restored. Other requirements need ordinary tests.

**Triage at merge**\
When a spec's pull request is merged, the maintainer triages each of its follow-ups from review: discard it, turn it into a spec, or defer it.

**Starting a feature**\
Run `bun run feature:start <branch>`. The branch starts with the three-digit spec number, such as `003-fact-log`. The command updates `origin/main`, creates the branch from it with no upstream, adds a worktree for it in a hidden `.worktrees` folder next to the repository, under the repository's name, and runs `bun install` there so the hooks work. It refuses a branch without the number, and refuses when the branch or the folder already exists or when a local or remote branch already uses the same number. Work, commit and open the pull request from that worktree.

**The session runs in the worktree**\
Start the agent session for a feature with its directory set to the feature's worktree, not the main checkout. OpenCode loads `AGENTS.md` files, project skills from `.opencode/skills` and commands from `.opencode/commands` from the session's directory upward, so a session started in the main checkout runs the instructions, skills and commands of `main`, not those of the branch. That is also why worktrees live outside the repository: a worktree inside it would load the main checkout's files from the parent folder as well as the branch's.

**Keeping a feature current**\
Run `bun run feature:sync` in the worktree. It fetches `origin/main`, rebases the current branch on it and runs `bun install`. It refuses on `main`, on a detached HEAD and when there are uncommitted changes, and aborts a rebase that stops on a conflict, leaving the branch unchanged. Push a branch already pushed with `git push --force-with-lease`.

**Branches and feature folders**\
`/speckit.specify` creates a folder under `specs/` for each feature and records its location in `.specify/feature.json`. The folder takes the number of the branch `feature:start` created, such as `specs/003-fact-log` on branch `003-fact-log`, because that number is checked against every local and remote branch, while a worktree's `specs/` holds only the specs already merged. Spec Kit itself creates no branch here. The spec, plan, tasks and supporting design documents live in that feature folder.

**Explore and verify**\
Use pstack to explore alternatives and verify work where its skills apply. It complements the Spec Kit workflow and deterministic checks; it does not replace human decisions or approval.

**Ponytail**\
OpenCode sessions in the repository load [Ponytail](https://github.com/DietrichGebert/ponytail), an MIT-licensed plugin that adds a "lazy senior developer" ruleset to every turn, plus its `/ponytail` commands and skills. `opencode.json` pins the version; OpenCode downloads that package from npm into its cache and runs it inside its own server, so it needs no Node. To upgrade, read the new release and change the pin. `/ponytail lite|full|ultra|off` sets the level for every OpenCode project on the machine, because the plugin keeps it in `~/.config/opencode/.ponytail-active`. Where Ponytail disagrees with a project rule, the project rule wins, as `AGENTS.md` says; `/ponytail-review` and `/ponytail-audit` are reports a person asks for, not model review.

## Checks

**Deterministic checks**\
Every check is a deterministic script that gives the same answer every time, and the `quatilo-verify` skill knows how to run them, so people and agents verify the same way.

**One command**\
Run `bun install`, then `bun run check`. It runs, in order: `lint`, `format:check`, `typecheck`, `architecture:check`, `database:check`, `markdown:check`, `contracts:check` (the event contracts schema drift check), `test:suites`, `test`, `docs:check`, `skills:check` and `pstack:models:test`. `test` runs `test:synthetic`: no PostgreSQL, Docker, network or model provider. `bun run check:fast` runs the same list with `test:fast` instead of `test` and without `docs:check`. Both read the list from `scripts/check.ts`. `bun run test:integration` runs integration separately, never as part of either local check.

**Time budget**\
The commit hook's `check:fast` has a 60-second wall-time budget, the synthetic `check` has 480 seconds, and `test:integration` has 480 seconds. The checks print timings and write `.check/timing-fast.md` or `.check/timing-full.md`; integration prints its time. A run over budget fails. Do not remove or weaken tests to meet a budget. Synthetic tests use four workers; integration uses one worker and one disposable database per CPU, at most four.

**Code rules**\
Two checks verify the rules in [Code structure](../architecture/code.md). `lint` runs Biome with the GritQL plugins in `scripts/code-rules/` and the rules set in `biome.json`: no classes, `this`, `instanceof` or decorators in any code Biome lints, no clock, randomness or other global effects in the domain and the application, and no mutation in the domain. `architecture:check` runs `scripts/check-architecture.ts`, which reads the files and imports of every workspace and checks what each folder holds, the direction of every import, how packages are declared and imported, that `src/ports.ts` holds only types, that each port has its fake, contract suite and both contract tests, and that fast tests never import an adapter. `scripts/code-rules.test.ts` and `scripts/check-architecture.test.ts` plant a violation of every rule and fail unless the check refuses it.

**Focused checks**\
Run `bun run lint`, `bun run format:check`, `bun run typecheck`, `bun run architecture:check`, `bun run markdown:check`, `bun run docs:check`, or `bun run test` to check one area.

**Hooks**\
`bun install` installs the repository's Git hooks. Before each commit the hook runs the fast checks, including when an agent commits. Every test file in an `integration` directory belongs to integration; all other test files belong to the synthetic suite. `test:suites` checks synthetic test files and their relative helpers for direct infrastructure imports and network calls, including loopback. It is a regression guard, not a sandbox against arbitrary subprocesses or dynamically constructed code.

**The merge gate**\
The merge gate is the GitHub Actions `check` job, green on the pull request's head commit. The `main` ruleset requires a pull request with approval from `@alanleite`, who owns all paths in `.github/CODEOWNERS`, and that `check` job from an up-to-date branch. New commits dismiss stale approvals. The private repository retains its administrator bypass for pull requests during the transition. The [public launch checklist](public-launch.md) sets up the ruleset with no bypass and `quatilobot` as the author of agent pull requests so Alan can approve them.

The Check workflow requires `bun run check` and all shards of `bun run test:integration` to pass on GitHub-hosted Linux, so the complete suite is not required locally before merge. Locally, run `bun run check:fast`, which the commit hook also runs, and the focused integration tests of what you changed, such as `bun run test:integration <file>`. A pull request that changes only docs needs only `bun run docs:check` locally. The Docker integration jobs split the suite across six isolated runners, with bundle installation in its own job. `.github/integration-timings.json` holds each integration file's duration in milliseconds, so Bun's `--timings` gives every shard a similar share of time and starts the slowest files first; a file it does not list counts as the average. Each shard uploads the durations it measured as an `integration-timings-<n>` artifact. To refresh the file, download them from a green run and merge them with `jq -s '{version: 1, files: (map(.files) | add)}' integration-timings-*/integration-timings.json > .github/integration-timings.json`. The GitHub-hosted runners of a private repository have two CPUs, so each shard runs two workers there. All jobs need only read access to the repository. Every workflow pins each action to a full commit SHA with its exact version in a comment, which `scripts/ci.test.ts` checks; Dependabot (`.github/dependabot.yml`) proposes action updates weekly. The separate Deploy docs workflow publishes the site, as [Writing docs](writing-docs.md#publishing) describes. The public launch checklist covers approving runs from outside forks; the setting is unavailable on a private repository, where fork workflows stay disabled.

**Release publication**\
`.github/workflows/release.yml` packages each commit pushed to protected `main`
as a `release-<commit>` pre-release on the test channel; a push that changes
only `docs/` and top-level Markdown files publishes nothing. To publish a stable
version, push a tag `vMAJOR.MINOR.PATCH` on a commit of `main`, such as
`git tag v0.1.0 <commit> && git push origin v0.1.0`; annotated and lightweight
tags both work. Its first job, `scripts/release-version.ts`, refuses a tag that
is not a plain version, points outside `main`, is not greater than every other
published version or names a commit another version already publishes.
The job that can write releases waits for the three platform builds and queues
behind other publication jobs. The Linux arm64 bundle is cross-compiled on the
Linux x64 runner with the upstream Bun runtime, whose digest the build checks.
In the new public repository, set the Actions variable `PUBLISH_RELEASES` to
`true` when ready to publish the first signed release. The workflow verifies
the provenance of the three public bundles and their index before running
them. It installs the preceding release on Linux x64, chosen by
`scripts/release-predecessor.ts`: the highest stable version below a version
tag, otherwise the nearest published release, test build or stable version, on
the candidate's first-parent history. It uses a
disposable database, user services and the preceding example
workspace without its optional plugin registry. It creates a Studio
account, then runs the installed release's `quatilo upgrade --from` the
candidate (the candidate's own CLI when the preceding release predates
versions and the candidate is the first one) and verifies the active version,
service health and account sign-in.
This exercises the compatibility launchers when existing service definitions
address standalone program paths. A public repository with no preceding release
instead proves a fresh install of the attested candidate. Missing packages or a
failed proof block publication. The build jobs have read-only access. A retry
resumes a matching draft and leaves a complete published release as it is. To
resume a partial draft, rerun the failed publication job to reuse its archives.
For a missed run, dispatch the Publish release workflow on `main` or on the
version tag. This workflow
runs after merge, separately from the pull request checks.
[Distribution and upgrade](../architecture/distribution.md) has the operator
commands; the [validation guide](../../specs/039-release-pipeline/quickstart.md)
has the disposable installation and release checks.

**Installed Runner configuration**\
Follow [Configuring the installed Runner](../architecture/distribution.md#configuring-the-installed-runner)
for operator use. Run `bun run test:integration apps/cli/test/integration/installed-release.test.ts`
to check the path against a disposable bundle installation and user services.

**Pull requests opened by Quatilo**\
For pull requests opened by a Quatilo installation, the synthetic `bun run check` still runs locally. After `/speckit.converge`, two model code reviews run as execution steps with the pull request already open and can send work back for correction. The same merge gate applies.

**Development database**\
`bun run test:integration` creates a disposable PostgreSQL container per worker, and removes them on completion, failure or interruption. Tests never use an externally supplied database. For manual development, `bun run db:up` starts the shared Compose database on `127.0.0.1:55432`; set `DATABASE_URL` as in `.env.example` and run `bun run db:prepare`. Every worktree shares it; never stop or recreate it for tests. Preparation refuses a pending migration unless the operator first coordinates every other service using that database and passes `bun run db:prepare -- --coordinated`. A database or PostgreSQL cluster from before V0 is not accepted: the operator provisions a fresh PostgreSQL container and volume using Docker outside Quatilo. The baseline SQL is frozen; later schema changes are ordered migrations. `bun run check` does not run integration or need Docker.

**Database integration subset**\
`bun run test:integration:db` runs the PostgreSQL subset selected in `scripts/test-suites.ts`; add new PostgreSQL tests there when they can run without Docker. With no Docker daemon, the harness needs PostgreSQL 17's `postgres`, `initdb` and `pg_ctl` together on `PATH` and a non-root account. It starts four clusters with private temporary data directories, passwords and loopback ports, and stops and removes them on exit. Schema resets verify the server's data directory before making any changes. The subset has a 480-second budget. Use the complete integration suite to verify tests that start containers.

**Integration queue**\
Run `bun run test:integration`, `bun run test:integration:db`, `bun run test:pilot` and `bun run launch:simulation` directly. They wait for the same machine-wide directory, `/private/tmp/quatilo-integration.lock` on macOS and `/tmp/quatilo-integration.lock` on Linux. The command records its PID, releases the lock after cleanup and recovers a lock whose recorded process is dead. Waiting does not count toward the test budget. During migration, a command inside the legacy `while ! mkdir` wrapper uses its ancestor's lock. The harness reclaims an empty lock after 30 minutes only when it finds no active integration or live legacy wrapper for that lock. Do not add new shell wrappers around these commands. An isolated CI job can set `QUATILO_SKIP_INTEGRATION_LOCK=1` when `CI=true`.

**The Studio web app**\
`quatilo up` serves the Studio web app, `apps/studio-web`, on `127.0.0.1:4320`, or on the address and port `--web-host` and `--web-port` name, such as the machine's LAN address so others on the network open it; the app reaches Studio only through its API, which its server passes on under `/api/`, over plain HTTP, so it stays off the internet. To run it by hand against a running Studio: `bun apps/studio-web/src/main.ts serve --studio http://127.0.0.1:4310 [--host <address>] [--port <n>]`; it builds the page when it starts, so restart it after a change. Screenshots and browser checks run only in the disposable browsers, which have no network: `/standalone` serves the page as one HTML file whose API calls queue in `window.quatiloRelay`, and a driver outside the browser, which the repository does not hold, passes each one to the app's server and answers it, as [the relay contract](https://github.com/alanleite/quatilo/blob/main/specs/008-studio-web/contracts/web.md#the-relay-of-a-standalone-page) says. `bun run check` renders the screens from recorded answers with `react-dom/server`, with no browser. Docker on the machine must share the folders `quatilo up` mounts into the Runner's sessions, the `--data` folder among them.

**Dashboard of the development database**\
`bun run dashboard` serves a read-only page, `apps/dashboard`, that follows the database `DATABASE_URL` names while we build. Tabs under its header choose a view, kept in the address (`#/runs`, `#/artifacts/<id>`, `#/executions`, `#/launches`, `#/installation`, `#/tables/<table>`), and the keys `1` to `6` switch them in that order. The Runs view's center is a timeline of runs: one bar per attempt, coloured by whether it completed, is running, was retried or failed, named by its skill and its place in its flow run, such as "Short note 3", and linked by a curve to the attempt that retried it. A person zooms and pans it with the wheel, a drag or the overview below it, picks a window of 15 minutes to 24 hours, follows the present or stops, filters by state, Runner, skill, flow run or artifact, searches by name, item id, flow run or artifact, and moves between runs with the arrow keys. A run that moved to the fallback model has a mark on its bar. Clicking a run opens its details: skill, the model that ran and, when it fell back, why, place, duration, attempts, tokens, the item id, its output, input and evidence files, each to view or download, and all of them in one zip. Above the timeline, four tiles count what runs, what waits, what completed and what failed in the window; below it are the facts as a table, narrowed by producer chips and a type select, each row opening its envelope in labelled fields and its payload to read as keys and values, with times in words, content hashes that open the content, and a switch to its JSON with a copy button: a Runner fact under its run and machine, and a Studio fact as a sentence of who did what to which version of which step of which flow, such as "mina approved version 1 of Frame the bet in Idea", under the run of the round that wrote that version, such as "Frame bet 1", with the artifact's short id; the queue and the stored contents no run cites. The Artifacts view lists Studio's artifacts newest changed first, with their latest flow and step, library and comments, searched by title, id, flow or creator and filtered by archive state; an artifact opens to its library, each file considered or disregarded with its size, the counts against Studio's limits (20 considered files, 100 MB per artifact, 10 MB per file) and the history of attachments, choices and files rounds added; its mockups, drawn without scripts, with each pinned comment as a numbered marker; and its flow runs, steps and versions with their model, reactions, fields and files. The Executions view lists the Orchestrator's executions, those waiting for a person first: stopped by a partial or unknown merge, held by a rollout wait, going, Resolved (a stop or rollout hold a person resolved, cancelled with its kind kept), cancelled or finished, filtered by those kinds and searched by name, artifact or id; a row opens to its steps, pull requests, facts and the resolution a person asked for, pending, refused or accepted. The Launches view shows each managed launch, those going first: its stage along the way to promoted or protected, its reason and what it waits for, its place among the launches waiting in its area, its A/B comparison with each group's value and sample, its protection checks with each reading against its limit, its effects, the decisions people asked for with the Orchestrator's answer, and the rollout its execution approved. Both read when opened. The Installation view shows the migrations the database applied and, when the dashboard runs with `DASHBOARD_DATA` naming an installation's data folder, as the installed service does: the installed version and those staged beside it, whether the services answer their health checks, the upgrade the journal records and the forced ones kept in its history, the backups upgrades took, and the capability plugins the workspace declares, each with the version installed or why it cannot load. It reads that folder without ever opening `state.json` or the dashboard's password file, and probes health only on loopback. The Tables view lists every table of the schema with its rows and size and shows the chosen table's newest 100 rows, by its identity column, else the time a row was written, else its primary key, searched by words in its plain columns, never binary, JSON or masked ones, and paged, binary columns as their size, read again every 2 seconds while open; a row opens as a readable record. Attempts are grouped by the Runner that held them, as the work queue and the Runner's facts name it; attempts with no recorded Runner sit in one group, Runner. `/snapshot` serves the page frozen with the board of that moment, to keep or to capture where the database cannot be reached. It listens on `127.0.0.1:4360` unless `DASHBOARD_HOST` and `DASHBOARD_PORT` say otherwise, such as the machine's LAN address to open it from another computer; it has no login, so it stays off the internet. Changes reach the open page within about a second through Server-Sent Events, with a heartbeat every 5 seconds while nothing changes. When the page hears nothing for 15 seconds, because the server, the database or the network stopped, its indicator says how long it has been without updates, running runs stop growing at the last moment it knows, and it reconnects and reloads the board by itself. The page asks the browser not to translate it. Its sessions are read only; an installation runs it as its own database user, `quatilo_dashboard`, which can read every table and write none, while `bun run dashboard` uses whichever user `DATABASE_URL` names. It masks anything that looks like a secret, also in downloaded text, and it shows a table the schema lacks, such as one a spec has not merged yet, as a problem in its part of the page. The page title names the database it follows, as host, port and database, never the credentials. Run one dashboard per database, each with its own `DATABASE_URL` and `DASHBOARD_PORT`, such as the development database on 4360 and a staging database on 4361. Stop it with Ctrl+C; to keep it running after the terminal closes, start it with `nohup bun run dashboard > <log file> 2>&1 &` and stop it with `pkill -f apps/dashboard/src/main.ts`, which stops every dashboard of the machine. It is a tool for us, not a Quatilo component.

**Runner tests**\
The Runner's integration and end-to-end tests need Docker and the pinned OpenCode image from `bun run runner:image`, but no provider credentials. `bun run test:integration` builds a test-only image with a scripted local provider, starts session containers without external egress and reaches OpenCode through a test-only relay. Unexpected provider interactions fail the run. Real containers exercise the Runner, OpenCode, tools, child sessions, access restrictions and limits; PostgreSQL is disposable. Synthetic responses do not prove current provider behavior or model quality. Missing prerequisites fail rather than skip.

**Pilot proof**\
Run `bun run test:pilot` with Bun, Git, Docker and the pinned session image available. It runs selected CLI, Studio, Orchestrator and Runner integration journeys in the same synthetic harness, with disposable databases, directories and ports, not the shared development database. It uses local Git repositories, a stand-in code host and scripted provider responses; no real provider or GitHub is exercised. [The proof guide](../../specs/066-pilot-proof/quickstart.md) describes the stopped-execution resolution journey, cleanup failures and limits.

**Orchestrator tests**\
The Orchestrator's end-to-end test, `apps/orchestrator/test/integration/orchestrator.e2e.test.ts`, starts Studio's and the Orchestrator's processes on the check's own database, plays the Runner on the real queue over local bare Git repositories, and serves the six GitHub routes the code host's adapter calls from a local stand-in, `apps/orchestrator/test/integration/github-stand-in.ts`. It needs Git on the machine, makes no model request and reaches no network: no test reaches GitHub or any other code host, and the GitHub adapter passes its contract suite against the stand-in.

**Simulated launch**\
Run `bun run launch:simulation` with Docker available to see the healthy,
breached-treatment and missing-protection scenarios. It starts Studio and the
Orchestrator on disposable PostgreSQL. Two scripted accounts approve the spec
and its `rollout.json` through Studio; the Runner is played on the queue and the
merge goes through a local code-host stand-in. The managed launch uses a test
clock and disk-backed provider fixtures, then prints the ordered launch facts.
No real vendor, credential or notification is used. The [spec 052 replay
test](../../specs/052-orchestrator-launch-simulation/quickstart.md) runs separately.

**Launch demonstration on the real clock**\
By decision of the maintainer, run this demonstration in a disposable environment with a simulated code host. No running installation or real GitHub access is needed.

1. Run the published Studio, Runner and Orchestrator with disposable PostgreSQL and a copy of the release's example workspace. Use its [`change` flow](../../examples/workspace/flows/change.yaml) as of release `7faa5e0`, normal execution and listener. Set up fixture accounts with separate `product` and `engineering` roles, a scripted model, disk-backed capability plugins with healthy readings and fresh observations, and a loopback code host backed by a disposable local Git repository.
2. On one artifact, complete Idea and Bet, then request a small README change. Have `product` approve the Spec version containing both `spec.md` and `rollout.json`; verify the Spec stays open. Have `engineering` approve that same version and then approve the Plan. Check that the Runner opens a local pull request and the Orchestrator waits for review. Simulate approval in the code host and verify the local merge.
3. Open the launch from the artifact. Confirm 50/50 exposure, then wait for the protection checks every two minutes through the ten-minute minimum window on the system clock.
4. Check Studio's comparison, sample counts, signed difference and approved decision criteria. Record an engineering decision to promote, with a rationale, and verify confirmed 100% treatment and experiment end. Save the approved version, code-host requests, merge commit, launch facts and Studio decision before removing the disposable services, workspace and database.

**Visual review**\
For a site change, run `bun run docs:check` and review screenshots of every affected page before reporting completion.

## Conventions without a check

These steps are agreed, but no script verifies them: people and agents follow them by convention, and whoever reviews the pull request looks for them:

- The visual review of every site page a change affects.
- The two model reviews, in `/speckit.analyze` and after `/speckit.converge`.
- A maintainer's approval before a merge to main.
- The maintainer's approval of a component's architecture page before its spec starts.
- The follow-ups from review, listed in the pull request description.
- The maintainer's triage of each follow-up at merge.
- The proof that each critical invariant's test fails without its behavior.
- The code rules no script sees in [Code structure](../architecture/code.md): `readonly` types in the domain, effects described as data, `throw` only for defects, and integration tests that test adapters only, beyond keeping adapters out of fast tests.
