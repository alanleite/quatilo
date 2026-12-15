---
pageClass: releases-page
---

# Releases

This page is not a schedule. Each section lists what is inside a release, not when it happens.

Status: <span class="release-legend"><Status state="planned" /> planned</span> <span class="release-legend"><Status state="in progress" /> in progress</span> <span class="release-legend"><Status state="done" /> done</span>

## Pilot

Used first by the Quatilo team, on sandbox repositories; Quatilo building itself as a matter of course is a later milestone. [Closing the Pilot](/status/updates/2026-12-pilot#how-it-was-built) describes the first use on Quatilo itself. The Pilot ends at the merge: it runs one Runner, with no deploy, production signals, metrics, feature flags or rollback. The Pilot requires Docker.

- <Status state="done" /> **One command** `quatilo up` starts a local Pilot with Studio, the Orchestrator and one Runner.
- <Status state="done" /> **Local accounts** Pilot participants sign in with local accounts, which an operator creates with `quatilo user add` and whose passwords an operator replaces with `quatilo user password`; company login comes later.
- <Status state="in progress" /> **Workspace as a folder** Studio, the Orchestrator and the Runner read their configuration from a [workspace](/product/workspace) folder, which holds the pilot's team, flow, listener, execution, script and skills. The current workspace may also hold GitHub settings or a token in `.env`; the Runner excludes environment files and aliases to them from the session copy, with the [known gaps](/status/build#runner).
- <Status state="done" /> **Flows with versions in Studio** The Pilot's flow is a file in the workspace, which Studio checks when it loads. Its fields use the catalog's components: `text`, `textarea`, `number` and `mockup`, which previews one HTML file from the version and supports pinned comments. AI may add fields to a version, and a company can add its own components without a server change. People fill their own inputs, comment and react in the optional Studio web app, which uses Studio's public API. On a form step without a skill, a person can approve after saving the required inputs. Every approval points to the exact version approved, and only an approved version reaches an execution.
- <Status state="in progress" /> **Agent sessions** The Runner runs AI agent sessions for Studio and the Orchestrator, taking their requests through PostgreSQL, with OpenCode Go and OpenRouter as AI providers, each by API key, with a fallback model when the provider fails.
- <Status state="done" /> **Plan approval starts the execution** A minimal listener in the workspace dispatches the pilot execution when the plan is approved. It only dispatches: listeners that chain flows or run scripts come in the Foundation.
- <Status state="in progress" /> **From approved plan to merge** A session step implements the approved plan and later steps validate it, a failing validation going back by itself up to its limit. Every step works on the artifact's branch in every repository the workspace's services declare; the Runner opens the pull requests, and the Orchestrator merges them through GitHub, in the order of the services' dependencies, once each passes its repository's own checks and required reviews. A review requirement may wait for a person. The published binaries ran this path, the wait for a review included, in a disposable environment with a local code-host stand-in; the wait on a protected GitHub repository with the configured identity remains to be exercised.
- <Status state="done" /> **Running again** The execution shows on its artifact in the Studio web app, and a person holding one of the roles it names asks to run a finished or cancelled execution again from scratch, with an optional note the session receives. When a merge stops halfway or its result is unknown, the execution stops for a person and shows why on its artifact and on Home; a person with one of those roles records it resolved, with a note, and once the Orchestrator acknowledges the resolution the artifact is free to run again or be archived.
- <Status state="done" /> **Runs from scratch** For each run, the Runner prepares a fresh folder with the artifacts, the repositories on the artifact's branch and the workspace, runs the session, returns the content of the new artifact version or commits and pushes what changed, and deletes the folder. Studio records the version, and the Orchestrator decides the next step.

## Foundation

- <Status state="done" /> **Flows of every shape** Flows on an existing artifact, and a refresh signal for apps.
- <Status state="planned" /> **Listeners that chain flows and run scripts** When a flow ends, a listener starts another flow on the same artifact or runs a script. The Pilot's listener only dispatches an execution.
- <Status state="planned" /> **Complete Studio APIs** Everything in Studio is available through APIs, so each company may build its own app; the Pilot has the APIs the Studio web app calls.
- <Status state="planned" /> **Agentic development flows** Engineers compose their own executions in the workspace: review strategies, model and thinking per step, skills, lifecycle scripts.
- <Status state="planned" /> **Steps in parallel** An execution can run some of its steps in parallel.
- <Status state="planned" /> **Vault variables** Sessions and capability plugins receive declared variables from the environment's vault; authorized people manage their values through the CLI. Script and component secrets remain separate.
- <Status state="planned" /> **Script effects checked** When a script's outcome is unknown, Quatilo checks what happened before trying again.
- <Status state="planned" /> **Deterministic verification** Checks and the spec's metrics decide whether the work is done, not opinion.
- <Status state="planned" /> **Isolated, provider-neutral sessions** Each agent session gets only the access it declared and works with the AI providers OpenCode supports; Quatilo is called provider-neutral only once it is proven with more than one. An interrupted attempt may restart from scratch; the requested work stays tracked until it succeeds or a failure is reported, and an accepted result is published at most once.
- <Status state="planned" /> **Runners in parallel** The Orchestrator spreads work across several Runners on more than one machine, and recovers when a Runner goes down.

## First release

The first public release is the stable version `v0.1.0`, a beta, published as
attested bundles for Linux x64, Linux arm64 and macOS arm64. The
[install script](/architecture/distribution#the-install-script) verifies the
download and installs it; each installation upgrades with `quatilo upgrade`.
While versions are 0.x a minor version may make incompatible changes, as
[Versions and channels](/architecture/distribution#versions-and-channels)
describes. [Build status](/status/build#distribution) records the
verification of the CLI and release workflow.

- <Status state="planned" /> **Metrics in every spec** Each spec carries the deterministic metrics that judge the change and drive its launch and rollback.
- <Status state="in progress" /> **Rules of the change as data** The spec round writes the change's rollout definition, `rollout.json`, with its launch area, feature flag and metrics, and people approve it with the spec; a change whose flag or metrics cannot be confirmed does not merge.
- <Status state="planned" /> **Metrics and environments in services** Each service in the workspace declares the metrics it always has and the configuration of each environment, such as stage and prod.
- <Status state="planned" /> **Deploy to staging** The Orchestrator deploys the merged change to staging through a company script and checks the service's fixed metrics.
- <Status state="in progress" /> **Launch with guardrails** The Orchestrator launches changes behind feature flags, with an A/B experiment on a fixed split, protection metrics that compare the treatment group with the control group, one launch at a time per launch area and a person's final decision. Delivery is two pull requests in this release stage: flags and protections first, then the A/B comparison, with no flag-only release milestone. The launch controller and the A/B comparison are built and run on simulated providers; real providers are not connected yet.
- <Status state="in progress" /> **Watch and protect** With simulated providers, the launch controller holds on missing evidence. A treatment-group breach turns the flag off and ends the experiment. A service-wide breach holds the launch for a person.
- <Status state="planned" /> **Production lifecycles and integrations** Different lifecycles per company, integrated with any tool.
- <Status state="planned" /> **Context for decisions** Studio brings research, data analysis and analytics into each decision.
- <Status state="planned" /> **Optional UI components** Ready-made components to speed up each company's app.
- <Status state="planned" /> **Typed fields with components** Each field type of a step has a ready-made screen component.
- <Status state="planned" /> **Open source release** Install docs and examples, and a second company using Quatilo.
- <Status state="in progress" /> **Start from a template** `quatilo init` generates a starting point: a workspace with the [standard flows](/product/workspace#the-standard-flows) of the bet cycle, the catalog and a team of the person who ran it, whose account `quatilo up` creates. A copy of the Studio web app is not offered yet.

## Later

Not yet placed in a release.

- <Status state="planned" /> **Faster runs** Runners keep a cache of what they downloaded and reuse prepared folders between runs.
- <Status state="planned" /> **Continue from a branch** A person runs an execution again using the branch left by an earlier run, rather than starting from scratch.
- <Status state="planned" /> **Plugins for sign-in and roles** A company replaces how people sign in, such as with Google or Microsoft, and where their roles come from, with its own plugins.
- <Status state="planned" /> **Editing a finished step** A person changes a step that already finished, and every later step is validated again.
- <Status state="planned" /> **Launch extensions** Workspace-wide holdout, exclusive experiment layers and rollout ramps.
- <Status state="planned" /> **Polls and votes** A step where people choose among options, with a deterministic tally.
