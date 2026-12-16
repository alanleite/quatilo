---
pageClass: entries-page
---

# Decisions

The Architecture section describes how Quatilo's code works inside. This page records cross-cutting implementation choices: every plan builds on it, and a plan that needs a new cross-cutting technology adds it here first. Product guarantees and release scope are defined in [Guarantees](/product/guarantees) and [Releases](/status/releases), and what is built and when the rest comes in [Build status](/status/build).

## Decided

**Language: TypeScript**\
One language for Studio, Orchestrator and Runner, with shared contracts and the same ecosystem as OpenCode.

**Runtime: Bun**\
Bun runs Studio, Orchestrator and Runner, installs packages, runs tests and builds Quatilo as a single binary. Where a Bun-only API brings no measured gain, we use portable libraries, such as postgres.js, so leaving Bun stays possible. In our spike, Bun matched Node.js on database throughput and process control, and was faster to install and start, with less memory.

**Repository: monorepo**\
Studio, Orchestrator, Runner, the Studio web app and the `quatilo` CLI live in one repository as separate packages. The shared packages are small ones: the event contracts and Runner schemas in `packages/contracts`, the fact log in `packages/fact-log`, the work queue in `packages/work-queue`, the content store in `packages/content-store`, and GitHub App authentication in `packages/github-auth`, independently instantiated by the Runner and Orchestrator.

**Database: PostgreSQL**\
The source of truth for the state of every component, for artifact versions and for approvals.

**Artifacts: versions with their files**\
An artifact is an id that everything about one piece of work hangs from, shared by every flow run, one at a time, and every execution on it. Each version AI writes for a flow step keeps the step's files and never changes. An approval points to a version, and a version records the versions it read, such as a plan and the spec it was based on. People manage its file library as [Artifacts](/architecture/artifacts#artifact-file-library) describes. Inside, content is stored once by hash in PostgreSQL and, for large binary files, in S3-compatible storage, so Runners on any machine rebuild a version's files with no shared disk. The Runner uploads the content a session wrote straight to that store, but only Studio records a new version, after checking that the result comes from the current attempt. Execution output files are described in [Orchestrator](/architecture/orchestrator#an-execution-step-by-step).

**Runner contract: instructions, a skill and files**\
The Runner receives instructions, a skill and files, and returns files. It knows nothing of a flow's fields; see [Artifacts](/architecture/artifacts#what-an-artifact-holds).

**Approvals: recorded only by Studio**\
Only Studio records an approval, after authenticating the person and checking their role in the flow. PostgreSQL has four database users: the schema's owner, used only to create and migrate the schema; Studio's, the only one allowed to insert approval facts; one for the other components; and the dashboard's, which reads every table and writes none. So no other component can forge an approval.

**Workspace: a read-only configuration folder**\
The [workspace](/product/workspace) is a folder of YAML files and scripts that configures an environment. Studio, the Orchestrator and the Runners read it from their own copy; the Runners mount a read-only copy in every session, and no component writes to it. It holds only what changes rarely: everything the work changes, such as artifacts, versions, runs, facts and work items, is in PostgreSQL. It declares session and plugin variable names, never their values. Its unversioned `.env` remains separate for script and component configuration. Versioning it in Git, in its own repository, is encouraged and not required; it is updated by hand, outside Quatilo, and each component uses what the folder holds when it reads it.

**Flows: YAML files in the workspace**\
Flows are YAML files with an integer version, kept in the workspace's `flows/` folder. Studio validates them with strict Zod schemas when it loads them, rejects unknown keys, and refuses a whole flow when any reference, such as a role, a skill or a required flow, is invalid. Each step is a list of fields, each a component of the workspace's catalog, up to two skills and a rule: a minimum number of people, at least one, and the roles it requires. An omitted rule defaults to one person with no required roles. Every step finishes with a person's approval, and the next step starts only after it finishes; see [Studio](/architecture/studio). Each flow run keeps the flow version it started with; see [Studio](/architecture/studio#the-flow-a-run-uses).

**Listeners: evaluated by the Orchestrator**\
The Orchestrator reads the facts each workspace listener names and starts what the listener declares. Nobody calls it: it only reacts to facts. See [Orchestrator](/architecture/orchestrator).

**Executions: declarative steps with no people in the middle**\
An execution is a flow of steps in the workspace that the Orchestrator runs on an artifact once people approved its plan. A failing validation goes back by itself to the step it names, carrying what failed, up to the limit it declares, and past it, when a step needs something it lacks, or when a person decides so, the execution is cancelled and people run it again, by default from scratch. People holding one of the roles the execution names under `restart` may also run again one that finished, whatever its outcome, as long as it is not running; from scratch is a new execution run with a new id and the same inputs, and the earlier run stays as it was. See [Orchestrator](/architecture/orchestrator#an-execution-step-by-step) and [Running again](/architecture/orchestrator#running-again).

**Code host: GitHub first, behind a port**\
Pull requests, their checks, updating a branch and merging go through one port, the code host, with GitHub as its first adapter; other code hosts come later as plugins. Quatilo acts as a GitHub App installation on the repositories the company grants it. Each Runner and the Orchestrator independently obtains and renews its own installation token from a local private key, outside every agent session. A fine-grained token is also an explicit alternative. See [Orchestrator](/architecture/orchestrator#merge).

**Capabilities and company scripts**\
The Orchestrator reaches deploy, flags, experiments, metrics and alerts through capability ports with versioned plugin contracts; workspace scripts remain available for company-defined execution work. Providers observe and act, while the Orchestrator decides. Each provider runs in a separate process with a clean environment containing only the variables it declares. Providers are trusted code selected by the company: the process does not isolate files or network. An unknown effect is observed before retrying, or holds and calls a person.

**Session and plugin variables: an encrypted vault per Quatilo environment**\
Quatilo stores session and capability plugin variable values encrypted in PostgreSQL, using authenticated encryption outside the database and a master key kept outside PostgreSQL and every session. Each Quatilo environment has its own vault and master key. Authorized people manage values through Studio's API and the `quatilo` CLI; a separate permission controls explicit value retrieval. Session requests carry names, not values, and the Runner resolves them before starting a session. The Orchestrator resolves plugin values before invoking each provider. The vault's protections and limits are in [Runner](/architecture/runner#session-variables); scripts and component credentials remain separate, as [Orchestrator](/architecture/orchestrator#secrets) describes.

**Code between steps: Git, on one branch per artifact, with no shared disk**\
The Runner prepares each run from scratch, in a temporary folder named after the run, and every Runner reads and writes Git. Every repository is declared by a service in the workspace. Before an execution step, the Runner prepares every declared repository on the artifact's branch, named with a prefix and the artifact's id, the same in every repository, starting it from the service's base branch where it does not exist yet. The session container uses no Git and does not receive the Runner's Git credential; it receives the session variables its step declares. After the step, the Runner sees what changed in each repository, makes one commit per step where something changed, pushes only to the artifact's branch and opens the pull requests. Code passes between steps through Git; installed dependencies are lost. Output files pass separately, as [Orchestrator](/architecture/orchestrator#an-execution-step-by-step) describes. See [Runs](/architecture/runs).

**Communication: events in PostgreSQL**\
Studio, Orchestrator and Runner never call each other. They exchange facts and work through events stored in PostgreSQL. The Orchestrator also reads Studio's artifact archive state directly, only to prevent starting an execution on an archived artifact; its read holds the artifact row until the start transaction ends. Events are internal to the three components: integrations outside Quatilo use Studio's APIs or plugins, never events. HTTP stays at the edges: people interact with Studio through API clients, including the optional Studio web app, and the Runner talks to OpenCode inside each session. See [Communication](/architecture/communication).

**Event contracts: Zod with a fixed envelope**\
Every event stores its envelope in fixed columns and only its payload as jsonb, validated by the Zod 4 schema of its type and version in `packages/contracts`. The components that produce each type own it, `packages/contracts` converts older versions to the current one, and a reader stops on any type or version it does not know. Until the first public release on npm, a contract may still change in place; from that release on, the contracts of every published version are frozen, and a change is a new version of the type, so the three components and the events they already stored stay compatible across versions. See [Communication](/architecture/communication).

**Database schema: preserved and migrated**\
Each component and package owns the SQL of its tables and grants. Quatilo creates a new installation's schema from the baseline and applies later migrations in order. It prepares the schema before starting services. No Quatilo command drops, recreates or empties an installation's database or schema. Unknown or incompatible database states stop the operation without changing application data. [Distribution and upgrade](/architecture/distribution) describes upgrade coordination and recovery.

**Code: hexagonal, with an isolated domain**\
Each component and package keeps its decisions in a pure domain at the center. PostgreSQL, the disk, Docker, HTTP, the clock, randomness and AI stay at the edges, behind ports, so we test our decisions without depending on infrastructure. See [Code structure](/architecture/code).

**Ports: a real adapter and a fake, one contract suite**\
Each port has a real adapter and an in-memory fake, and both pass the same contract suite, so a fast test that uses the fake can trust it to behave like the adapter. See [Code structure](/architecture/code#ports-and-adapters).

**Dependencies: explicit, as function parameters, no classes**\
Ports are records of functions, created by functions and passed as parameters from the composition point, so every dependency a function uses is visible in its signature. No classes, inheritance, `this`, decorators or dependency injection containers, from the start and without exception. Errors too are values created by functions and recognized by type guards, never subclasses of `Error` or `instanceof`; `throw` is only for defects, such as a broken invariant. See [Code structure](/architecture/code#functions-not-classes).

**Decisions: new state and effects as data**\
A domain decision takes data and returns the new state and a description of the effects; it never changes its input. The application layer performs the effects through ports, so a decision is tested by comparing values, with nothing to mock.

**Time, identifiers and randomness: inputs as data**\
The domain never reads the clock, creates an identifier or draws a random number: it receives them as data, so the same input always gives the same decision.

**Queries: SQL with postgres.js**\
Components and packages query PostgreSQL with tagged SQL through postgres.js, only inside adapters, with typed rows at the boundary of each port. That SQL is tested by the integration tests of its ports: their contract suites run against real PostgreSQL. No ORM or query builder until dynamic queries make one worth its weight.

**Testing: fast and integration suites**\
The fast suite tests domain and application logic with the in-memory fakes, without infrastructure, and is cheap enough to run many times a day. The integration suite tests only adapters: each port's contract suite runs against the real adapter, on real PostgreSQL, a real container or the real disk. We test our SQL and our adapters, never that PostgreSQL works: what needs proof is our logic, not the infrastructure. Integration tests cost more and run less often, when an adapter changes and before a delivery.

**Studio web app: React, the reference client**\
The Studio web app is a React app, built on Quatilo's UI components, that reaches Studio only through the Studio API, like any other client. It is optional: Quatilo is tested through it, and a company may start its own app from a copy of it.

**Studio API contract: an OpenAPI 3.1 document**\
Studio's HTTP API is described by one OpenAPI 3.1 document kept with Studio's code, which the documentation site offers for download. Studio's tests check it against the routes Studio serves and the answers Studio gives. [Build your own app](/architecture/build-your-own-app) explains how a client uses it.

**Packaging: compiled bundles and one-command upgrade**\
Quatilo publishes versioned compiled bundles on GitHub Releases for the supported platforms. An operator installs and upgrades each machine with the CLI; see [Distribution and upgrade](/architecture/distribution). The first public package is also published on npm. Docker runs Runner sessions and the installation's PostgreSQL; Docker Compose is not required to run Quatilo.

**Agent execution: OpenCode in a container**\
The Runner is a thin layer over OpenCode, one container per run, shared by the main session and any subagents it starts. The workspace may select a locally built image; otherwise the Runner uses its pinned default. Images are never pulled or built while the Runner runs. The container runs as the user and group of the process that runs the Runner. A proof of concept showed the session lifecycle, the end signal with background subagents and the effective access on OpenCode's official image; a container alone does not prove isolation. See [Runner](/architecture/runner), and [Build status](/status/build#runner) for the proof's report.

**Session evidence: kept by hash, not an artifact**\
The Runner stores the messages of each run's main session and of every subagent's child session, with their tool calls and token usage, in the content store by hash, and returns that hash with its result. The messages are evidence of what the agent did, never an artifact version. See [Runner](/architecture/runner#the-result).

**AI provider credentials: a local folder per Runner, read-only in the session**\
The AI provider credentials are one local folder on each Runner's machine, named in the Runner's configuration and mounted read-only into each run's container, with one credential file per provider. The workspace's OpenCode configuration or the session image supplies each credential to its provider. The folder holds the credentials of every provider the run's models use: the request's model and every model the workspace's agents name, since a session may start subagents on other models. It never travels in a request, a result, an event or the workspace. The session container's network is open to the internet and the local network, on purpose: isolation comes from the read-only filesystem and the credentials the session does not receive, and a company that wants to restrict egress does so in its own infrastructure. See [Runner](/architecture/runner#rules-it-keeps).

**AI providers: through OpenCode**\
Agents reach AI providers through OpenCode, using API keys or external integrations such as Claude Code. The workspace names one default model and one fallback model, each with its thinking, in `models.yaml`, which every requester of sessions reads and puts in each request; a session whose provider refuses or fails its model goes on with the fallback within the same attempt. See [Runner](/architecture/runner#when-the-provider-fails). Which providers each release supports, and when Quatilo is called provider-neutral, is defined in [Releases](/status/releases).

**Identity: authentication separate from authorization**\
Authentication stays separate from authorization, each behind its own port that a company's plugin can replace, as [Studio](/architecture/studio#extension) describes, and every approval records who approved. Which sign-in each release offers is defined in [Releases](/status/releases).

**License: Apache-2.0**\
Permissive, with an explicit patent grant.

## Decided elsewhere

Product decisions live on the product pages, and plans follow them as they follow this page:

- People ending every step, only approved work running, and the line between Quatilo verifying itself and each company measuring the value of its changes: [Guarantees](/product/guarantees).
- Who reacts to a step, by role and number of people, and how reactions move it: [People and roles](/product/people) and [Workspace](/product/workspace#flows).
- What the workspace holds and what each folder configures: [Workspace](/product/workspace).
- The scope of each release, such as who uses it first, the CLI and local accounts: [Releases](/status/releases).
- How we build Quatilo, including deterministic checks and the skill that runs them: [How we work](https://github.com/alanleite/quatilo/blob/main/docs/contributing/how-we-work.md).
