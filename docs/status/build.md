---
pageClass: entries-page
---

# Build status

What is built on `main`, what the next spec builds and which release brings the rest, for each component. The [Architecture](/architecture/overview) pages describe each component as it is designed, and [Releases](/status/releases) lists what each release delivers to a company. With Releases, this is the only part of the site that names specs, releases of a component, the state of the code and its gaps, apart from the dated posts in [Updates](/status/updates), which keep the state of their date; every change that alters what is built updates it.

## Development checks

The Studio Web HTTP adapter's integration tests exercise the real Studio and
its disposable database, including representative response fields and retry
and restart requests. They detect a one-sided change to a covered response
field; they do not validate every possible response.

GitHub Actions runs both the synthetic and Docker integration suites on pull
requests. See [How we work](https://github.com/alanleite/quatilo/blob/main/docs/contributing/how-we-work.md#checks)
for the merge gate.

The [Pilot proof](https://github.com/alanleite/quatilo/blob/main/specs/066-pilot-proof/quickstart.md)
combines disposable integration journeys, including Studio and the Orchestrator
resolving runs stopped by partial merges and by unknown merge outcomes.
It uses scripted model responses and a stand-in for GitHub, not live providers.

## Distribution

[The install script](/architecture/distribution#the-install-script) checks the
archive digest and GitHub provenance before running the downloaded CLI. It
installs the newest `vX.Y.Z` by default, `--version` selects an exact one, and
it refuses `--channel`; synthetic tests drive it under `sh` and `dash` against
a stand-in for the GitHub API. The release
build cross-compiles the Linux arm64 bundle on an x64 Linux runner with the
upstream Bun runtime, checked against its pinned digest; the workflow built
`v0.1.0`'s attested bundles that way. Its CLI usage and read-only validation
ran in an arm64 Linux container; a full arm64 installation or upgrade remains
unverified. Private releases
continue to publish without evidence.

[Spec 039](https://github.com/alanleite/quatilo/blob/main/specs/039-release-pipeline/spec.md)
builds macOS arm64 and Linux x86-64 bundles and adds the GitHub release workflow,
`quatilo install` and `quatilo upgrade`. A disposable bundled installation
exercises account creation, migration with data preserved and rollback after a
failed migration. Legacy source and Compose installations are not adopted. See
[Distribution and upgrade](/architecture/distribution) for operator instructions.

[Spec 074](https://github.com/alanleite/quatilo/blob/main/specs/074-local-release-upgrade/spec.md)
adds upgrades from a transferred release bundle for machines without GitHub access.
The installed CLI can select a public or private GitHub release repository
through `install` and `configure`.

`quatilo configure` applies code host settings to an installed Runner.
[Spec 085](https://github.com/alanleite/quatilo/blob/main/specs/085-distribution-proof/spec.md)
adds the installed Runner's preview address to `install` and `configure`. The
disposable bundle test verifies that configuration restarts only the Runner
and that an upgrade retains its settings. See
[Configuring the installed Runner](/architecture/distribution#configuring-the-installed-runner).

[Spec 093](https://github.com/alanleite/quatilo/blob/main/specs/093-cli-doctor/spec.md)
adds [`quatilo doctor`](/architecture/distribution#checking-a-machine) and makes
`quatilo install` download a missing session image before it creates anything.
Fast tests drive every check through fakes, and each new port operation passes
its contract suite on the real adapter. The disposable bundle test runs the
real `install` with a Docker that does not answer and with a failed download.
Doctor ran on a macOS arm64 machine with Colima; Linux linger and Docker
Desktop's start at sign in setting were read only from disposable folders laid
out like a real machine, not on a Linux host or with Docker Desktop.

Installed bundles support [status and logs](/architecture/distribution#inspecting-an-installation)
and [uninstall that preserves data](/architecture/distribution#removing-an-installation).
New macOS installations register log rotation at login, and `quatilo upgrade`
adds the agent to an older installation. Fast tests drive that step through
fakes, and nothing has run it on a real macOS installation made before the agent
existed. `status` shows the running CLI and the active release's version.
Reboot and login recovery with Docker starting late have not been verified.

Quatilo is in beta, and `v0.1.0` is its first public release; while
versions are 0.x, a minor version may make incompatible changes. The newest
version is `v0.1.1`. Only a pushed version tag publishes a release, with the
tag's message as its notes, as [Versions](/architecture/distribution#versions)
describes; a merge builds and proves the upgrade without publishing. The
`quatilo-release` skill proposes the version and changelog and tags after the
maintainer confirms. `quatilo upgrade` takes the highest version or the one
`--version` names, ignores a `channel` an earlier CLI recorded, and never
installs an older release; `quatilo --version` prints the running version.
Fast tests cover the tag checks, the notes read from an annotated tag, the
version and changelog the skill's script proposes, the rehearsal publisher,
downgrades and the predecessor of each candidate. The `v0.1.0` tag published
through the stable path of the workflow with provenance on its tag ref; with no
earlier release in the public repository, its proof was a fresh install. A
dispatched rehearsal of the tag path ran on the branch that introduced it; no
tag has yet been published through the annotated-tag path. Installations whose
CLI predates versions upgrade once with the target release's CLI, and a CLI
that follows the test channel switches once with `upgrade --channel stable`.

[Spec 097](https://github.com/alanleite/quatilo/blob/main/specs/097-studio-web-optional/spec.md)
lets an installation run without the Studio web app: `install --no-studio-web`,
`up --no-studio-web` and `configure --studio-web off|on`; `doctor` checks only
the services an installation lists. The disposable bundle test makes one
installation without the web app, and turns another one's web app off,
upgrades and rolls it back while off, and turns it on again; a composed
upgrade test on a synthetic service manager covers the web app off and on. An
installation from before this spec keeps its web app on until an operator
turns it off. A pilot found that the upgrade of such an installation to
`v0.1.0` started a web app whose unit the operator had disabled by hand,
because its `installation.json` still listed it. `quatilo upgrade --studio-web off`
turns the web app off before the upgrade changes any service. A composed
upgrade test of an installation in the shape these earlier versions write, with
the web unit disabled, shows the web app never active or enabled, in the
upgrade and in its rollback. On a real systemd user manager in a disposable
virtual machine, the `v0.1.1` CLI upgraded such an installation of a build from
before `v0.1.0` with `--studio-web off`, and the web unit never became active
or enabled. The dashboard is always installed. See
[The Studio web app](/architecture/distribution#the-studio-web-app).

[Restoring the previous installation](/architecture/distribution#restoring-the-previous-installation)
returns an installation to the version it ran before a successful upgrade, from
a capture taken right before it, with shell, systemd and PostgreSQL commands
and no command of its own. In a disposable virtual machine with a real systemd
user manager, the page's commands, run as written, captured such an
installation with the web unit disabled, the `v0.1.1` CLI upgraded it with
`--studio-web off`, and they restored it: the earlier version active, the
accounts as they were before the upgrade, an account made after it gone, sign
in working, the earlier CLI reading the installation, and the web unit never
active or enabled. The restored installation then upgraded again. A macOS
installation has no such procedure.

[Spec 094](https://github.com/alanleite/quatilo/blob/main/specs/094-cli-init/spec.md)
adds `quatilo init`, which writes the example workspace the CLI embeds, without
its plugin registry and with a team of the person running it, and a private
credentials folder; `up` and `install` find both in the current folder and
create the first account. A compiled CLI's `init` output passes the validation
of Studio, the Orchestrator and the Studio web app outside the repository.

`init --demo` embeds the five built capability simulators in the CLI's workspace
template and seeds a local state folder. It uses the private workspace `.env`
for the simulators' settings until the vault is built. The compiled Orchestrator
starts with that workspace on a disposable database and connects to all five
plugins. The default Studio web navigation offers **New feedback** in **Learning**.

The release workflow gates publication on the Linux x64 upgrade from the
preceding published bundle. That proof runs with disposable user services and
PostgreSQL and verifies account data across the upgrade. It does not establish
upgrade compatibility for workspace plugins.

[Spec 931](https://github.com/alanleite/quatilo/blob/main/specs/931-single-binary/spec.md)
packages one compiled executable. New installations run the dashboard as a
loopback service.
[Spec 944](https://github.com/alanleite/quatilo/blob/main/specs/944-dashboard-database-role/spec.md)
gives it its own database user, `quatilo_dashboard`, with SELECT on every table
of the schema and no write; schema preparation creates it, and new installations
keep its password in `state.json`. Upgrading from a release that already
installs the dashboard stores a separate private password for its unchanged
service definition. Upgrading an installation with no dashboard service does
not enable login for the database user. The upgrade proof exercises the
preceding release's installed CLI, including the paths required by service
definitions from the seven-binary bundle.

[Spec 108](https://github.com/alanleite/quatilo/blob/main/specs/108-postgres-password-file/spec.md)
takes the PostgreSQL superuser's password off the command line and out of the
container's settings: `quatilo install`, `quatilo up` and `quatilo upgrade` keep
it in a private file that the container mounts read only, as
[Installing from a package](/architecture/distribution#installing-from-a-package)
describes. Upgrading an earlier installation recreates its container on the
same volume. Fast tests cover the container arguments and the upgrade step on
fakes, including the return of the earlier container when the new one does not
start. The Docker contract, the disposable bundle test and the release upgrade
proof check `docker inspect` and `ps` after install, after upgrading a container
made the earlier way, and after a rollback. Installations that ran an earlier
release keep the superuser password that `docker run` and the container's
settings exposed to local users; the upgrade does not rotate it.

The seven-binary base (`f88886ad`) and the single-binary build used Bun 1.4.5
and the same release archive tooling. Sizes are in bytes; uncompressed size
is the decompressed tar stream.

| Platform | Compressed before | Compressed after | Uncompressed before | Uncompressed after |
| --- | ---: | ---: | ---: | ---: |
| macOS arm64 | 281,256,411 | 40,669,205 | 628,121,600 | 91,443,200 |
| Linux x64 | 357,766,083 | 51,586,209 | 768,491,520 | 111,482,880 |

The build verifies the Bun runtime input for each stock target and includes
the pinned runtime license materials in `THIRD_PARTY_NOTICES`. The
[rebuild instructions](/architecture/distribution#rebuilding-with-modified-libraries)
describe how to use modified libraries. They were verified on macOS ARM64 and
Linux x86-64 by rebuilding the pinned Bun with a modified JavaScriptCore and
TinyCC, building all seven Quatilo executables with it, and running Studio
validation and an Orchestrator plugin that exercised both changes.

Every component of the Bun inventory in `THIRD_PARTY_NOTICES` cites a full
license or notice text, and the publisher refuses bundles whose notices are
incomplete or come from a replaced runtime. The release workflow publishes
`runtime-sources.tar.gz` in a `runtime-sources-<revision>` release before the
bundles and refuses to publish them without it. Neither step has run in the
release workflow yet. The WebKit part of the archive was checked against the
inputs recorded by the two native builds and with a CMake configuration, not
with a complete rebuild from the archive.

The public workflow attests the index and the three bundles. The CLI verifies
provenance when installing or upgrading from the public source. A public
Quatilo release and its production verification remain part of the public launch.

## Runner

The design is in [Runner](/architecture/runner) and [Runs](/architecture/runs). The Runner is the first component built under [one component at a time](https://github.com/alanleite/quatilo/blob/main/docs/contributing/how-we-work.md#workflow).

**Built**\
The Runner of [spec 005](https://github.com/alanleite/quatilo/blob/main/specs/005-runner-postgres/spec.md), on the first Runner of [spec 004](https://github.com/alanleite/quatilo/blob/main/specs/004-runner/spec.md). It runs artifact sessions and, from [spec 015](https://github.com/alanleite/quatilo/blob/main/specs/015-runner-repositories/spec.md), code sessions, with subagents.

- `runner serve` takes `session.run` work items from the PostgreSQL work queue. It renews each lease, stops a run whose lease it cannot keep, keeps content and evidence in `quatilo.contents` through `packages/content-store`, and records its run events and `run.attempt-ended` as facts. It gives up an item at the item's own attempt limit when its requester set one, such as Studio for a round.
- `runner run-step` keeps running one step from local files, for development and tests.
- The request and the result carry files only.
- A request it cannot run fails with `request-invalid`, and its work item is given up after that one attempt; every other failure goes back to the queue up to the attempt limit.
- Code sessions, from spec 015: a request with `code` names the artifact's branch and how to prepare it (`continue`, `update` or `from-scratch`); the Runner reads every service of its workspace's `services/`, prepares each repository in the run folder from a cached bare clone, mounts each working tree on its own with no Git metadata, and after a session that would succeed commits, pushes only to the branch on the head it prepared (`branch-moved` otherwise), and ensures each pull request through GitHub's API. Spec 027 adds GitHub App authentication and retains the fine-grained token as an alternative. The result reports each repository's start and end commits and pull request; the outcome file is one more output file. `services/` uses the Pilot's format in [spec 015's contract](https://github.com/alanleite/quatilo/blob/main/specs/015-runner-repositories/contracts/workspace-services.md), shared in `packages/contracts`.
- Readable pull requests, from [spec 110](https://github.com/alanleite/quatilo/blob/main/specs/110-reopen-step/spec.md): a code request may carry `pullRequest` with the title, the links to the approved work and the footer, and the Runner builds the description from the session's `pull-request.json` summary, those links, the session's checks and the footer. It sets the title and description again on an open pull request when a later session writes the file, cuts the summary to fit GitHub's limit, and never fails a step over the file or a refused update. The example `implement-plan` and `validate-change` skills write the file. Tests cover the file, the description, the update on the GitHub stand-in and a code session end to end.
- Spec 099 adds [opt-in GitHub App commit signing](/architecture/runner#code-sessions). The Git adapter tests use a local GitHub stand-in; a private GitHub test repository confirmed detached signing and fetching with a GitHub Actions installation token.
- Each session mounts a copy of the workspace without `.env` or `.env.*` files, symbolic links, or hard links to those environment files. The source workspace is unchanged, and the separate AI credentials mount remains available. The Runner refuses a credentials folder containing a symbolic link, an environment file or an alias to one.
- Every Runner has a name, from its configuration or the hostname, and a new instance at each start, from [spec 006](https://github.com/alanleite/quatilo/blob/main/specs/006-runner-identity/spec.md). Each attempt records who claimed it, every Runner fact names its Runner as actor, and `run.attempt-ended` names the Runner that held each attempt. A second `serve` with the same name on the machine refuses to start, and `serve` removes at start the containers and run folders an earlier `serve` of its name left.
- The workspace may select a local session image in `models.yaml`; without one the Runner uses its configured OpenCode image by digest. The container runs as the engineer's user and group.
- Spec 077 adds opt-in [session previews](/architecture/runner#session-previews) for individual execution steps. Real Docker tests verify the assigned URLs and cleanup; a disposable Chrome browser reaches the preview on the Runner host's LAN address.
- WorkSource, ContentStore and RunEvents each have a local adapter and a PostgreSQL one, and both pass the port's contract suite.
- End-to-end tests run `serve` through the queue with a main session and subagents, and `run-step` as a code session that pushes to a local bare repository and opens its pull request on a local stand-in of GitHub's API. OpenCode runs in real isolated containers with scripted local model responses; no live provider is tested in the merge gate. The Git adapter's contract suite runs on local bare repositories, every path of spec 015 included.
- On Linux, the container's user and file access were proven once on Ubuntu with Docker Engine ([the proof](https://github.com/alanleite/quatilo/blob/main/specs/005-runner-postgres/linux-proof.md)).
- [The proof's report](https://github.com/alanleite/quatilo/blob/main/specs/004-runner/poc-report.md) of spec 004 settled the end signal with background subagents. From [spec 012](https://github.com/alanleite/quatilo/blob/main/specs/012-round-speed/spec.md), the Runner asks OpenCode whether it is ready every 100 ms and reads a run every 250 ms, ending on finished readings that span 500 ms; the orchestrated end-to-end tests run on these intervals.
- The fallback model, from [spec 018](https://github.com/alanleite/quatilo/blob/main/specs/018-workspace-models/spec.md): a request may carry the main session's thinking, sent to OpenCode as the model's variant, and a fallback model with its thinking. When OpenCode reports that the provider refused the credential, ran out of usage, rate-limited the call, failed on its side or broke the connection, and while it waits 30 seconds or more to retry one of the last three, the same session moves to the fallback within the attempt and goes on; a second failure, no fallback or a refused switch ends the run `provider-failed`. Every result says in `ran` what the main session ran on and why it fell back, and `run.model-fallback` records the switch with the provider's error. The AgentSession contract and end-to-end tests use scripted provider failures; they do not verify a live provider.
- Spec 031 connects `claude-agent` and waits for the requested model before the primary session or fallback uses it. Fast tests exercise the preparation with a fake.

**Where it differs from the design**\
What the code on `main` does differently from the design pages:

- The content store keeps every file in PostgreSQL: there is no S3-compatible storage for large files.
- The [vault and per-step session variables](/architecture/runner#session-variables), their audit and output protection are not built.
- `services/` and the Runner's `code` configuration use the Pilot's formats of spec 015; [Workspace](/product/workspace) still shows `services/` as an illustration, whose `metrics` and `environments` the Runner refuses.

**Known gaps and risks**\
Risks and unproven points of the code on `main`:

- The session's network is open by design, as [Runner](/architecture/runner#rules-it-keeps) describes: the main session and every subagent can reach any address and read the credentials folder, so nothing in Quatilo stops them from reaching PostgreSQL, the machine's other services or other machines on the local network, or from sending the credentials out. A company that needs a restriction sets it in its own infrastructure.
- Workspace files must remain unchanged while the Runner copies them: an environment file or alias added concurrently after its initial scan is not protected by that scan.
- A skill or configuration that is a symbolic link is omitted from the session's workspace copy and may make the skill unavailable there.
- OpenCode 2.4.5 still answers its V1 routes, such as `/session`, without the per-run password that protects its V2 routes, so another process on the machine could drive a session through them (follow-up T067 of spec 004).
- No sign of life: a Runner that crashes leaves its work item claimed until the lease runs out, about two minutes; restarted, it removes its leftover container and folder, but the attempt still waits for its lease.
- An ordinary stop cancels active attempts. The upgrade handoff uses the managed Runner's local drain control; see [Distribution and upgrade](/architecture/distribution#upgrading-a-machine).
- Names are unique across machines only by rule: nothing refuses two machines with the same name.
- The name lock is a file in `/tmp`: another local user who creates `/tmp/quatilo-runner-<name>.lock` first keeps that Runner from starting, and the check that the file is not a link happens just before SQLite opens it, not atomically with it.
- A workspace from before [spec 018](https://github.com/alanleite/quatilo/blob/main/specs/018-workspace-models/spec.md) fails every round until it holds a `models.yaml` and its `studio.yaml` has no model, and a database from before it needs `alter table quatilo.versions add column ran jsonb` before Studio records a version on it.
- Databases and PostgreSQL clusters from before V0 are not accepted. The operator provisions a new PostgreSQL container and volume outside Quatilo; old data is not adopted.
- What a killed `run-step`, a renamed Runner or a Runner killed the instant after creating a run folder leaves is removed by hand.
- Retries cost: only success completes a work item, so a paid failure, such as a timeout, runs up to the attempt limit times, three by default.
- Subagents do not fall back: a child session keeps its agent's model, and its provider's failure goes to the main session's skill.
- A run that fell back reports its usage as unknown, since the call the provider refused records no token counts.
- OpenCode Go's real weekly limit was observed as `provider.go-limit` with HTTP 429 during a past provider check; the Runner recognizes it as a usage limit. A real fallback after that limit has not yet been observed, and the real five-hour limit's error remains unverified: on the stand-in, a 429 that names a usage limit reads as `provider.quota` and one with a long `retry-after` as `provider.rate-limit`.
- The fallback runs with the request's context limit, whatever its own window (follow-up T018 of spec 018).
- On Linux only Docker Engine on Ubuntu was tried, with no model call; the integration suite also runs on macOS.
- Runner tests use local repositories and a GitHub stand-in, not the real GitHub.
- In token-file mode, the token goes to every HTTPS repository a service names, not only to the code host's; the repository cache is never cleaned and grows with every repository and branch; pushes across repositories are not atomic.
- Follow-ups that still need a decision are listed in the tasks of [spec 004](https://github.com/alanleite/quatilo/blob/main/specs/004-runner/tasks.md), [spec 005](https://github.com/alanleite/quatilo/blob/main/specs/005-runner-postgres/tasks.md) and [spec 015](https://github.com/alanleite/quatilo/blob/main/specs/015-runner-repositories/tasks.md).

**Next**\
The Pilot proof exercises the code-session path and records its limits; sandbox repositories remain the intended Pilot setting.

**By release**\
What each release brings, as [Releases](/status/releases) lists for a company:

- Pilot: sessions that change code and open pull requests, built by spec 015; the automated tests use local stand-ins.
- Foundation: the Runners' sign of life, and Runners in parallel on more than one machine.
- Not placed in a release: S3-compatible storage for large files; a local cache of content and reused folders, as [Releases](/status/releases#later) lists.

## Studio

The design is in [Studio](/architecture/studio), [Artifacts](/architecture/artifacts) and [Communication](/architecture/communication).

**Built**\
The first delivery of [spec 007](https://github.com/alanleite/quatilo/blob/main/specs/007-studio/spec.md): Studio as an API, run from the repository with Bun, connected to the Runner through the work queue.

- `apps/studio` serves the Studio API on `127.0.0.1`, first specified in [spec 007's API contract](https://github.com/alanleite/quatilo/blob/main/specs/007-studio/contracts/api.md), and the updates stream, a refresh signal that follows each artifact's revision every second.
- From spec 095, Studio serves its routes from one list in `apps/studio/src/domain/api.ts`, and [`apps/studio/openapi.yaml`](https://github.com/alanleite/quatilo/blob/main/apps/studio/openapi.yaml), offered on the site as [`studio-openapi.yaml`](/studio-openapi.yaml), documents each of its 30 routes as served: parameters, token, bodies, errors with their codes and statuses, and the three event streams. Synthetic tests compare the list with the document both ways, compare the error codes with Studio's, and check every answer, and every request Studio accepts, of Studio's API tests against it; changing the router kept its answers to 7.3 million compared requests. [Build your own app](/architecture/build-your-own-app) teaches a company's client on that API, with the Studio web app as its reference.
- [Spec 053](https://github.com/alanleite/quatilo/blob/main/specs/053-studio-list-queries/spec.md) adds a parallel versioned artifact list with bounded cursor pages, archive, flow, current-step, needs-me and updated-since filters, and one authenticated collection stream. It preserves the existing list. A fresh list uses current roles, but a role-file change alone does not change an artifact's update time or signal the stream. A coordinated database migration adds update times and the collection revision.
- Spec 061 shows stopped merge executions and their reasons, adds a stopped filter and includes them in needs-me for restart roles. Studio records a person's resolution note; the Orchestrator acknowledges or rejects it, releasing only the matching stopped run. Home and the artifact show the pending work. The collection stream signals when stop, request, rejection and resolution facts are projected; roles are read again on refresh.
- The web app on the versioned list, from [spec 070](https://github.com/alanleite/quatilo/blob/main/specs/070-studio-web-parity/spec.md): Home's "Waiting for you" is the active list's work needing the person, up to five pages of 100, with a step read only for each open step on it and a failed round offered as "Ask AI again"; spec 061's stopped executions come from the list too, read from the artifact only to know which the person may resolve, and its "Stopped executions" view from the `executionStopped` filter; "Moving forward" and review waits come from up to five pages of the active list and the activity of the artifacts whose latest flow run finished or that wait for the person. The artifacts list filters by Active, Archived or All, flow, step, needs me, stopped executions and changed since (24 hours, 7 or 30 days), keeps the filters in the address, pages with "Load more" without repeats, and offers Unarchive on archived rows; `#/archived` is that list with Archived chosen. Home and the list follow the one collection stream: a list showing one page reads again, a longer one says it changed and offers Refresh. The boards, the artifact journey and the titles from the navigation file still read the unversioned list on each screen change, and Home's path marks use the full artifacts that list gives.
- Flows and the catalog are read from the workspace each time they are used and validated strictly; a flow run keeps a copy of its flow. Any signed-in person starts a flow on a new artifact or on one with no flow run going.
- Flows that require other flows, from [spec 009](https://github.com/alanleite/quatilo/blob/main/specs/009-flow-requires/spec.md): a flow's `requires` lists flow ids; a flow with requirements starts only on an artifact where each has a finished flow run, never on a new one, and a flow runs once on an artifact. Loading refuses a required id no valid flow has, a requirement cycle and a requirement on a refused flow. Each artifact answers the flows that ran on it and whether they finished, and one artifact every flow with whether it can start there and why not, from the same decision the start uses; a refused start answers `requirements-unmet` or `flow-already-ran`.
- Steps with read-only fields, inputs and fields a round adds, of any component the catalog declares; inputs each person reads only while the version is open; comments; reactions with the person's roles and snapshot; the rule of a minimum of people and required roles; every write refused on a stale version, while a round writes, after it failed and on a finished step.
- Rounds as `session.run` work items with the round's attempts left as their limit; versions recorded from `run.attempt-ended` after Studio's checks of `fields.json`; an invalid result enqueues the round again with what was wrong; after three attempts the round fails with `round.failed` and anyone asks again.
- A step can request read-only service code for its rounds: Studio carries the selection in the work item, and the Runner prepares the current base branches and mounts the repositories read-only, as [spec 032](https://github.com/alanleite/quatilo/blob/main/specs/032-studio-code-read/spec.md) describes.
- Studio's facts, `version.approved` among them; separate database users, with row-level security letting only Studio's insert approvals.
- Spec 028 stores an artifact title, generated from a workspace-declared field until a person edits it through the API. Artifact activity records the person edit and associates a Runner PR-ready event with its execution when a matching work item is available. A database retaining earlier data needs the two new artifact columns before Studio starts.
- Archiving an artifact, from [spec 041](https://github.com/alanleite/quatilo/blob/main/specs/041-archive-artifacts/spec.md): a signed-in person archives an artifact while its flow waits for a person, but not while work is admitted or running or an execution has stopped for a person. Studio checks work and holds the artifact row while archiving; the Orchestrator checks the archived state under a row lock when starting an execution. The web app offers Archive, explains a refusal, and lets a person unarchive from the archived view. The first post-V0 migration preserves existing data and permits a waiting flow to be archived.
- Local accounts with argon2id hashes behind the Authentication port, and roles from `teams/` behind the Roles port. From [spec 010](https://github.com/alanleite/quatilo/blob/main/specs/010-user-password/spec.md), Studio's `user-password` replaces an account's password and ends its tokens at that moment; both account commands read the password from a hidden prompt on a terminal, or from the first line of standard input, and refuse one outside 8 to 1024 characters, a rule kept in one function, `apps/studio/src/domain/password.ts`.
- `examples/workspace` holds a team, the catalog with `text`, `textarea`, `number` and `mockup`, and, from [spec 013](https://github.com/alanleite/quatilo/blob/main/specs/013-bet-cycle-workspace/spec.md), the [standard flows](/product/workspace#the-standard-flows) of the bet cycle with their skills: `idea` (`register`, `frame`), `bet` (`evidence`, `decision`), `change` (`spec`, `plan`) and `learning` (`read`), each requiring the one before, and `fix` (`describe`, `plan`), which requires none. The `change` spec's skills can write a one-file HTML mockup. The standalone `feedback` flow shows a required input in a skill-free form that people approve directly. From [spec 012](https://github.com/alanleite/quatilo/blob/main/specs/012-round-speed/spec.md), `round.md`, which `studio.yaml` names, holds what every round shares: what the request holds, what to write and the language rule; each skill says only the source it reads in the request, the fields it fills, whether it asks and the files it writes. A fast test holds every step's fields, skills and rule, and checks each skill's outline, that it names its step's read-only fields, no other skill and not the input file, and what the round text covers.
- An end-to-end test runs `idea` then `bet` through `quatilo up`, the API, the queue and the real Runner with scripted model responses, with a product person and an engineer: `bet` refused on a new artifact, the form waiting for a product person, each person's observation and verdict hidden from the other while the version is open, and the decision finished by both; tests that play the Runner on the real queue prove the self-healing rounds with no model call.
- The Studio web app of [spec 008](https://github.com/alanleite/quatilo/blob/main/specs/008-studio-web/spec.md), `apps/studio-web`: a React page on the Studio API, served by a small Bun server that passes `/api/*` to Studio, and started by `quatilo up`. It signs people in, lists artifacts with the flows that finished on each, and starts flows: on a new artifact only the flows without requirements, on an existing one only the flows Studio says can start there, with why each other flow cannot, and shows a step from its version's own structure through a component map holding `text`, `textarea`, `number` and `mockup`, an unknown component shown as data; read-only fields with comments, each person's own inputs saved when they leave a field, the step's screen or the page, and before a reaction, the fields AI added, the rule's progress when a version is ready for approval, the history, a round writing or failed with asking again, and a finished step with what each approver wrote. Editable versions show the send action, or Approve on a skill-free step, instead of the approval summary; future steps stay in the step navigation, not as empty cards. It reads again on each signal of the updates stream and says when the stream has been silent for 45 seconds. The step response names the fields the step declares and its skills for it.
- The Studio web app uses the documentation site's light and dark identity; people can switch themes, and the browser keeps their selection.
- The artifact file library accepts attachments, keeps their history and lets people consider or disregard them. Rounds receive the considered selection frozen at their start, including on retries; versions retain that selection and eligible files a round writes under `files/` enter the library. Reactions bind to the selection revision and hashes, and execution receives the files recorded with the finished step. The web app offers the library, describes its history, shows generation and current or approved selections, and downloads version files on step and version pages.
- From [spec 022](https://github.com/alanleite/quatilo/blob/main/specs/022-studio-artifact-events/spec.md), Studio projects selected Studio and Orchestrator facts into artifact activity, with authenticated history and a resumable stream; the web app displays execution activity and the artifact timeline. A database created before this spec needs the new `quatilo.artifact_events` table and its index and grants before Studio starts.
- From spec 025, Studio refuses approval on a skill-driven step while a version has any input, and a revision skill processes the submitted answers before people approve a read-only version. Skill-free steps can instead be approved with inputs. The Studio web app shows Approve only where the step response lists `approve`, so on a skill-free step it appears once the person's required inputs are saved, and the inputs the person changed are saved before the approval; before this, the web app hid Approve on every version with inputs. A contract test runs a skill-free step from an empty required input to approval against the fake and against a real Studio. An omitted rule defaults to one person with no required roles. The standard idea and fix forms have revision skills, and the web app offers sending for review on versions with inputs.
- A round explained by the workspace, from [spec 012](https://github.com/alanleite/quatilo/blob/main/specs/012-round-speed/spec.md): Studio writes no sentence of a round; its instructions are the round text `studio.yaml` names, read at each round, and the request as JSON, which lists each version's file paths and the output folder. Studio records from the Runner's `run.validated` which Runner holds a round's attempt, and the web app shows a writing round's running time, its Runner and, quietly, a retry. `scripts/time-rounds.ts` times the example flows' rounds through `quatilo up`, phase by phase and turn by turn, from the queue, the facts and the evidence; [the diagnosis](https://github.com/alanleite/quatilo/blob/main/specs/012-round-speed/diagnosis.md) holds the measurements.
- Clear feedback after a reaction, from [spec 011](https://github.com/alanleite/quatilo/blob/main/specs/011-reaction-feedback/spec.md): a reaction with the same decision, roles and snapshot as the person's last one on the version records nothing; the web app says what the person's reaction on the version is, whether it counts, and what the rule still waits for, by number of people and roles by name, or that AI is writing the next version, and the button of their reaction cannot repeat it unless their inputs changed since.
- Rounds are told that a field's name has lowercase letters, digits and dashes, and an invalid name's problem says so, since a round kept naming an added field with underscores until its three attempts failed.
- The workspace's models, from [spec 018](https://github.com/alanleite/quatilo/blob/main/specs/018-workspace-models/spec.md): every round's model, thinking and fallback come from `models.yaml` and what its step changes, by a rule in `packages/contracts` shared by Studio and the Orchestrator; `studio.yaml` keeps the context limit, timeout and optional round text path. A missing or invalid models file, or a model whose provider `opencode.json` does not declare, fails the round with those problems. Studio keeps with each version what wrote it, the API answers it on the current version and the history, and the web app shows it on the version, saying when it was the fallback and why; the example workspace's default is OpenRouter's Claude Haiku 5.5 and its fallback the same model through OpenCode Go, both with thinking `low`.
- The web app uses `studio-navigation.json` from the workspace when present, or its bundled `apps/studio-web/src/adapters/page/navigation.json` otherwise, to arrange flows into stages, boards and a journey. Path rules show states supported by step reads or activity; missing evidence stays unknown. Home shows open steps needing the person's attention, recorded review waits and work moving forward; it also works when the navigation file does not match the workspace. Artifact and step pages retain the available flow, field, version and reaction details. The separate execution page shows projected activity, returns, pull requests and review waits. Step attempts count that step's observed starts only when their run-wide sequence is complete; otherwise their number is unknown. Studio's artifact title takes precedence when present.
- The web app shows read-only text fields as Markdown (lists, links, code, bold and italic) parsed by its own small renderer into elements, with only `http:` and `https:` links; each field is its own panel. The step response gives `callerRoles`, the roles the caller holds, and the step page hides Approve with the reason when the caller holds none of the rule's roles, or once they approved the shown version. The artifact header shows the title with "Rename". The execution page shows the latest run open and the earlier ones collapsed with why each ended, "Run again" beside the latest run with a warning before running from scratch, a confirmation only once the new run started, and an "After approval" box with the merge state the activity proves, "Unknown" otherwise. The stage pills are green when done, blue for the one current stage and grey otherwise, each with its state in text; after a rerun is asked, the stages after the execution are grey until the new run starts. These screens were checked by rendering, not walked through in a browser.
- [Spec 062](https://github.com/alanleite/quatilo/blob/main/specs/062-extensible-review/spec.md) adds a subset of JSON Schema for catalog values and stores each field's validation with its version. Comments may carry a small opaque anchor, with an optional file belonging to that version. The `mockup` component in Studio Web previews static HTML from that version and shows pinned and plain comments, including in history. An existing database needs the ordered `004-studio-comment-anchors` migration before Studio starts.
- Studio Web adapter tests render loaded mockups with pins from the selected version, and exercise the **Resolved** button through the HTTP adapter with recorded responses. These cover the controls, not a full stopped-execution journey.
- Artifact tags and flow history in the list, from [spec 109](https://github.com/alanleite/quatilo/blob/main/specs/109-artifact-tags/spec.md): a flow's `tags` apply when its run starts and a step's `tags: { apply, remove }` when it finishes, from the run's copy of the flow; a tag is lowercase letters, digits, `-` and `:`, at most 32 characters, and a flow with any other tag is refused. Each change of the set records `artifact.tags-changed` with Studio as its actor and reaches the artifact's activity. Reading an artifact, both lists and each summary of the versioned list carry `tags`; each summary also carries `finishedFlowRuns`, and the versioned list filters by `tag` and `finishedFlow`. The example `fix` flow tags its artifact `hotfix`. The web app shows the tags on the artifact's header and its list row, and describes a tag change in activity; it has no tag or finished-flow filter of its own. An existing database needs the ordered `005-studio-artifact-tags` migration before Studio starts. Tests cover the format, the flow's validation, apply and remove, the facts and the activity on the fakes, and the list's fields and filters on the fake and on PostgreSQL.
- Reopening a finished step, from [spec 110](https://github.com/alanleite/quatilo/blob/main/specs/110-reopen-step/spec.md): a person holding one of the roles a flow names under `reopen` reopens a finished step of the artifact's newest flow run with a reason through `POST /flow-runs/{id}/steps/{step}/reopen`. Studio refuses an archived artifact, a run that is not the newest, an unfinished step, an artifact frozen by a merged pull request, an execution running or stopped or a flow end the Orchestrator has not read yet, and a person without the role; reading the artifact and the step says the same beforehand. A new flow run copies the reopened run's versions with their inputs, comments and reactions, carries the steps before the reopened one as finished, and starts the reopened step with a revision round whose request holds `reopened`. The reopened run becomes `superseded` and takes no write. Studio records `step.reopened` and one `version.approval-lost` per step that lost its approval, and `flow-run.finished` now names the artifact's title. The example `change` and `fix` flows let engineering reopen, and `change` tags its artifact `feature`. The web app offers Reopen with a reason on the step page, says why when it cannot, and shows superseded runs, who reopened and why, and the activity lines. An existing database needs the ordered `006-studio-reopen-step` migration before Studio starts. Tests cover reopening the last and a middle step, the lost and new approvals under the same rule, the refusals, the superseded run, the store contract on the fake and on PostgreSQL, and the activity.
- Only deliveries for people enter the library, from the amended FR-003 of [spec 065](https://github.com/alanleite/quatilo/blob/main/specs/065-ai-library-rounds/spec.md): a round's files enter the artifact's library only when it writes them under `files/` in its output folder; `spec.md`, `rollout.json` and every other file outside it stay only in their version, so they no longer pile up in the library and in an approval's files round after round. Before this, every file of a supported type a round wrote entered the library considered. History is not edited: an artifact keeps the files its earlier rounds added, with their state, and the rule applies to rounds recorded from this change on; a person can disregard an old system file. The rollout check still reads `spec.md` and `rollout.json` from the version. The example `round.md` tells rounds where files for people go. Tests cover output outside `files/` kept out of the library and the approval, a delivery entering considered, several rounds without accumulation and people's files unchanged, on the fakes and on PostgreSQL.

**Where it differs from the design**\
What the code on `main` does differently from the design pages:

- No authentication or roles plugin interface: local accounts and `teams/` are built in as the first adapters. This is separate from the Orchestrator's capability plugins.
- `teams/` and Studio's options, `studio.yaml`, use the Pilot's formats in [spec 007's workspace contract](https://github.com/alanleite/quatilo/blob/main/specs/007-studio/contracts/workspace.md); [Workspace](/product/workspace) still shows them as illustrations.
- A session token lasts seven days. Signing out ends that token; an operator's password change ends all tokens for the account. There is no account removal.
- Only the versioned list and its stream are under `/v1`; every other route is unversioned. Studio sends no CORS headers, so a browser app on another origin needs a same-origin proxy. Both are recorded as follow-ups of spec 095, not decided.
- The OpenAPI document is written by hand from the code, not generated from it. Streams are checked only as documented event streams and files by their content type; query parameters are not checked against it; no API test calls the launch decision route, whose launch object is checked from the domain, and no API test answers an upload with 413 or 422.
- The reverse-proxy settings in [Build your own app](/architecture/build-your-own-app) are not verified: no test runs a reverse proxy in front of the web app.
- A database from before spec 012, such as staging, needs `alter table quatilo.round_items add column if not exists attempt integer check (attempt > 0)` and `alter table quatilo.round_items add column if not exists runner text check (runner <> '')` before Studio of spec 012 starts on it.

**Known gaps and risks**\
Risks and unproven points of the code on `main`:

- The end-to-end test proves one run of `idea` and `bet`, including submitted answers and revisions, by structure only; whether the skills write good fields, and a decision or an outcome as exactly one allowed word, is not tested.
- The rounds of `change`, `learning` and `fix`, and revision skills outside the exercised `idea` and `bet` path, are checked as files but never run in a test.
- Studio's end-to-end test uses scripted rounds rather than a live model. Invalid round results and retries are covered separately; a synthetic round does not prove model quality.
- Nothing blocks starting `change` after a `bet` whose decision is stop or reframe: the decision is a text field, and Studio checks only that `bet` finished. The spec's first sentence then says the bet's decision was not to build.
- A next bet cites the artifact it came from only as text; artifacts have no link between them.
- The Studio web app has no browser test in `bun run check`: its screens are rendered from recorded answers without a browser, and they were walked through the app in disposable browsers, relayed to a real `quatilo up` by a driver the repository does not hold, at 1440 and 390 pixels wide: the `idea` flow from before spec 013 once, the cycle's screens once on a workspace written for the walk with the navigation file's flow ids, and `idea` then `bet` once on `examples/workspace`, up to a decision one approver approved.
- The cycle's screens read more: titles take one step read per artifact where the `idea` flow ran, read again on each screen change until that step finished, and the boards read the unversioned list, which suits tens of artifacts, not hundreds. The boards do not follow the collection stream; they read again when the person moves between screens. Home reads at most fifteen pages, one step per open step needing the person and activity for some artifacts on each collection signal, without coalescing a burst of signals.
- Left out of the cycle's screens because Studio does not give what they need: people's names and roles, dates per step and the flow-health indicators built on them, stopped bets as a filter and links between artifacts.
- Opened on the local network, the web app passes the Studio API there over plain HTTP; the token travels unencrypted. The web app keeps the token in `localStorage`, where any script on its origin can read it.
- A sign-in with the old password that is already past its password check when an operator changes the password can still get a token that survives the change; running `quatilo user password` again ends it.
- The updates and activity streams check their token before each message and on idle polls. A token can end between a check and its message; bytes already sent cannot be recalled.
- Follow-ups that still need a decision are listed in the tasks of [spec 007](https://github.com/alanleite/quatilo/blob/main/specs/007-studio/tasks.md), [spec 010](https://github.com/alanleite/quatilo/blob/main/specs/010-user-password/tasks.md) and [spec 013](https://github.com/alanleite/quatilo/blob/main/specs/013-bet-cycle-workspace/tasks.md).

**Next**\
See the remaining [Pilot scope](/status/releases#pilot).

**By release**\
What each release brings, as [Releases](/status/releases) lists for a company:

- Pilot: the `mockup` component and the extensible field and comment contract are built.
- Foundation: everything in Studio through its API. Flows on an existing artifact and the refresh signal for apps, which Releases places here, are already built.
- Not placed in a release: plugins that replace authentication and roles; running a flow again on an artifact where it ran, which would replace its final result. Tags that flows apply to an artifact are already built.
- First release: metrics in every spec, context for decisions, typed fields with components, and optional UI components.

## Orchestrator

The design is in [Orchestrator](/architecture/orchestrator), approved by the maintainer, and in [Communication](/architecture/communication#runners) and [Decisions](/architecture/decisions).

**Built**\
The first delivery of [spec 016](https://github.com/alanleite/quatilo/blob/main/specs/016-orchestrator/spec.md), up to the merge, with no deploy:

- `apps/orchestrator`, `orchestrator serve --workspace <folder>`, which `quatilo up` starts as the components' database user. Its fact reader `orchestrator` begins after the last fact written when it first runs, so facts from before it ever ran start nothing.
- Listeners on `flow-run.finished` of a named flow start an execution run on the artifact, keeping a copy of the execution; an artifact holds one execution run going or stopped for a person at a time.
- Executions of session steps and one last `merge` step, with `onFail` going back to an earlier step within that step's one limit, which every return counts. Each session step is one `session.run` on the artifact's branch, `quatilo/<artifact id>`, carrying the final version of every finished flow step of the artifact, which Studio's `step.finished` now names with its files. A session ends with `outcome.json`: done goes on, failed goes back or cancels, needs cancels; a missing or malformed file, or a work item given up, is a failure.
- Spec 033 carries each completed session's output files into later sessions of the same execution run, including after a send-back; a new run starts without them.
- The approvals of every version handed to a session are checked from the fact log before each step is enqueued, when the merge step starts and before each merge; a missing, mismatched or stale approval cancels the run.
- From spec 043, the Orchestrator validates an artifact's fact history before using it, as [Communication](/architecture/communication#envelope) describes.
- The `merge` step observes the artifact's pull requests through the CodeHost port: it updates a branch only behind once per head, merges every pull request when all are ready, in the order of the services' dependencies and only at the head it observed, sends a conflict or a failing check back with the Runner asked to bring the base in, stops for a person after a partial merge, and reads a merge whose answer was lost before anything else. A repository with no checks configured is ready once mergeable; a check that has not reported, a draft or the repository's own rules hold the merge.
- The GitHub adapter reads App settings or an explicit fine-grained token from the workspace's `.env` and the API's address from `orchestrator.yaml`, and passes the CodeHost contract suite against a local GitHub stand-in. From spec 021 it reads the PR's aggregate merge state and commit statuses, not check runs. The App's token renewal and review read are tested with a local stand-in; the configured App's review behavior against a protected repository remains to be verified.
- Spec 045 adds the capability plugin foundation: startup checks declared packages and contracts, and the separate-process host validates calls. Spec 047 adds a deploy disk simulation and an offline service mock; neither reaches a real provider. The example exercises a locally installed package, not a real vendor.
- Spec 051 adds simulated experiment providers with deterministic subject assignment and operation observation. They do not contact a vendor; crash-safe recovery remains outside this delivery.
- Spec 050 adds simulated metrics providers and a common conformance suite. They use no real vendor.
- Spec 049 adds simulated flag providers in local storage and an offline service mock, alongside an in-memory fake. The examples exercise local providers, not a real vendor.
- The simulated flag providers treat a missing state file as an empty store. If that file is lost after use, an old operation identifier can be reused with different input; these providers are not production flag services.
- Spec 048 adds simulated alerts providers: a disk-backed simulator, a local service mock with its own event log, and an in-memory fake. They do not deliver real messages.
- Spec 052's local provider and replay tests remain in integration. An existing V0 database needs the ordered `003-launch-facts` migration, coordinated before preparation.
- The first slice of [spec 059](https://github.com/alanleite/quatilo/blob/main/specs/059-real-launch/spec.md) adds simulated provider evidence, not a launch controller: read-only flag and metric inventory checks, fixed two-group assignment and flag targeting, group or service-wide metric readings with sample and anomaly evidence, and an observable experiment end. The host validates identity, freshness and required evidence; unknown or unusable evidence holds, while a confirmed absent resource remains absent. The operations coexist with the earlier simulations and do not evaluate a flag in an application.
- [Spec 064](https://github.com/alanleite/quatilo/blob/main/specs/064-rollout-approval/spec.md) adds opt-in approval of the exact spec and rollout files, their current and historical Studio Web views, and a resource gate before each merge. Studio shows blocked checks and external merges without checked evidence as pending. A verified recovery clears a resource hold. A completed execution writes one durable admission intent. [Spec 096](https://github.com/alanleite/quatilo/blob/main/specs/096-rollout-resolution/spec.md) lets restart roles resolve both kinds of rollout hold and release the artifact without launching.
- [Spec 071](https://github.com/alanleite/quatilo/blob/main/specs/071-durable-launch/spec.md) connects that admission to the Orchestrator's running launch controller. It preserves area order and due checks through restart, uses group and service protection, and exposes the launch and its current request in Studio.
- `bun run launch:simulation` runs the managed path from a `rollout.json` approved through Studio by scripted product and engineering accounts. It prints persisted facts for a healthy comparison and promotion, a treatment protection breach that disables exposure and ends the experiment, and a hold on missing evidence. The command uses disposable PostgreSQL, a played Runner, a stand-in code host, simulated time and disk-backed provider fixtures.
- Spec 026 adds review-decision reads, a persisted pause of the merge timeout during required reviews or requested changes, and an artifact event for the wait. Studio projects the Runner's pull-request-ready fact and the web app shows the link.
- [Spec 098](https://github.com/alanleite/quatilo/blob/main/specs/098-github-merge-policy/spec.md) adds an optional merge method per service and checks it against GitHub repository settings and branch rules.
- On 2026-12-15 the collaborative launch demonstration ran the published `7faa5e0` binaries with the example `change` flow. By decision of the maintainer, it ran in a disposable environment with a simulated code host, a scripted model and disk-backed capability simulations. Separate product and engineering accounts approved the same Spec and `rollout.json`, then the Runner opened a local pull request and the Orchestrator merged after simulated review approval. Five protection checks used the system clock over ten minutes. Studio recorded the comparison and the engineering decision, and the disk plugins confirmed promotion.
- Core execution facts record run and step state changes, review waits, PR branch updates and merges.
- Running an execution again from scratch, from [spec 036](https://github.com/alanleite/quatilo/blob/main/specs/036-rerun-execution/spec.md): a person holding one of the roles the execution names under `restart` asks Studio to run a finished or cancelled run again, with a note, and Studio records `execution-run.restart-requested`. The Orchestrator checks it again and starts a new execution run with a new id, the same artifact, flow run and approved versions, and the execution as the workspace holds it now; its `execution-run.started` names the cause, its first session step prepares the branch from scratch, every session receives the notes of every request on the artifact, and the earlier run stays as it was. The web app's execution page shows "Run again" beside the latest run when it is not running, enabled only for those roles.
- After a reopening, from [spec 110](https://github.com/alanleite/quatilo/blob/main/specs/110-reopen-step/spec.md): the Orchestrator reacts to `step.reopened` by commenting on and closing the open pull request of the artifact's branch in each service, deleting the branch, and recording `pull-request.closed`; a code host failure is a line for the operator. A `version.approval-lost` cancels every earlier `step.finished` of the same flow and step in the approvals a session receives and in the rollout selection. The execution run a reopened run's end starts prepares its first session step from scratch. Every session step on the branch carries the pull request's title, with an execution's `pullRequest.titlePrefixes` chosen by the artifact's tags, the links to the artifact and its approved versions under `QUATILO_STUDIO_WEB_URL`, and the footer with the execution run and attempt; a squash merge takes the pull request's title. The example `implement` maps `feature` to `feat:` and `hotfix` to `fix:`.
- Pull requests merged or closed outside Quatilo, from [spec 112](https://github.com/alanleite/quatilo/blob/main/specs/112-merged-outside/spec.md): the Orchestrator follows every pull request the Runner reports with `run.pull-request-ready` for its work items, also when the execution has no merge step. While no run of the artifact is going or in its merge step, each pass of the merge watcher reads each followed pull request on the code host and records a merge as `pull-request.merged` with `outside` (who merged it and when) or a close as `pull-request.closed-outside` (who closed it and when, from GitHub's issue read). Any merge or close recorded after the pull request's last report ends the follow, and the follow reads the artifact's facts before recording, so a merge step's own merge is not recorded again. Studio's activity carries both facts, a merge freezes the artifact so Reopen is no longer offered, and a close leaves it. The web app shows the pull request as Open, Merged or Closed. An existing database needs the ordered `005-orchestrator-followed-pull-requests` migration, which creates the table of followed pull requests; the new fact reader `orchestrator-pull-requests` reads the log from its first fact, so pull requests reported before the upgrade are followed and the first pass afterwards records what GitHub shows. Tests cover the follow on the fakes, the store and the code host contract on PostgreSQL and the GitHub stand-in, the migration on an upgraded database, and Studio's and the Orchestrator's processes recording a merge and a close made on the stand-in.
- `examples/workspace` holds the listener that starts `implement` when `change` finishes, the execution `implement` (implement, validate with a skill, merge), two example services, `api` and `web` depending on it, and the two skills. Its [setup guide](https://github.com/alanleite/quatilo/blob/main/examples/workspace/README.md#try-the-workspace-with-simulated-plugins) prepares five disk plugins and sample flag and metric inventory for the resource check.
- An end-to-end test runs Studio's and the Orchestrator's processes, people approving `change` through the Studio API, with the test playing the Runner over two local bare repositories and GitHub played by the stand-in: `api` then `web` merge, and the failure paths: a validation going back, a limit exhausted, a session needing a decision, a conflict sent back, a lost merge answer and a stale approval. It makes no model request.

**Where it differs from the design**\
What the code on `main` does differently from the design pages:

- Listeners only react to `flow-run.finished` and only start an execution.
- Session steps resolve their model, thinking and fallback from the workspace's `models.yaml` at each dispatch, using the shared rule; invalid models or providers end the run as a setup failure without enqueueing.
- A person runs an execution again only from scratch; continuing from its branch is refused as not available yet, and no person cancels an execution run.
- A run stopped for a person cannot be run again until the Orchestrator acknowledges a person's resolution, as spec 061 in Studio's Built list describes.
- No execution scripts, real capability provider or `runner.lost`.
- Listeners, executions, `orchestrator.yaml`, the outcome file and the Orchestrator's facts use the Pilot's formats in [spec 016's contracts](https://github.com/alanleite/quatilo/blob/main/specs/016-orchestrator/contracts/workspace.md); [Workspace](/product/workspace) shows them as illustrations.

**Known gaps and risks**\
Risks and unproven points of the code on `main`:

- Plugin subprocess startup is tested from the repository; the compiled Orchestrator's plugin worker is tested directly.
- The current plugin host reads declared variables from the workspace's private `.env`; the vault design is not built.
- After a reopening, the Orchestrator calls the code host inside the fact's transaction. If that transaction rolls back after GitHub closed a pull request, the next read finds it closed and records no `pull-request.closed`; the follow then records that close as `pull-request.closed-outside`. GitHub also answers 404 to a branch delete when the credential cannot see the repository, which the Orchestrator reads as a branch already gone. Neither has been exercised against GitHub; the stand-in covers the calls.
- The GitHub review wait has not yet been exercised against a protected pull request using the configured identity. The GitHub Enterprise GraphQL endpoint mapping and its permissions remain unverified.
- A failed check run reported only through the PR's unstable aggregate waits or times out rather than triggering `onFail`; the aggregate does not name that failure. The mapping is tested on a stand-in, not against GitHub.
- A check a repository does not require, which GitHub has not yet created when the Orchestrator looks, cannot be told from no check; a repository makes the merge wait for a check by requiring it.
- The follow of pull requests makes one GitHub read per followed pull request at every pass of the merge watcher, 30 seconds by default, with no conditional requests, so many pull requests left open for long spend the GitHub App's rate limit at that pace. It has run only against the GitHub stand-in, not GitHub. On its first run after the upgrade, the reader `orchestrator-pull-requests` reads the whole log once, one transaction per fact.
- A form step has no files, so what people wrote in it reaches a session only through the steps after it.
- An execution run stopped for a person holds its artifact until the Orchestrator acknowledges a person's resolution; Quatilo does not check the code host's state or retry the merge when it releases the artifact.
- Execution output files have no count or size limit; accumulating them increases storage, transfer and session preparation costs.
- The end-to-end test plays the Runner and GitHub and makes no model call.
- Follow-ups that still need a decision are listed in the tasks of [spec 016](https://github.com/alanleite/quatilo/blob/main/specs/016-orchestrator/tasks.md).

The durable launch controller uses simulated providers. In addition to day-long windows with hourly checks, a rollout can use a window and checks specified in whole minutes. Studio shows the product-metric comparison for a completed fixed-split window and accepts a current authorized promotion or disable while the Orchestrator reconciles effects and keeps protection active.

**Next**\
A pilot company plans to connect its flag, experiment and protection-metric providers. Provider access, query freshness, experiment results and end-to-end behavior remain to be verified. The first version has no ramp, holdout, exclusive layers or automatic statistical decision; holdout, layers and ramp come later. Running an execution again by continuing from its branch, and cancelling one, also remain to be built.

**Order of delivery**\
The maintainer decided this order:

1. Up to the merge, with no deploy.
2. Deploy to staging by a company script, with a gate on the service's fixed metrics.
3. Production behind feature flags with protection metrics, then the spec's product metric and A/B experiment: two pull requests in that order, in the same release stage, with no flag-only release milestone.

**By release**\
What each release brings, as [Releases](/status/releases) lists for a company:

- Pilot: the first step of the order of delivery. A minimal listener that only starts the pilot execution when the plan's flow finishes; session and validation steps on the artifact's branch in every declared repository, with a failing validation going back up to its limit; pull requests the Runner opens and a `merge` step merges through GitHub in the order of the services' dependencies; running an execution again from the Studio web app, with a note. The Pilot runs one Runner and is exercised on sandbox repositories; Quatilo building itself as a matter of course is a later milestone, as described in [Closing the Pilot](/status/updates/2026-12-pilot#how-it-was-built).
- Foundation: listeners that chain flows and run scripts; steps in parallel, if the design keeps them; vault variables; script effects checked before trying again; deterministic verification; work spread across Runners, with `runner.lost` and the recovery of a lost Runner's work.
- First release: the second and third steps of the order of delivery: the rules of the change as data, metrics and environments in services, deploy to staging with a gate on the service's metrics, and launch behind feature flags with protection metrics and the spec's product metric and A/B experiment.

## The quatilo CLI

The design is in [Decisions](/architecture/decisions), under Packaging.

**Built**\
`apps/cli`, from [spec 007](https://github.com/alanleite/quatilo/blob/main/specs/007-studio/spec.md), run from the repository with `bun run quatilo`. `quatilo up` starts PostgreSQL in a Docker container, prepares the schema without discarding installation data, and starts Studio, one Runner and the Orchestrator, Studio with its own database user and the others with the components', and the Studio web app, on `127.0.0.1:4320` unless `--web-host` and `--web-port` say otherwise, or not at all with `--no-studio-web`; Ctrl-C stops them and the container and keeps the data in a Docker volume. It configures the Runner for code sessions from the workspace's App settings or explicit fine-grained token; restart `quatilo up` after changing them. `quatilo user add` creates a local account for a username in `teams/`, and `quatilo user password` replaces an account's password and ends its tokens ([spec 010](https://github.com/alanleite/quatilo/blob/main/specs/010-user-password/spec.md)). When Studio has no account, `quatilo up` creates the first one and shows its password once ([spec 094](https://github.com/alanleite/quatilo/blob/main/specs/094-cli-init/spec.md)); `quatilo init` writes a starting workspace and credentials folder, in which `up` needs no `--workspace` or `--credentials`. Its data folder, `~/.quatilo` by default, keeps the generated database passwords.

The [Distribution](#distribution) section covers the installed binary CLI.

Vault administration and authenticated value retrieval through the CLI are not built.

**By release**\
What each release brings, as [Releases](/status/releases) lists for a company:

- Pilot: people comment, approve and request revisions through the Studio web app, not the CLI.
- First public release: versioned bundles published as [Distribution and upgrade](/architecture/distribution) describes, and a copy of the Studio web app as a starting point beside the workspace `quatilo init` writes.

## Contracts, the fact log and the work queue

The design is in [Communication](/architecture/communication) and [Decisions](/architecture/decisions).

**Built**\
`packages/contracts`, from [spec 001](https://github.com/alanleite/quatilo/blob/main/specs/001-event-contracts/spec.md): the envelope; `session.run`, version 1; the conversion of older versions and the refusal of unknown types and versions; and the export of one JSON Schema per type and version, with the drift check. [Spec 004](https://github.com/alanleite/quatilo/blob/main/specs/004-runner/spec.md) added the schemas of the Runner's step request and result. [Spec 005](https://github.com/alanleite/quatilo/blob/main/specs/005-runner-postgres/spec.md) gave each type a list of owners, made `session.run` Studio's and the Orchestrator's with the step request as its payload, removed the fields from the request and the result, added `request-invalid`, and added the Runner's fifteen fact types. [Spec 007](https://github.com/alanleite/quatilo/blob/main/specs/007-studio/spec.md) added Studio's seven fact types, `version.approved` for every step among them, and named the step request's input versions `versions`. [Spec 016](https://github.com/alanleite/quatilo/blob/main/specs/016-orchestrator/spec.md) added the Orchestrator's nine fact types, the optional `code` part of `session.run` and the files of `step.finished`. [Spec 018](https://github.com/alanleite/quatilo/blob/main/specs/018-workspace-models/spec.md) added the request's thinking and fallback, the result's `ran`, the diagnostic `provider-failed`, the fact `run.model-fallback`, and the models file's schema and resolution rule. `packages/fact-log`, from [spec 002](https://github.com/alanleite/quatilo/blob/main/specs/002-fact-log/spec.md): facts with the envelope in fixed columns, written in order under one advisory lock, never changed, read from each reader's stored position, with notify to wake and poll to be sure; a check that refuses a `version.approved` fact whose actor is not a person, and row-level security that lets only Studio's database user insert one; and schema preparation creates the database users: the schema's owner `quatilo_owner`, `quatilo_studio`, `quatilo_components` and, from spec 944, the read-only `quatilo_dashboard`. `packages/work-queue`, from spec 005: work items enqueued inside the requester's transaction, claimed with `for update skip locked` and a lease measured by the database's clock, renewed and finished only by the current attempt, retried up to a limit and given up after it, or at once when the taker finishes an attempt with a failure it does not retry; a requester may give an item a lower attempt limit. `packages/content-store`, from spec 007: content kept once by hash in `quatilo.contents`, which the Runner writes and Studio and the Orchestrator read. Concurrent claims, a late result racing a new claim, and 400 items over four claimers are proven against PostgreSQL.

**Where it differs from the design**\
What the code on `main` does differently from the design pages:

- The Runner's tests and the development tools connect as the superuser, which bypasses row-level security and the triggers that keep facts from changing (follow-up T047 of spec 002); Studio and the Runner that `quatilo up` starts connect as their own users.

**By release**\
What each release brings, as [Releases](/status/releases) lists for a company:

- First release: contracts frozen for every published version.
