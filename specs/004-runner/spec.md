# Feature Specification: The First Runner

**Feature Directory**: `specs/004-runner`

**Created**: 2026-12-04

**Status**: Implemented

**Input**: User description (translated from Portuguese): "The spec for the first Runner, exactly as the approved page docs/architecture/runner.md describes it (merged in main 66d8398): artifact sessions only, standalone, reading a step request from a local file (run-step) and writing a result file, with the ports, folder layout, outcomes and diagnostics, limits, several runs with a configured limit, Ctrl-C, evidence, --keep, and subagents (the run ends only when no session is running). The page is the source of truth: the spec must not contradict it; if writing the spec shows the page is wrong or incomplete, list it as a question instead of changing the page silently. The first task of the plan is the proof of concept of the official OpenCode image (lifecycle, effective access, provider credentials from a read-only file, a skill running two subagents in parallel on two models, the Runner seeing both child sessions); the spec makes its acceptance criteria explicit, since later tasks depend on it."

## Clarifications

### Session 2026-12-04

Answered by the lead of this work. Where an answer filled a gap or fixed a contradiction on docs/architecture/runner.md, the page was changed in this branch, and the spec cites it instead of repeating it.

- Q: The page says that on a timeout or a cancel the Runner stops every session and the container, yet its timed-out result carries evidence, and OpenCode's data disappears with the container. In which order does the Runner stop the sessions, read the evidence and remove the container? → A: It stops the sessions over HTTP, reads the evidence within the stop grace, then removes the container; when the sessions cannot be stopped or the grace passes, it removes the container at once and what it could not read stays unknown. Page: "Collect the evidence" and "Remove the container".
- Q: Does the Runner hash and store the output files only after the container is proven gone? → A: Yes; messages are read before the container is removed, files after. Page: "Collect the output".
- Q: How is the configuration file named? → A: By an added `--config <file>` argument. Page: "The command".
- Q: Which format does the configuration use? → A: One JSON file validated strictly, unknown keys refused. Page: "The configuration".
- Q: How does the limit on runs at the same time hold across several commands on one machine? → A: Commands that use the same runs folder share its places; a command beyond the limit waits, a cancel ends the wait with `interrupted`, the wait does not count toward the timeout, and a place held by a command that died is freed without anyone's action. Page: "Several runs at once".
- Q: What does the Runner do when a session asks for a permission or asks the person a question, with nobody there? → A: It refuses the request without granting anything and records the refusal in the run events.
- Q: When several diagnostics apply to one run, which one wins? → A: `container-not-removed`, then `cancelled`, then the first failure the run met.
- Q: What is the result when the Runner's own infrastructure fails? → A: Docker not running gives `container-failed`; a run folder or content store that cannot be written gives the new diagnostic `runner-failed`, outcome `failed`; a result that cannot be written at the end gives exit code 3 with the reason on standard error. Page: "Outcomes" and "The command".
- Q: Does a run that did not succeed report its usage, and is the evidence partial when only some sessions could be read? → A: Usage is reported whatever the outcome when every session reported it; the evidence holds every session that could be read and lists the others as unreadable, and is `null` only when none could be read. Page: "The result".
- Q: Does the Runner check that the request's skill exists in the workspace before starting anything? → A: Yes, with exit code 2 when it does not.
- Q: Does the session run as a user other than root inside the container? → A: The proof records the user; running as another user is required only if the official image supports it without a derived image.
- Q: May the configuration hold fields the page did not list? → A: Yes: the process limit, the stop grace and the unreachable grace, with defaults. Page: "The configuration".
- Q: What happens when the run folder, the container name or the `--out` file already exist? → A: The command starts nothing and exits with code 2.
- Q: Who removes the container and folder left by a command killed without cleaning up? → A: Nobody in this feature; they carry the run's name and the Runner's label, and removing them is a recorded follow-up (Out of Scope).
- Q: From when do the timeout and `durationMs` count? → A: Both start when the run has its place under the limit and starts preparing. Page: "Take a place" and "The result".

### Session 2026-12-05

Answered by Alan, with the lead's details inside his choices.

- Q: How do the proof and the integration tests drive models? → A: Paid providers in every test, with no scripted provider for model calls: the cheapest capable model of each of two providers, such as a small Anthropic model and a small OpenAI-compatible one. The credentials come from a local file outside the repository whose path is set like `DATABASE_URL` and documented in `.env.example`, never committed; a missing credential makes the check fail, never skip. Assertions are on structure (outcomes, both child sessions seen, usage present or `null`, files and fields collected), never on model text; prompts that must produce a known file use instructions simple enough to be reliable; the plan states the expected number of paid calls per full check and keeps it small. Fakes of the ports stay in the fast tests.
- Q: Does the maintainer approve the proof of concept's report before any later task starts? → A: Yes; the work stops after the report for Alan's approval.
- Q: Does the full check run the integration tests that need Docker and the official image? → A: Yes; the full check needs Docker, the pinned image and the provider credentials, and fails when any is missing; a repository command pulls the pinned image explicitly.
- Q: Does the Runner remove credential values from the evidence before storing it? → A: No, accepted for now; a follow-up is recorded (Out of Scope).
- Q: Which providers and image do the tests use, after the proof of concept? → A: OpenRouter, and Claude Code with OpenCode's `claude-agent` provider and a token supplied by the maintainer, on a session image built from the official OpenCode V2 image (2.4.5, by digest) plus Claude Code (Alan, 2026-12-05). Alan approved the proof's report on the condition that PoC-07 passed 20 of 20 on the final image, which it did.
- Q: Where do the step request and result schemas live, and how does the content store lay out its files, since Studio reads the same files? → A: The schemas are strict Zod schemas in `packages/contracts`, imported by the Runner and Studio; the store keeps each content at `<store>/sha256/<hex>` (decided by the lead on 2026-12-05; page: "Input and output" and "Ports").
- Q: What does the Runner do with a workspace whose `.opencode/` has no `.gitignore`, which OpenCode then tries to write and fails on the read-only mount (poc-report.md, finding 2)? → A: It refuses the workspace before starting anything, with exit code 2, like a missing skill (decided by the lead on 2026-12-05; the page changes with the other proof findings after Alan approves the report).

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The people in these stories are **engineers** (docs/product/people.md) building Quatilo. Every behavior in this spec belongs to the **Runner** (docs/product/components.md); no other component takes part. In this first Runner the requester is a person, or a test, who writes a step request to a file and runs one command; Studio and the Orchestrator ask for runs only later, through the work queue, behind the same WorkSource port. The design every requirement implements is docs/architecture/runner.md, called "the page" below; where the page and this spec seem to differ, the page wins until a question in Assumptions is answered.

### User Story 1 - Prove the official OpenCode image before building on it (Priority: P1)

Before any other part of the Runner is built, an engineer proves that the official OpenCode image can do what the page relies on: a session lifecycle over HTTP with a reliable end signal and a stop, the effective access inside the hardened container, AI provider credentials read from a read-only mount, the workspace's skills and agents loaded from a read-only folder, and a skill that starts two subagents at once on two different models, whose two child sessions the Runner sees, waits for and reads. The proof answers the page's open items for the image, the credentials of several providers, the end signal with subagents and missing token counts, and ends with a report the rest of the work builds on.

**Why this priority**: docs/architecture/decisions.md makes the agent execution decision final only after this proof, and every later task depends on what it shows: the end signal decides when a run is finished, the access decides the container's options, and the credentials format decides the configuration. Building the use case first would risk rebuilding it.

**Independent Test**: The automated part runs from one repository command against the official image, a test workspace with a skill and two agents, and the two paid test models (FR-047), and passes twice in a row; the report records, for each criterion below, what ran, what was observed and what remains unverified, labeled automated or manual.

**Acceptance Scenarios** (each is a proof of concept criterion, PoC-01 to PoC-12, referenced by FR-039):

1. **PoC-01 Lifecycle. Given** the official image already on the machine, **When** the proof starts a container from it with pulling turned off and the hardening of FR-014, **Then** OpenCode's server answers over HTTP on a port published only on `127.0.0.1`, a main session is created with a given model and context limit, the instructions are sent once with a given skill, the session's end is observed, a running session is stopped on request, the messages and token usage of the session are read, and after the container is removed a listing by its name is empty.
2. **PoC-02 Arrival of the instructions. Given** instructions just sent, **When** the proof reads the session's messages, **Then** it can tell whether the user message arrived, so the rule "sent once, never resent without proof that they did not arrive" (FR-018) can be implemented.
3. **PoC-03 Workspace read-only. Given** a test workspace with a skill and agents in its OpenCode configuration, mounted read-only at `/run/workspace`, **When** a session runs, **Then** OpenCode loads that skill and those agents from it, and nothing in the workspace folder changed afterwards.
4. **PoC-04 Effective access. Given** a running session, **When** the session itself probes its environment through its own tools, **Then** the observations show: writing fails under `/run/artifacts`, `/run/workspace`, `/run/input`, `/run/secrets` and the rest of the root filesystem; writing succeeds under `/run/output`; `/tmp` and OpenCode's data are in memory; the process has no Linux capabilities and cannot gain privileges; the memory, CPU and process limits of the configuration apply; the user the session runs as is recorded, and it is not root whenever the official image allows that without a derived image; and OpenCode's port is not reachable on any host address other than `127.0.0.1`. The report also records, as known gaps and not as passes, that the session can read the credentials and reach the internet (the page's "No network isolation yet").
5. **PoC-05 Credentials of several providers. Given** credentials for two different providers mounted read-only at the fixed path, **When** two sessions or subagents use one model of each provider, **Then** each session's answers come from the model and provider its agent names, using that provider's credential, the proof decides whether the credentials are one file or one file per provider in a read-only folder (the page's "Reading credentials for several providers"), and no credential appears in the request, the workspace, the result or the run events.
6. **PoC-06 Two subagents in parallel on two models. Given** a test skill that tells the main session to start two subagents at once, whose agents in the workspace name models of two different providers, **When** the session runs, **Then** both child sessions exist with the main session as their parent, both are running at the same moment (each child runs a workspace script that waits until the other child's script has started, so the overlap is proven by the scripts' output and not by timing), each child's messages record the model its agent names, the main session continues only after both reports arrive, and the messages and token usage of all three sessions are read.
7. **PoC-07 End signal with subagents. Given** a run where the main session goes idle while a child session still works, **When** the proof watches the run using what OpenCode's server reports about running sessions and items not yet delivered to a session, **Then** the run is never reported finished before the last child's report reached the main session and the main session went idle again, across at least 20 repetitions in one of the two runs of PoC-12, while the full check runs the scenario once; if a gap remains that this information cannot close, the proof says so and the work stops at FR-040.
8. **PoC-08 Missing token counts. Given** the answers of both test models, **When** the proof reads every session's usage, **Then** the report shows where OpenCode puts token counts, which of them are optional and that an optional one is absent rather than zero when not reported, so FR-026 can return `null` for it; a provider that never omits counts cannot show the absent case, and the report says so.
9. **PoC-09 Stopping with children. Given** a main session with two running child sessions, **When** the proof stops the run's sessions, **Then** every session stops, and the messages of all three sessions can still be read before the container is removed (FR-024).
10. **PoC-10 Permission requests. Given** a workspace configuration under which a tool asks for permission, or a session that asks the person a question, **When** the session runs with no person present, **Then** the report shows how OpenCode's server exposes the pending request and that the Runner can refuse it without granting anything (FR-023).
11. **PoC-11 The report. Given** the criteria above, **When** the proof ends, **Then** a written report in the feature folder gives, for each criterion, what ran, what was observed, whether it is automated or manual, and what remains unverified; it names the image and OpenCode version and the image's digest; and it answers the page's open items for the image, the credentials, the end signal and missing token counts.
12. **PoC-12 Reproducible. Given** the repository, the image on the machine and Docker running, **When** an engineer runs the proof's repository command twice, once with PoC-07's 20 repetitions, **Then** every automated criterion passes both times, using the two paid test models, and the command fails when the test credentials are missing.

---

### User Story 2 - Run one artifact step from a file to a result (Priority: P1)

An engineer writes a step request to a file and runs `runner run-step` with the workspace, the content store and the result path. The Runner validates the request, writes the input artifacts' exact files and the person's input into a new run folder, starts one hardened container from the configured image, sends the instructions once, waits until the run is finished, stores the new files and the evidence in the content store by hash, removes the container and proves it is gone, writes the result and deletes the run folder.

**Why this priority**: This is the Runner's purpose: one step request in, one result out, with the files and evidence stored by hash. Every later requester, Studio first, depends on this contract.

**Independent Test**: Fast tests run the use case with the in-memory fakes of every port and compare the result and what each fake holds; an end-to-end test runs the command against Docker, the official image, a test workspace and the paid test models, and checks the result file, the store and that no container or folder remains.

**Acceptance Scenarios**:

1. **Given** a valid step request whose input files are in the content store, **When** the command runs and the main session finishes without error, **Then** the result has outcome `succeeded`, diagnostic `null`, every file under `output/files/` with its path, hash and size, the content of each file in the store under its hash, the evidence hash of one document in the store, the usage summed over every session, the duration, and the request's `runId` and `attempt` unchanged; the exit code is 0.
2. **Given** a request with two artifacts and a file in a subfolder, **When** the run is prepared, **Then** the session sees each file at `/run/artifacts/<name>/<path>` with the content of its hash, read-only, and the person's input at `/run/input/input.json`.
3. **Given** a request with `expectFields` true and a session that writes a JSON object to `output/fields.json`, **When** the run succeeds, **Then** `output.fields` holds that object; when the file is missing, is not valid JSON or is not an object, `output.fields` is `null` and the outcome is still `succeeded`.
4. **Given** a request with `expectFields` false, **When** the session writes `output/fields.json`, **Then** `output.fields` is `null`.
5. **Given** any run that ends, **When** the command returns, **Then** no container named after the run exists, the run folder is deleted, and the result file exists, except for an invalid request or invalid arguments (User Story 4).
6. **Given** a session that wrote a file whose content the store already holds, **When** the output is collected, **Then** the store keeps one copy and the result lists the file.
7. **Given** a session that wrote no file, **When** it finishes without error, **Then** the outcome is `succeeded` with an empty file list; judging that is the requester's job.

---

### User Story 3 - Let the session orchestrate subagents, and wait for every one (Priority: P2)

An engineer runs a step whose skill starts subagents, several at once and on other models named by the workspace's agents. The Runner does not start, choose or limit them; it watches every session of the run, treats the run as finished only when no session is running and no report is waiting for the main session, and returns evidence and usage that cover every session.

**Why this priority**: Without it, the Runner would report a run finished while a child still works, losing its report and returning partial work as `succeeded`. It builds on User Story 2.

**Independent Test**: Fast tests feed the pure decision that says whether a run is finished with sequences of observed session states, and run the use case with a fake AgentSession that scripts children; the end-to-end test uses the test skill of PoC-06.

**Acceptance Scenarios**:

1. **Given** a main session that went idle while a child session is running, **When** the Runner observes the run, **Then** it does not treat the run as finished.
2. **Given** a child session that went idle while its report has not yet reached the main session, **When** the Runner observes the run, **Then** it does not treat the run as finished.
3. **Given** a child session that started its own child, **When** the Runner looks for the run's sessions, **Then** it finds every descendant of the main session and waits for all of them.
4. **Given** a run where a child session ended with an error and the main session then finished without error, **When** the outcome is decided, **Then** it is `succeeded`, and the child's error is in the evidence.
5. **Given** a run with two child sessions, **When** it ends, **Then** the evidence holds the messages of the main session and of both children, each with its agent, model, tool calls and token counts, and the usage is the sum over the three sessions, or `null` when any one of them did not report its tokens.
6. **Given** any observation of the sessions that is missing or unknown, **When** the Runner decides whether the run is finished, **Then** it does not decide finished, and the run ends by the timeout or as lost, never as `succeeded` on that observation.

---

### User Story 4 - Refuse invalid requests and report every failure with one diagnostic (Priority: P2)

An engineer who sends a malformed request learns it before anything runs, with exit code 2 and no result. Every run that started ends with exactly one outcome and one diagnostic from the page's closed list, decided by one pure function from what the Runner observed, so the requester always knows whether to fix the request, retry with a new attempt or call a person.

**Why this priority**: A wrong or missing diagnostic either hides a failure as success or sends a requester to retry blindly; the constitution forbids both (Principle IV).

**Independent Test**: Fast tests give the validation invalid requests and the outcome decision every combination of observations, and run the use case with fakes that fail at each step; integration tests produce `image-missing`, `out-of-memory`, `container-failed` and `output-invalid` on real Docker.

**Acceptance Scenarios**:

1. **Given** a request with a missing or mistyped field, an unknown key, an unsafe or duplicate artifact name or file path, a malformed hash, a timeout of zero or above the configured ceiling, or a context limit that is not a positive integer, **When** the command runs, **Then** it starts nothing, writes no result, names the problem on standard error and exits with code 2.
2. **Given** missing or invalid arguments or configuration, **When** the command runs, **Then** it starts nothing, writes no result, names the problem and exits with code 2.
3. **Given** an input file whose content is not in the store, **When** the run is prepared, **Then** the result is `failed` with `content-missing`, no container was started, and the exit code is 1.
4. **Given** an input file whose stored content does not match its hash, **When** the run is prepared, **Then** the result is `failed` with `content-mismatch` and no container was started.
5. **Given** a configured image that is not on the machine, **When** the run starts, **Then** the result is `failed` with `image-missing` and no image was pulled.
6. **Given** a container that cannot start or exits before the session ends, **When** the Runner observes it, **Then** the result is `failed` with `container-failed`; when the container passed its memory limit and was killed, the result is `failed` with `out-of-memory`.
7. **Given** a main session that OpenCode reports ended with an error, **When** the outcome is decided, **Then** the result is `failed` with `session-error`.
8. **Given** an output that holds a symbolic link, a device, a pipe or any entry other than a plain file or folder, **When** the output is collected, **Then** the result is `failed` with `output-invalid`, nothing from the output is stored, and the link was never followed.
9. **Given** OpenCode stops answering and how the session ended is unknown, **When** the unreachable grace passes, **Then** the result is `lost` with `session-unreachable`.
10. **Given** sending the instructions fails and their arrival can be neither proven nor ruled out, **When** the Runner reads the session's messages, **Then** the instructions are not sent again and the result is `lost` with `prompt-unconfirmed`; when the messages prove they arrived, the run continues; when they prove they did not, they are sent once more.
11. **Given** a container that cannot be proven gone, because removing it failed, the listing by its name is not empty, or the listing failed, **When** the run ends, **Then** the result is `lost` with `container-not-removed`, whatever else happened.
12. **Given** any result, **When** it is written, **Then** it carries exactly one diagnostic from the closed list, `null` only with `succeeded`, and `output` only with `succeeded`.
13. **Given** a run folder or content store that cannot be written, such as on a full disk, **When** the Runner writes to it, **Then** the result is `failed` with `runner-failed`, and no container is left.
14. **Given** a run that ended but whose result cannot be written to `--out`, **When** the Runner tries, **Then** it names the reason on standard error and exits with code 3, still leaving no container or run folder behind.
15. **Given** a run folder or a container with the request's run id and attempt, or an existing `--out` file, **When** the command runs, **Then** it starts nothing, writes no result and exits with code 2.
16. **Given** a request whose skill does not exist in the workspace, or a workspace whose `.opencode/` has no `.gitignore`, **When** the command runs, **Then** it starts nothing, writes no result and exits with code 2.

---

### User Story 5 - Stop a run by timeout or by Ctrl-C (Priority: P3)

An engineer relies on the request's timeout to bound the whole run, subagents included, and can stop a run at any moment with Ctrl-C or a termination signal. Either way the Runner stops every session of the run, removes the container, discards what the session wrote and still writes a result.

**Why this priority**: A run that cannot be stopped keeps spending tokens with open network access and the provider credentials. It builds on User Stories 2 and 3.

**Independent Test**: Fast tests with a fake clock and a fake signal source drive the use case through timeouts and cancels at every phase; end-to-end tests stop a real run with two running children by timeout and by a signal.

**Acceptance Scenarios**:

1. **Given** a run whose sessions, children included, are still working when `timeoutSeconds` passes, **When** the timeout fires, **Then** the Runner stops every session, keeps the evidence and usage it reads within the stop grace, removes the container and returns `failed` with `timeout` and no output; the exit code is 1.
2. **Given** sessions that do not stop, or a stop grace that passes before the evidence is read, **When** the Runner stops a run, **Then** it removes the container at once, and the evidence lists the sessions it could not read, or is `null` when it read none.
3. **Given** a running run, **When** the engineer presses Ctrl-C or the process receives a termination signal, **Then** the Runner stops every session, removes the container, discards the output and returns `interrupted` with `cancelled` and no output; the exit code is 1.
4. **Given** a cancel during preparation, before any container starts, **When** it arrives, **Then** the result is `interrupted` with `cancelled`, no container is started and the run folder is deleted.
5. **Given** a cancel already being handled, **When** a second signal arrives, **Then** the Runner still removes the container, proves it is gone and writes the result.
6. **Given** a stopped or interrupted run, **When** the command returns, **Then** a listing by the run's container name is empty and the run folder is deleted, unless `--keep` was given.

---

### User Story 6 - Run several steps at once within a configured limit (Priority: P3)

An engineer starts several `run-step` commands on one machine at the same time, each with its own run id. The runs share nothing, and no more of them run at once than the configuration allows; the limit counts runs, never subagents.

**Why this priority**: The machine's CPU, memory and provider spending must stay bounded when several runs are requested together. It builds on User Story 2.

**Independent Test**: Fast tests run the use case against a fake of the slot mechanism; an integration test starts more commands than the limit on real Docker and observes that the number of the Runner's containers never exceeds the limit and that every run gets its own folder, container and sessions.

**Acceptance Scenarios**:

1. **Given** a limit of two and three commands started together, **When** they run, **Then** at no moment do more than two of their runs hold a run folder or a container, and all three eventually return results.
2. **Given** two runs at the same time, **When** each session writes its output, **Then** neither run sees the other's artifacts, input or output, and each result lists only its own files.
3. **Given** one run whose session starts three subagents and a limit of one, **When** it runs, **Then** its subagents run; they do not count toward the limit.
4. **Given** a command waiting for a free place, **When** it is cancelled, **Then** it writes an `interrupted` result with `cancelled` and starts nothing.
5. **Given** a command that died without cleaning up, **When** another command needs a place, **Then** the place the dead command held is free again without manual action.

---

### User Story 7 - Keep the run folder to debug a run (Priority: P4)

An engineer debugging a skill adds `--keep`; the run folder stays after the run with its artifacts, input and output, and its path is printed.

**Why this priority**: It helps the engineers who write skills, but no requester depends on it.

**Independent Test**: A fast test runs the use case with and without the flag and checks the fake run folders; the end-to-end test checks the folder on disk and the printed path.

**Acceptance Scenarios**:

1. **Given** `--keep`, **When** a run ends with any outcome, **Then** its run folder stays, its path is printed, the container is still removed and proven gone, and the result is the same as without the flag.
2. **Given** no `--keep`, **When** a run ends with any outcome, **Then** the run folder no longer exists.

---

### Edge Cases

- A request whose file paths differ only by letter case within one artifact is refused, because some disks treat them as the same file.
- A path that is absolute, contains `..`, an empty segment, a backslash or a control character is refused, as is an artifact name or run id that is not a safe name.
- A run folder or a container with the same run id and attempt already exists, for example after a `--keep` run: the command starts nothing and exits with code 2.
- The `--out` file already exists: the command starts nothing and exits with code 2, so an old result is never read as the new one.
- The session wrote files outside `output/files/` and `output/fields.json`, such as `output/notes.txt`: they are ignored.
- An empty folder under `output/files/` produces no entry in the result.
- The session left a process running in the background after the main session went idle: it is not a session, does not delay the end, and stops when the container is removed.
- A background process tries to swap an output file for a link: it cannot, because the Runner reads the output only after the container is proven gone.
- The container is killed for memory while a child session works: the outcome is `out-of-memory`; OpenCode's data was in memory, so the evidence and usage are `null`.
- The request's model or a subagent's model has no credential in the credentials folder: OpenCode reports the error; on the main session it is `session-error`, on a child it is the main session's skill's concern.
- Docker is not running: the run fails with `container-failed`, and nothing is left behind.
- The run folder or the content store cannot be written, such as on a full disk: the run fails with `runner-failed`.
- A command waiting for a place under the limit is cancelled: it writes `interrupted` with `cancelled`, and its timeout and duration never started.
- The machine is turned off or the command is killed without a chance to clean up: the container and folder may remain; they are named after the run and labeled as the Runner's, a new attempt never meets them, and removing them is a follow-up (Out of Scope).
- A session reads a credentials file and prints it: the credential can end up in the evidence; the page accepts this exposure until isolation comes, and removing it is a follow-up (Out of Scope).
- The clock jumps during a run: the timeout and the duration come from the Clock port, so tests control them.

## Requirements *(mandatory)*

### Functional Requirements

#### Command, arguments and configuration

- **FR-001**: The Runner MUST provide the `run-step` command of the page's "The command", with its exit codes 0 to 3.
- **FR-002**: The Runner MUST read the configuration file of the page's "The configuration", apply its defaults, and refuse with exit code 2 a configuration that is invalid, whose credentials folder does not exist or whose runs folder does not exist.
- **FR-003**: Before anything starts, the command MUST check that the step file can be read, the workspace and store folders exist, the folder of `--out` exists and `--out` itself does not exist; any failure exits with code 2 and names the problem on standard error.

#### Validation

- **FR-004**: The Runner MUST validate the request against the shape on the page before touching anything: every field present and typed, no unknown key; `runId` and every artifact name a safe name of lowercase letters, digits and hyphens, at most 64 characters, starting with a letter or digit; `attempt` and `version` positive integers; every file path relative, made of non-empty segments separated by `/`, with no `.` or `..` segment, no backslash and no control character, unique within its artifact also when letter case is ignored; artifact names unique; every hash `sha256:` followed by 64 lowercase hexadecimal characters; `session.model` of the form `provider/model`; `session.skill` a safe name; `contextLimit` and `timeoutSeconds` positive integers, the timeout at or below the configured ceiling; `input` any JSON value or `null`; `expectFields` a boolean.
- **FR-005**: The Runner MUST check, before starting anything, that the request's skill exists in the workspace's OpenCode configuration and that the workspace's `.opencode/` holds a `.gitignore`, without which OpenCode fails on the read-only workspace.
- **FR-006**: An invalid request, including one whose skill does not exist, whose workspace lacks `.opencode/.gitignore`, or whose run folder or container name is already taken, MUST start nothing, write no result and exit with code 2.

#### Take a place and prepare

- **FR-007**: Before preparing, the command MUST take a place under the limit, as the page's "Several runs at once" describes; the run's timeout and duration start when it has one.
- **FR-008**: The Runner MUST create the run folder `<runId>-<attempt>` under the configured runs folder, with `artifacts/`, `input/` and `output/files/`.
- **FR-009**: For every input file, the Runner MUST read the content from the store by hash, check that it matches the hash, and write it at `artifacts/<name>/<path>`, recreating subfolders. Content missing from the store fails the run with `content-missing`; content that does not match fails it with `content-mismatch`; either happens before any container starts.
- **FR-010**: The Runner MUST write the request's `input` to `input/input.json`, as JSON, including `null`.
- **FR-011**: A run folder or content store that cannot be written MUST fail the run with `runner-failed`.

#### Start

- **FR-012**: The Runner MUST start exactly one container per run from the configured image, named after the run id and the attempt and labeled as a Runner container, shared by the main session and its subagents, with pulling turned off; an image missing from the machine fails the run with `image-missing`.
- **FR-013**: The container's mounts MUST be exactly the page's folder layout, with the workspace and the credentials mounted from where they are and never copied. The request cannot change any path inside the container.
- **FR-014**: The container MUST run with a read-only root filesystem, every Linux capability dropped, no new privileges, OpenCode's data and `/tmp` in memory, the CPU, memory and process limits of the configuration, and OpenCode's server port published only on `127.0.0.1`. The request cannot set or raise any limit.
- **FR-015**: A container that does not start, including when Docker is not running, or that exits before the session ends, fails the run with `container-failed`; a container killed for passing its memory limit fails it with `out-of-memory`.

#### Send

- **FR-016**: The Runner MUST create the main session over HTTP with the request's model and context limit, and send the instructions once with the request's skill.
- **FR-017**: When OpenCode never becomes ready within the unreachable grace, or the main session cannot be created, before any instructions were sent, nothing of the step can have run, and the run fails with `container-failed`.
- **FR-018**: The Runner MUST NOT resend the instructions without proof that they did not arrive, that is, the session's messages hold no user message. When sending fails and arrival can be neither proven nor ruled out, the run is `lost` with `prompt-unconfirmed`.

#### Wait

- **FR-019**: The Runner MUST treat the run as finished only when the main session is idle, no session descending from it is running, and no report is still waiting to reach the main session, using what OpenCode's server reports about running sessions and undelivered items, as PoC-07 proves. A missing or unknown observation is never finished.
- **FR-020**: The Runner MUST find the run's child sessions by their parent, at every depth, and MUST NOT start, choose, limit or answer for subagents.
- **FR-021**: When the request's `timeoutSeconds` passes, the run fails with `timeout`.
- **FR-022**: When OpenCode stops answering for longer than the unreachable grace while the container runs, the run is `lost` with `session-unreachable`.
- **FR-023**: When a session asks for a permission or asks the person a question, the Runner MUST refuse it without granting anything and record the refusal in the run events.

#### Stop

- **FR-024**: On a timeout or a cancel, the Runner MUST stop every session of the run and then collect the evidence and remove the container as the page's "Collect the evidence" and "Remove the container" describe.
- **FR-025**: An interrupt from the keyboard (Ctrl-C) and a termination signal MUST both cancel the run, whatever phase it is in, including while it waits for a place under the limit: the run's output is discarded and the result is `interrupted` with `cancelled`. A second signal MUST NOT skip removing the container, proving it gone or writing the result.

#### Collect

- **FR-026**: The Runner MUST read the messages and token usage of the main session and every child session and store one evidence document in the content store by hash, holding for each session its agent, model, messages, tool calls and token counts, and listing each session it could not read; `evidence` and `usage` follow the page's "The result", whatever the outcome, and a missing count is never replaced by zero.
- **FR-027**: Only when OpenCode reported the main session finished without error, the Runner MUST collect the output after the container is proven gone: walk `output/files/` without following any link, fail the run with `output-invalid` and store nothing from the output when any entry is not a plain file or folder, and otherwise hash every file, store each content the store does not hold, and list each file with its path relative to `output/files/` using `/`, its hash and its size in bytes.
- **FR-028**: When the request expects fields, the Runner MUST read `output/fields.json` and return the object it holds, or `null` when the file is missing, is not valid JSON or is not an object; when the request does not expect fields, `fields` is `null` and the file is ignored. Other entries of `output/` are ignored.

#### Clean up, outcome and result

- **FR-029**: The Runner MUST remove the container and list the machine's containers by the run's container name; only an empty listing proves it gone, and anything else, including a failed removal or listing, makes the run `lost` with `container-not-removed`.
- **FR-030**: The outcome and diagnostic MUST be decided by one pure function from what the Runner observed. Any missing or unknown observation leads to `failed` or `lost`, never `succeeded`. `succeeded` requires all of: OpenCode reported the main session finished without error, no session of the run was running, the container is proven gone, and the output was collected.
- **FR-031**: Every result MUST carry exactly one diagnostic from the page's closed list, `null` only with `succeeded`. When several apply, the decision follows one fixed precedence: `container-not-removed`, then `cancelled`, then the first failure in the order the run met it. A new diagnostic is a change to the result's contract and to the page.
- **FR-032**: The Runner MUST write the result to `--out` with the page's shape, `durationMs` measured with the Clock port. When the result cannot be written, it names the reason on standard error and exits with code 3, after removing the container and the run folder as for any other run.
- **FR-033**: The run folder MUST be deleted at the end, whatever the outcome, unless `--keep` is given; with `--keep` it stays and its path is printed on standard error and recorded in the run events.

#### Content store

- **FR-034**: The content store MUST be the `--store` folder with one file per hash. A file under a hash name MUST always hold content with that hash: a write never leaves partial content under the name, and writing content already present changes nothing. Reading MUST check the content against its hash.

#### Several runs

- **FR-035**: No more runs than the configured limit MUST hold a place, and so a run folder or a container, at the same time across every `run-step` command that uses the same runs folder, with the waiting, cancelling and freeing of places the page's "Several runs at once" describes. The limit counts runs, not subagents.
- **FR-036**: Runs MUST share nothing: each has its own folder, container and sessions, named after its run id and attempt.

#### Run events, ports and code

- **FR-037**: The Runner MUST record what happens during a run as JSON lines on standard output, one per phase it enters and one for the outcome, each with an event id from the Ids port, the time from the Clock port, the run id and the attempt; events never hold a credential. Human-readable messages go to standard error.
- **FR-038**: The Runner MUST reach the outside world only through the page's eight ports, each a record of functions with a real adapter and an in-memory fake that pass one contract suite (docs/architecture/code.md). The pure domain validates the configuration and the request, builds the folder layout and the container's mounts and options, decides whether the run is finished, decides the outcome and diagnostic, and builds the result.

#### Proof of concept

- **FR-039**: The plan's first task MUST be the proof of concept of User Story 1, and it is done only when PoC-01 to PoC-12 pass, on the paid test models of FR-047.
- **FR-040**: When the proof fails a criterion, or answers an open item in a way the page does not allow, such as needing an image built on top of the official one or a different end signal, no later task starts; the finding goes back to the maintainer, and the page and docs/architecture/decisions.md change only through the maintainer's approval. When the proof passes, the work also stops after its report until Alan approves it.
- **FR-041**: The proof's report MUST record the decisions it makes on the page's open items, and this feature MUST update the page's "Not decided yet" section, the configuration if the credentials become a folder, and the "Agent execution" item of docs/architecture/decisions.md to match.

#### Tests and checks

- **FR-042**: The fast tests MUST run without Docker or OpenCode and cover every validation rule, every diagnostic of the closed list, the finished decision, the precedence of diagnostics, timeouts, cancels at every phase and the limit, through the domain and the use case with the fakes.
- **FR-043**: Each port's contract suite MUST run on its real adapter in the integration tests: the content store, the run folders and the work source on the real disk, the containers on real Docker, and the agent session on the official image with the paid test models. The full check MUST run them and fail, never skip, when Docker, the image or the test credentials are missing; the fast check MUST NOT need them.
- **FR-044**: Every test that starts a container or creates a run folder MUST leave none behind, checked after the suite by listing the Runner's containers and the test runs folder.
- **FR-045**: A repository command MUST make the pinned official image available on the machine explicitly, since the Runner never pulls; the image and OpenCode version it uses are the ones the proof's report names.

- **FR-047**: The proof, the integration tests and the end-to-end tests MUST use paid models, the cheapest capable model of each of two different providers, with no scripted provider for model calls. The credentials MUST come from a local file outside the repository whose path an environment variable names, documented in `.env.example` and never committed; a missing variable or file MUST make the tests fail, never skip. Assertions MUST be on structure (outcomes, diagnostics, sessions seen, usage present or `null`, files and fields collected), never on model text, and instructions that must produce a known file MUST be simple, such as running a workspace script. The plan MUST state the expected number of paid model requests per full check and keep it small.

#### Documentation

- **FR-046**: This feature MUST update, in the same pull request: the page's Status and "Not decided yet" sections as the proof answers them; the "Agent execution" item of docs/architecture/decisions.md and the "final Runner image" item of docs/architecture/overview.md once the proof is approved; docs/contributing/how-we-work.md, `AGENTS.md` and `.env.example` for what the full check needs: Docker, the pinned image and the test credentials; and `apps/runner/AGENTS.md`. The page's command, configuration, steps, result, outcomes and limits already reflect the answers of 2026-12-04.

### Key Entities

- **Step request**: the JSON file the page defines: run id, attempt, session (instructions, skill, model, context limit, timeout), input artifacts with each file's path and hash, the person's input and whether the step expects fields.
- **Result**: the JSON file the page defines: run id, attempt, outcome, diagnostic, output (files by hash and size, fields), usage, evidence hash and duration.
- **Outcome and diagnostic**: one of `succeeded`, `failed`, `interrupted` or `lost`, with exactly one diagnostic from the page's closed list, `null` only on `succeeded`.
- **Run**: one attempt of one step request, identified by run id and attempt; it owns one run folder, one container and one main session with its child sessions.
- **Run folder**: `<runId>-<attempt>` under the configured runs folder, holding `artifacts/`, `input/` and `output/`; deleted at the end unless `--keep`.
- **Session container**: the one hardened container of a run, from the configured image, named after the run, removed and proven gone at the end.
- **Main session and child sessions**: the OpenCode session the Runner creates, and the sessions of the subagents it starts, found by their parent at every depth.
- **Observation**: what the Runner saw at each step, such as the main session's end, a running child, a container's exit or a listing's result; the input of the pure outcome decision.
- **Evidence document**: one document in the content store holding the messages of every session of the run, with agent, model, tool calls and token counts; never an artifact.
- **Content store**: the `--store` folder, one file per hash.
- **Runner configuration**: the JSON file named by `--config`, with the fields and defaults of the page's "The configuration".
- **Place under the limit**: what a command holds while its run runs, so that no more runs than the limit run at the same time on one machine (FR-035).
- **Run event**: one JSON line on standard output describing a phase or the outcome of a run.
- **Test models and test credentials**: the cheapest capable model of each of two providers, used by the proof and every test that runs a session, and the local file outside the repository that holds their credentials (FR-047).
- **Proof of concept report**: the written report of User Story 1 in the feature folder.

## Out of Scope *(mandatory)*

- Sessions that change code: Git, the Git credential, repositories, branches and commit hashes (docs/architecture/runs.md).
- The PostgreSQL work queue: claims, leases, keep-alive, the attempt check, retries and late results; the session work item and its owner.
- Content in PostgreSQL or S3-compatible storage; the content store is a local folder.
- Run events as facts in PostgreSQL, and any communication with Studio or the Orchestrator.
- Network isolation and declared access; the container has open internet access, as the page states.
- A vault for secrets, and rotating or validating provider credentials.
- Starting, choosing, limiting or nesting subagents from the Runner; the workspace decides.
- Resuming a lost run or reopening an OpenCode session; a new attempt starts from scratch.
- Judging the quality of the output or whether the fields came back; the requester judges.
- A limit on runs across several machines.
- Pulling images from the Runner, and building an image of our own.
- Removing containers and folders left by a command that was killed without cleaning up. Follow-up for the Runner that takes work from the queue: find the Runner's labeled containers and run folders that no live command holds a place for, and remove them.
- Removing credentials from the evidence. Follow-up: remove the exact credential values from the evidence before storing it, or rely on isolation once it comes.
- A cache of content or reuse of prepared run folders.
- Shipping the Runner inside the `quatilo` npm package or as a compiled binary; it runs from the repository.
- Size limits on artifacts, outputs or evidence.

## Deployment Context *(mandatory)*

- The first Runner runs standalone on an engineer's machine, macOS with a Docker virtual machine or Linux, started from the repository by a person or a test. It has no network entry point of its own and talks to nothing but the local disk, the local Docker and the OpenCode server inside its own containers.
- OpenCode's server port is published only on `127.0.0.1`, so only processes on the same machine can reach a session.
- Each session container has open internet access and can read the AI provider credentials folder, by the page's "No network isolation yet"; anyone who can write the workspace's skills or a request's instructions can make a session send those credentials out. The credentials folder holds the engineer's own development credentials, including, for the tests, a Claude Code token supplied by the engineer (poc-report.md).
- Docker access on the machine is equivalent to administrator access; the Runner runs as the engineer, with the engineer's Docker access.
- The runs folder, the workspace and the credentials folder must be on a disk the Docker virtual machine shares, on macOS usually under the home folder.
- The content store and the run folders hold development data, disposable before Quatilo's first release.
- Every full check and the proof call two paid models with the engineer's test credentials, so each run costs money; the plan states the expected number of requests.

## Critical Invariants *(mandatory)*

Each of these needs proof that its test fails without the behavior: break the behavior, run the test, see it fail, restore it.

- **CI-001**: Unknown is never succeeded: `succeeded` is returned only when the main session finished without error, no session of the run was running, the container is proven gone and the output was collected; any missing or unknown observation gives `failed` or `lost` (FR-019, FR-030, SC-003).
- **CI-002**: The run is never finished while a session descending from the main session is running or a report is still waiting to reach the main session (FR-019, FR-020, SC-004).
- **CI-003**: The instructions are never sent a second time without proof that they did not arrive (FR-018, SC-005).
- **CI-004**: A container is treated as gone only when a listing by its name is empty; a failed removal or listing makes the run `lost` with `container-not-removed` (FR-029, SC-006).
- **CI-005**: Collecting the output never follows a link and never reads anything outside `output/files/` and `output/fields.json`; an entry that is not a plain file or folder fails the run with `output-invalid` and stores nothing (FR-027, SC-007).
- **CI-006**: The session never gets write access to the workspace, the artifacts, the input, the credentials or the root filesystem, never gets a Linux capability, and the image is never pulled (FR-012 to FR-014, SC-008).
- **CI-007**: The session receives an input file only when its content matches its hash, and the store never holds, under a hash name, content with another hash (FR-009, FR-034, SC-009).

## Success Criteria *(mandatory)*

### Measurable Outcomes

Each acceptance criterion MUST be verifiable by a deterministic test or script. Quatilo's own development specs do not require production metrics, launch metrics or rollback metrics.

- **SC-001**: Every acceptance scenario of User Stories 2 to 7 is covered by a test that fails when the behavior it covers is removed: a fast test with the in-memory fakes for the logic, and an integration or end-to-end test for what depends on Docker, OpenCode or the disk.
- **SC-002**: The proof of concept's repository command passes PoC-01 to PoC-12 twice in a row on a machine with Docker, the pinned image and the test credentials, using the two paid test models, and its report states for each criterion what ran, what was observed, automated or manual, and what remains unverified.
- **SC-003**: For every diagnostic of the page's closed list, at least one fast test produces it and checks the outcome, the `null` output and the exit code; a fast test feeds the outcome decision every observation as unknown, one at a time, and never gets `succeeded`.
- **SC-004**: A fast test drives the finished decision through a main session that goes idle while a child is running, a child that goes idle with its report undelivered, and a grandchild, and the run is finished only after the last report reached the main session and it went idle; the end-to-end test with the test skill of PoC-06 returns `succeeded` with evidence of three sessions and usage equal to the sum of their tokens.
- **SC-005**: A fast test makes sending fail with arrival unknown, proven and ruled out, and the fake records one send, one send and two sends respectively, with `prompt-unconfirmed` only in the first case.
- **SC-006**: Fast tests make removal fail, the listing return the container and the listing fail, and each gives `lost` with `container-not-removed` even after a timeout or a cancel; after every integration and end-to-end suite, a listing of the Runner's containers is empty.
- **SC-007**: An end-to-end test whose session puts a link to a file outside the run folder in `output/files/` returns `output-invalid`, and the store holds no content from that file.
- **SC-008**: A fast test checks the container's mounts and options built by the domain against the page's folder layout and rules, and the proof's probe (PoC-04) observes them from inside a real session.
- **SC-009**: Fast and integration tests show that a missing input gives `content-missing`, a mismatching one gives `content-mismatch`, neither starts a container, and the store's contract suite proves that an interrupted write leaves no file under the hash name.
- **SC-010**: An end-to-end test stops a run with two running children by timeout and another by a termination signal; each writes its result within the stop grace plus 15 seconds, with `timeout` and `cancelled` respectively, no output, no container and no run folder left.
- **SC-011**: With a limit of two, an integration test starts three commands at once and observes, by listing the Runner's containers every half second, never more than two at a time, and all three results written.
- **SC-012**: Every invalid request of User Story 4, scenario 1, and every invalid argument or configuration gives exit code 2 with no result file and no folder or container created.
- **SC-013**: `bun run check` runs the integration and end-to-end tests and fails when Docker, the image or the test credentials are missing; `bun run check:fast` runs without them.
- **SC-015**: The number of paid model requests one full check makes stays within the count the plan states, as the end-to-end suite's summary of every run's assistant steps shows.
- **SC-014**: The page, docs/architecture/decisions.md, docs/architecture/overview.md, docs/contributing/how-we-work.md and `apps/runner/AGENTS.md` describe what this feature built, the documentation check passes, and screenshots of every changed page are reviewed before completion is reported.

## Assumptions

- The page docs/architecture/runner.md is the source of truth: as merged in `main` at 66d8398, with the changes of this branch that record the answers of 2026-12-04.
- The requester in this feature is a person or a test; Studio and the Orchestrator are not involved.
- The Runner runs from the repository through a package script of `apps/runner`, with Bun.
- Docker is the container runtime, as docs/architecture/decisions.md and the page record; the engineer's Docker is already running and reachable.
- The first run of the official image may fetch model metadata from the internet; the container's open network allows it, and the proof records it.
