# Feature Specification: The Runner works across repositories

**Feature Directory**: `specs/015-runner-repositories`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese, from the lead of this work): "Spec 015 of Quatilo: the Runner works across repositories, the Runner's half of the Orchestrator page (docs/architecture/orchestrator.md, approved by Alan on 2026-12-08), its sections on code across repositories, runs and the outcome. `services/` in the workspace declares each repository (define the minimal format this delivery needs: id, repository, base branch, dependencies; leave metrics and environments for later and say so); a code session's request names the artifact's branch (prefix + artifact id) and the attempt; before the session the Runner prepares EVERY declared repository in the run folder on that branch (from the remote branch where it exists, from the base branch where it does not; keep clones cached and updated so preparation is fast; when the request says so, update the branch with the base branch first and leave conflicts marked in the files); the container gets the working trees with NO Git metadata and no credential, and edits files only; after the session the Runner, outside the container, detects what changed per repository, commits (one commit per step per repository, with a message it composes from the request), pushes ONLY to the artifact's branch and only where something changed, refusing when the remote head is not the one it prepared for that attempt, opens the pull request where none exists (through a code-host port: GitHub adapter + fake; one fine-grained token read from a file named in the Runner's configuration, never mounted into the container), and reports per repository: branch, start and end commit, pull request. The session's outcome file (done / failed / needs, with the reason; missing or malformed = failed) is collected as an output file and passed on untouched; the Runner stays ignorant of its meaning. A request without repositories behaves exactly as today (Studio rounds must not change). 'From scratch' reruns: the request can ask to discard the branch's changes and restart from the base branch. Tests with local bare repositories for every path, including the stale-head refusal, conflicts marked, nothing changed, several repositories, and that no credential or .git reaches the container. Tests never touch GitHub or any network code host, nor the staging database; the paid-requests ceiling of the check is close to 60."

## Clarifications

### Session 2026-12-08

Delegated mode: no person answers this session. The lead's description already settles the questions the Orchestrator page leaves open for the Runner's half, so no question waits for Alan; the answers below are the description's, recorded as the decisions this spec implements and the pull request asks the maintainer to confirm.

- Q: Does the `session.run` work item list the repositories, or does the Runner read them from its workspace (orchestrator.md, "What the work item carries")? → A: The request names only the artifact's branch and how to prepare it; the Runner reads every repository from the `services/` of its own workspace.
- Q: Does the session see each repository's Git history (orchestrator.md, "Git history in the session")? → A: No: only the files, with no Git metadata.
- Q: Does the Runner merge the base branch into the artifact's branch before a session (orchestrator.md, "Conflicts")? → A: Only when the request asks for it; conflicts stay marked in the files for the session to resolve by editing, and the Runner commits the merge as it commits any step. When the Orchestrator asks for it is the Orchestrator's decision.
- Q: Which fields does a service file hold in this delivery? → A: `version`, `id`, `repository`, `branch` (the base branch) and `dependsOn`; metrics and environments come with the deploy, in a later delivery.
- Q: What does a rerun "from scratch" do on the Runner? → A: The request asks for it; the Runner prepares every repository from its base branch, ignoring what the artifact's branch holds, and replaces the branch's content with what the step produces.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are **engineers**, who write the workspace's services and executions and read what a step did, and **platform operators**, who configure Runners and give them the code host's token (docs/product/people.md). Every behavior in this spec belongs to the **Runner** (docs/product/components.md). The Orchestrator, which asks for code sessions, reads their outcome and merges, is not built here: it is the sibling delivery, and in this spec the requester of a code session is a test that plays it through the work queue or a step file. The design every requirement implements is docs/architecture/orchestrator.md ("Code across repositories", "How a step ends", "Merge" for the token), docs/architecture/runs.md and docs/architecture/runner.md, called "the pages" below.

Today, as read in the code on `main` (fcd9e18): the Runner runs artifact sessions only. Its step request has `session`, `versions` and `input`; its container mounts the versions, the workspace, the person's input, the output folder and the AI provider credentials; and it has no Git, repository, branch, commit, pull request or code host.

### User Story 1 - A code session changes one repository and the change reaches its branch (Priority: P1)

An engineer's execution asks for a code session on an artifact. The Runner prepares the service's repository on the artifact's branch, the session edits files, and after the session the Runner commits what changed, pushes it to the artifact's branch and opens the repository's pull request. The requester reads, in the result, the branch's commit before and after the step and the pull request.

**Why this priority**: It is the whole path the Orchestrator's first step needs: no implementation reaches a pull request without it.

**Independent Test**: With a local bare repository standing for the remote and a fake code host, a code request runs with a session double that edits a file; the remote's branch then holds exactly one new commit with the edit, the code host holds one pull request from the branch to the base branch, and the result names both commits and the pull request.

**Acceptance Scenarios**:

1. **Given** a workspace with one service whose repository has no artifact's branch yet, **When** a code session edits a file, **Then** the Runner creates the branch on the remote from the base branch's head plus one commit holding the edit, opens one pull request from the branch to the base branch, and the result reports the base's head as the start commit, the new commit as the end commit and the pull request.
2. **Given** the artifact's branch already exists on the remote with earlier commits, **When** a session edits a file, **Then** the working tree the session saw held the branch's files, and the new commit's parent is the branch's earlier head.
3. **Given** the branch already has an open pull request, **When** a session changes the repository again, **Then** the Runner opens no second pull request and reports the existing one.
4. **Given** a session that adds, changes and deletes files, **When** the Runner commits, **Then** the commit holds the three changes, and a file the repository's ignore rules exclude is not committed.
5. **Given** a session whose output folder holds an outcome file, **When** the run ends, **Then** the outcome file is among the output files with its exact bytes, as any other output file, and the Runner neither reads nor judges it.

---

### User Story 2 - Several repositories, and only what changed is pushed (Priority: P1)

A change touches some of the company's repositories and not others. The Runner prepares every repository the services declare, and after the session pushes only where something changed.

**Why this priority**: A change usually touches several repositories (orchestrator.md, "Code across repositories"); pushing an unchanged repository would open empty pull requests.

**Independent Test**: With three services and a session double that edits two of them, the two remotes get one commit each and a pull request each, the third remote gets no branch and no pull request, and the result reports all three, the third as not pushed.

**Acceptance Scenarios**:

1. **Given** three declared services, **When** a code session starts, **Then** the three working trees are in the container before the session starts, each on the artifact's branch where it exists and on its base branch where it does not.
2. **Given** a session that edits two of three repositories, **When** the Runner publishes, **Then** only those two are committed and pushed and get a pull request.
3. **Given** a session that changes nothing at all, **When** the run ends, **Then** nothing is committed or pushed, no pull request is opened, and the run succeeds with every repository reported as not pushed.

---

### User Story 3 - An attempt that is no longer current never pushes over a newer one (Priority: P1)

Between the moment the Runner prepared a repository and the moment it pushes, someone else moves the artifact's branch: a newer attempt, or a person. The Runner refuses to push over it, and the attempt fails.

**Why this priority**: It is the rule that keeps two attempts from overwriting each other's work (orchestrator.md, "A push only on the head it prepared"; communication.md, "Attempts do not collide").

**Independent Test**: With a local bare repository, a test moves the remote's branch while the session double runs; the Runner's push is refused, the remote branch keeps the other commit, and the attempt fails with its own diagnostic.

**Acceptance Scenarios**:

1. **Given** a branch whose remote head moved after preparation, **When** the Runner pushes, **Then** the push is refused by the remote's check, the remote keeps the newer head, and the attempt fails with the diagnostic for a moved branch, so the queue tries it again from the new head.
2. **Given** a branch that did not exist at preparation and that someone else created meanwhile, **When** the Runner pushes, **Then** the push is refused the same way.
3. **Given** two repositories where the first pushes and the second is refused, **When** the attempt fails, **Then** the first push stays on its remote and is recorded in the run's facts, and the second remote is unchanged.

---

### User Story 4 - The session holds no Git and no credential (Priority: P1)

A platform operator gives the Runner a fine-grained code host token. No session ever reads it, and no session can run Git on the repositories: it only edits files.

**Why this priority**: The token can push to every listed repository; an agent session that held it could push anywhere (constitution VI; orchestrator.md, "One token for the first delivery").

**Independent Test**: The end-to-end run's probe, inside a real container, lists the working trees and finds no Git metadata, cannot find the token's value anywhere it can read, and the container's mounts name neither the token file nor the clones the Runner keeps.

**Acceptance Scenarios**:

1. **Given** a code session in a real container, **When** the session lists every file it can read under its run folder, **Then** none is Git metadata, and the token's value appears in no file it can read and in no environment variable.
2. **Given** a Runner configuration whose token file lies inside the runs folder, the credentials folder or the workspace, **When** the Runner starts, **Then** it refuses the configuration with exit code 2.
3. **Given** a session that creates Git metadata inside a working tree, outside its ignored folders, or replaces a working tree's root with a link, **When** the session ends, **Then** the Runner commits and pushes nothing and the attempt fails with `output-invalid`.

---

### User Story 5 - Updating the branch with its base, and starting again from scratch (Priority: P2)

The Orchestrator asks the Runner to bring the base branch into the artifact's branch before a session, such as after a merge met a conflict, or to discard the branch's changes and start again from the base branch, as a rerun from scratch does.

**Why this priority**: Both are how an execution recovers (orchestrator.md, "Two ways to recover", "A conflict or a failing check"); the first run of an execution needs neither.

**Independent Test**: With local bare repositories, a request asking to update brings a newer base commit into the working tree, with a conflicting file left marked; a request asking to start from scratch sees the base's files with none of the branch's changes, and after the session the remote branch holds only the base plus the step's commit.

**Acceptance Scenarios**:

1. **Given** a request that asks to update and a base branch that moved with no conflict, **When** the session starts, **Then** the working tree holds the branch's changes and the base's new commits, and after the session the branch gets one merge commit whose parents are the branch's earlier head and the base's head.
2. **Given** a request that asks to update and a file changed on both branches, **When** the session starts, **Then** that file holds both sides with conflict markers, the session is told which files conflict, and the Runner commits whatever the session left in them, judging nothing.
3. **Given** a request that asks to start from scratch on a branch with earlier commits, **When** the session starts, **Then** the working tree holds the base branch's files only; after the session the remote branch is the base's head plus the step's commit, replacing what it held.
4. **Given** a request that asks to start from scratch, a branch with earlier commits and a session that changes nothing in that repository, **When** the Runner publishes, **Then** the branch is set to the base's head, so none of its earlier changes remain, and no pull request is opened for it, since it holds nothing its base does not.

---

### User Story 6 - Artifact sessions stay exactly as they are (Priority: P1)

Studio's rounds keep running with requests that name no branch. Nothing about them changes: no repository is prepared, no Git runs, and their results, events and container are as before.

**Why this priority**: Studio is built and used on staging; this delivery must not change it.

**Independent Test**: Every existing Runner and Studio test passes unchanged, and a fast test checks that a request without a branch prepares no repository, mounts nothing new and returns a result with no code report.

**Acceptance Scenarios**:

1. **Given** a request with no branch, **When** it runs, **Then** the Runner reads no service file, prepares no repository, starts the same container as before, and its result has no code report.
2. **Given** a workspace with no `services/` folder, **When** a request with no branch runs, **Then** it runs as before.

---

### Edge Cases

- A code request on a workspace with no service, or with an invalid service file: refused with `request-invalid`, nothing starts, the item is given up after that attempt.
- A code request whose branch is the base branch of any service, or not a valid branch name: refused with `request-invalid`; the Runner never pushes to a base branch.
- Two services naming the same repository: the workspace is refused for code requests, since one branch would be pushed twice.
- A code request on a Runner configured with no code host: refused with `request-invalid`.
- A repository that cannot be reached, or whose base branch does not exist: the attempt fails with `repository-failed` before any container starts, so no model is paid.
- A session that fails, times out, is cancelled or is lost: nothing is committed or pushed; the work it did in the working trees is discarded with the run folder.
- The output is invalid, such as a link under `output/files/`: nothing is pushed, as for any failed run.
- A cancel or a lost lease that arrives before publishing: nothing is pushed. One that arrives during publishing does not interrupt a push already started, but no further push starts; what was pushed is recorded in the facts.
- Opening the pull request fails after the push, or a later repository's push is refused: the attempt fails; the next attempt prepares from the pushed commit and, even if its session changes nothing, opens the pull request of every branch that holds commits its base does not, where none exists.
- A step that changes nothing in a repository whose branch exists: no commit, no push, and its pull request, if any, is untouched.
- Files the repository's ignore rules exclude, such as installed dependencies or build output: never committed, and lost with the run folder, as runs.md says.
- A symbolic link the session creates inside a working tree: committed as a link, never followed by the Runner.
- Several runs of one Runner preparing the same repository at once: each gets its own working tree and Git data; the cached clone is shared and stays usable.
- The token's value never appears in the run folder, a command line, an event, a fact, a result or the evidence.

## Requirements *(mandatory)*

### Functional Requirements

#### Services in the workspace

- **FR-001**: The workspace's `services/` folder MUST hold one YAML file per service, each with `version: 1`, an `id` (lowercase letters, digits and hyphens), a `repository` (where Git reaches it), a `branch` (its base branch, such as `main`) and an optional `dependsOn` (ids of other services). Every other key MUST be refused; metrics and environments are added with the deploy, in a later delivery.
- **FR-002**: The services MUST be refused as a whole when any file is invalid, two files share an `id` or a `repository`, a `dependsOn` names an id no service has, or the dependencies form a cycle. The Runner reads them when it validates each code request, as it reads a skill today.
- **FR-003**: The format and its validation MUST live where every component that reads services, the Runner and later the Orchestrator, uses the same one.

#### The code request

- **FR-004**: A step request MAY carry a code part naming the artifact's branch and how to prepare it: continue from the branch (the default), update the branch with its base branch first, or start from scratch on the base branch. A request without it MUST run exactly as today (User Story 6).
- **FR-005**: A code request MUST be refused with `request-invalid`, starting nothing, when the branch is not a valid branch name, equals the base branch of any service, the workspace declares no service or invalid services, or the Runner has no code host configured.
- **FR-006**: The `session.run` work item's payload MUST accept the same code part, so the Orchestrator can ask for code sessions through the queue.

#### Preparing the repositories

- **FR-007**: Before any container starts, the Runner MUST prepare every repository the services declare, each in the run folder, on the artifact's branch: from the branch's remote head where it exists, from the base branch's remote head where it does not. It MUST record, for each repository, the branch's remote head it saw, or that the branch did not exist: that is the head the attempt may push on (FR-014).
- **FR-008**: When the request asks to update, the Runner MUST merge the base branch's head into the branch without committing, leaving every conflicting file with its conflict marked, and tell the session which files conflict. When the branch already holds the base's head, nothing is merged.
- **FR-009**: When the request asks to start from scratch, the Runner MUST prepare every repository from its base branch's head, whatever the branch holds.
- **FR-010**: The Runner MUST keep one cached clone per repository, outside every run folder and named in its configuration, and update it from the remote before each preparation, so a preparation fetches only what is new. Runs that prepare the same repository at the same time MUST NOT break each other or the cache.
- **FR-011**: A repository that cannot be prepared, such as an unreachable remote, a base branch that does not exist, or a Git command that fails, MUST fail the attempt with the diagnostic `repository-failed` before any container starts.

#### The session

- **FR-012**: The container MUST receive each repository's working tree, writable, mounted on its own at a fixed path named after the service's id, so the session can change what is inside it but cannot replace it, and a read-only file describing the prepared repositories: the branch, the preparation mode and, for each repository, its service id, path, base branch, whether the branch existed and the files with conflicts. It MUST NOT receive any Git metadata, the cached clones, the token file or the token's value; a session only edits files.

#### After the session

- **FR-013**: Only when the run would otherwise succeed (the main session finished without error, the container is proven gone and the output was collected), and no cancel or lost lease came, which it checks again before each push, the Runner MUST, for each repository, find what the session changed, ignoring files the repository's ignore rules exclude, and make at most one commit per repository holding all of it, with an author naming the Runner and a message it composes from the request: the skill, the run id and the attempt. A merge prepared by FR-008 is concluded by that one commit.
- **FR-014**: The Runner MUST push only to the artifact's branch, and only where the branch's new head differs from its remote head; the push MUST be accepted only if the remote head is still the one recorded at preparation (FR-007), checked by the remote at the moment of the push. A refused push MUST fail the attempt with the diagnostic `branch-moved`; any other push failure with `repository-failed`.
- **FR-015**: After starting from scratch (FR-009), a repository the session did not change whose branch held other commits MUST have its branch set to the base's head, so the branch keeps none of its earlier changes.
- **FR-016**: For each repository whose branch, after the pushes, exists on the remote and holds commits its base branch does not, whether this attempt or an earlier one pushed them, the Runner MUST find the open pull request from the artifact's branch to the base branch through the code host, and open one when there is none. A failure to find or open it MUST fail the attempt with the diagnostic `code-host-failed`.
- **FR-017**: A succeeded code run's result MUST report, for every declared repository: its service id, the branch, the start commit (the branch's head at preparation, or the base's head where the branch did not exist, whatever the preparation mode), the end commit (the branch's head after the step), whether it pushed, and its pull request when FR-016 found or opened one. A failed code run's result carries no report; what it pushed before failing is in its facts.
- **FR-018**: The Runner MUST record, as run events and facts, how many repositories it prepared and how many conflicted, each push with its repository, branch and commit, each pull request it opened or found, and each repository that failed with the phase and the reason, with no credential in any of them.
- **FR-019**: A working tree whose root is no longer a real directory after the session, or that holds Git metadata outside the paths its ignore rules exclude, an entry named `.git` in any letter case anywhere inside it, found without following links, MUST fail the attempt with `output-invalid`, with nothing committed or pushed in any repository. Metadata inside ignored folders, such as dependencies a session installed, is never committed and does not fail the attempt.

#### The outcome file

- **FR-020**: The session's outcome file MUST be collected as one more output file, by the existing output rules, with its bytes unchanged; the Runner MUST NOT read, validate or interpret it, for code and artifact sessions alike.

#### The token

- **FR-021**: The Runner MUST read the code host token from one file its configuration names, only when it reaches a remote or calls the code host; the configuration MUST be refused, with exit code 2, when that file is not a readable file or lies, once links are resolved, inside the runs folder, the credentials folder or the workspace, or when the runs folder lies inside the credentials folder or the workspace, which a container mounts whole. The token MUST NOT appear in a request, a result, an event, a fact, the evidence, a run folder, a command line or any Git configuration written to disk.
- **FR-022**: The Runner's own Git commands MUST ignore the machine's user and system Git configuration, run no hook, never prompt and use only the local, HTTPS and SSH transports, so what they do depends only on the Runner and the repository. A Runner configured for code sessions MUST refuse to start, with exit code 2, when the machine's Git is older than the version these rules need.

#### Tests and docs

- **FR-023**: Tests MUST use local bare repositories as remotes and a fake behind the code host port for every Git and code host path of this spec, the stale head, conflicts, nothing changed and several repositories among them; the GitHub adapter MUST be tested against a local stand-in of the GitHub API. No test may reach GitHub, any network code host or the staging database.
- **FR-024**: This spec MUST add no paid model request to the full check: the code path's end-to-end proof in a real container MUST reuse a paid run the check already makes.
- **FR-025**: The pull request MUST update the docs it leaves outdated: runner.md (the code part of the request and result, the new diagnostics, the folder layout, the configuration and the ports), runs.md, orchestrator.md (the open questions this spec settles), Build status for the services format as built (workspace.md keeps its illustration, as it does for `teams/`), communication.md where it names what an attempt produces, docs/status/build.md, `apps/runner/AGENTS.md` and the contracts' exported JSON Schemas.

### Key Entities

- **Service**: a workspace file declaring one repository the company runs: id, repository, base branch and dependencies (FR-001).
- **Code request**: the part of a step request that names the artifact's branch and how to prepare it (FR-004).
- **Prepared repository**: one repository in the run folder, with its working tree, its Git data kept outside the container, the remote head recorded at preparation and its conflicted files (FR-007, FR-008).
- **Repository cache**: the Runner's cached clone of each repository, outside every run folder (FR-010).
- **Code report**: per repository, the branch, start and end commits, whether it pushed and its pull request (FR-017).
- **Code host**: where pull requests are found and opened, behind a port, GitHub first (FR-016).
- **Outcome file**: an output file the session writes; for the Runner, one more output file (FR-020).

## Out of Scope *(mandatory)*

- The Orchestrator: listeners, executions, enqueuing code sessions, reading the outcome file, going back to a step, cancelling, the merge step, updating a branch or merging through the code host. They are the sibling delivery.
- The outcome file's format: its name, fields and how a step names what it needs (orchestrator.md, open question); the Runner does not read it.
- The branch prefix and where it is set: the request carries the full branch name.
- Metrics and environments in services, and anything a service declares for deploys.
- Network isolation and the egress allowlist of the session container (Foundation); the container keeps the network access it has today.
- Keeping the workspace's `.env` out of sessions (orchestrator.md, open question).
- Separate code host identities per component, GitHub Apps, and code hosts other than GitHub.
- Git submodules, Git LFS, signed commits, and repositories reached by SSH keys the Runner manages: a repository URL is used as Git takes it, and the token is sent only to HTTPS remotes.
- Deleting or closing branches and pull requests, and the pull request's title and body beyond what the Runner composes.
- Reusing prepared working trees between runs: only the clones are cached.
- Two executions or two steps working on the same branch at the same time (orchestrator.md, open questions): the stale-head refusal keeps them from overwriting each other, nothing more.

## Deployment Context *(mandatory)*

- Runners run on engineers' machines and on Pilot or staging machines, macOS or Linux, with Docker and Git installed on the machine, next to the company's PostgreSQL; the Pilot runs one Runner on sandbox repositories (docs/status/build.md).
- The code host is GitHub, reached over HTTPS with one fine-grained token listing exactly the company's repositories; the token file is on the Runner's machine, readable by the engineer who runs it.
- The session container still has open network access until the Foundation (docs/status/build.md): it holds no Git credential, but it can reach the internet.
- Before the first release, data is disposable (`bun run db:recreate`).

## Critical Invariants *(mandatory)*

Each of these needs proof that its test fails without the behavior: break the behavior, run the test, see it fail, restore it.

- **CI-001**: The Runner pushes only to the artifact's branch, never to a base branch or any other ref (FR-005, FR-014).
- **CI-002**: A push is accepted only on the remote head recorded at preparation; otherwise the attempt fails with `branch-moved` and the remote keeps the newer head (FR-014).
- **CI-003**: No Git metadata and no token reach the session container (FR-012, FR-021).
- **CI-004**: A request without a branch runs exactly as before: no repository prepared, no new mount, no code report (FR-004).
- **CI-005**: Nothing is pushed unless the run would otherwise succeed (FR-013).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: A code run on one repository with no branch yet ends with the remote branch at the base's head plus exactly one commit holding the session's edits, one pull request from the branch to the base, and a result naming both commits and the pull request.
- **SC-002**: With three services and edits in two, exactly two remotes get the branch and a pull request; with no edit at all, no remote changes, no pull request is opened and the run succeeds.
- **SC-003**: A remote head moved after preparation makes the attempt fail with `branch-moved`, and the remote still holds the newer head.
- **SC-004**: An update with a conflicting file shows the conflict markers to the session and lists the file; after the session the branch holds one merge commit with two parents.
- **SC-005**: A start from scratch on a branch with earlier commits leaves the remote branch at the base's head plus the step's commit, or at the base's head when the step changed nothing.
- **SC-006**: Inside a real container, the session finds no Git metadata under its run folder and cannot find the token's value; the container's mounts name neither the token file nor the clones.
- **SC-007**: Every existing Runner and Studio test passes, the simple paid `run-step` run keeping every check it makes today while it becomes a code run, and a request without a branch produces the same container, events and result shape as before.
- **SC-008**: Refusals are tested: a branch equal to a base branch, an invalid branch name, missing or invalid services, a Runner with no code host, and a token file inside a mounted folder, each starting nothing.
- **SC-009**: The full check passes with no more paid requests than before this spec, the contracts' JSON Schemas match the exported files, and screenshots of every changed docs page are reviewed.

## Assumptions

- `main` at fcd9e18 holds Studio, the Runner of specs 005 and 006, and docs/architecture/orchestrator.md as approved by Alan on 2026-12-08; this spec implements its Runner's half and changes the page only where it settles an open question.
- The Orchestrator (sibling delivery) will produce code sessions with the request's code part as this spec defines it; until it exists, tests play the requester.
- Git 2.32 or later is installed on every Runner's machine that runs code sessions; the session image needs nothing new.
- The token is sent only to HTTPS remotes, as a header Git adds to its requests; local paths, as in the tests, need none. Pushing to and opening pull requests on real GitHub is not exercised by any test, since tests never reach GitHub: it is unverified until the Pilot's sandbox repositories.
- A push is not atomic across repositories: when one repository is refused after another pushed, the earlier push stays, and the next attempt prepares from it.
- The pull request's title names the branch and its body names the run; the Orchestrator does not read them.
- The full check's paid requests stay at today's count because the existing paid `run-step` run becomes a code run with the same single tool call.
