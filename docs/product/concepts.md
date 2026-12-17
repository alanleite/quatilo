---
pageClass: entries-page
---

# Concepts

The words Quatilo uses with the companies that use it, and what each one means. Specs and docs use them with exactly this meaning. Implementation terms, such as event and envelope, are defined on the [Architecture](/architecture/communication) pages.

## General

**Company**\
An organization that uses Quatilo. It designs its own flows and owns its app, its infrastructure and its production.

**Harness**\
The environment engineers build so agents work well and safely: architecture, checks, tests, skills and scripts.

**Workspace**\
The configuration of a Quatilo environment: a folder that builds how Quatilo behaves while it runs, with its people, flows, listeners, executions, services, scripts and skills. Studio, the Orchestrator and the Runners read it; the Runners get it read-only. It declares variable names for sessions and capability plugins, while their values are kept in the environment's vault. See [Workspace](/product/workspace).

**Vault**\
The Quatilo environment's protected store for the values of variables declared for agent sessions and capability plugins. Authorized people manage it through Quatilo. See [Workspace](/product/workspace#variables-and-secrets).

**Script**\
A workspace file the Orchestrator runs for company-specific execution work. It receives a defined input, declares the secrets it needs and returns a defined output. The Orchestrator uses capability plugins for its production decisions.

**Capability plugin**\
A company-selected provider of a versioned Orchestrator contract for deployment, flags, experiments, metrics or alerts. It observes or acts; the Orchestrator makes the decisions.

## Studio

**Flow**\
The steps a company defines to take a piece of work from a first idea to a decision. A flow is a versioned file in the [workspace](/product/workspace). Studio checks it when it loads and refuses the whole flow if any part is invalid. A flow may require other flows, so it starts only on an artifact where they finished. Quatilo does not decide a company's flow: it gives the tools that make flows possible.

**Flow run**\
One run of a flow on an artifact. A person starts it, or a listener does, and it keeps the flow version it started with. Reopening one of its steps supersedes it: it stays in the artifact's history, and it never changes again.

**Reopening a step**\
When an approved step turns out wrong, such as a spec or a plan that led to a bad implementation, a person reopens it with a written reason, instead of working around it. Only the roles the flow names may reopen, and only a finished step of the artifact's newest flow run. History is never edited: a new flow run starts from that step, the steps before it carry over as approved, and the reason is what AI receives first in the reopened step. That step and every step after it run again from their earlier versions and the new ones before them, and people approve each again under the same rule. Once a pull request of the artifact merged, whether Quatilo merged it or a person merged it on the code host, the artifact is frozen and a further change is a new artifact; a pull request closed without a merge leaves it open to reopening. While an execution runs, reopening waits for it to end. See [Workspace](/product/workspace#flows).

**Step**\
One stage of a flow: a list of fields, up to two skills and an approval rule. A step without skills opens with its declared fields; otherwise a skill writes each new version. People fill inputs, comment and react, and the step finishes when its rule is met and every counted reaction is an approval. A finished step never changes; reopening it starts a new flow run instead.

**Catalog**\
A workspace file listing the components a company's app can show, such as text, textarea, number or a mockup of a version's HTML pages, each with a description, its props, the prop that holds its value and, optionally, a schema that value must follow. Every field of a step is one of them. A company adds a component, such as a 3D viewer, by implementing it in its app and adding it to the catalog, with no change to Studio.

**Field**\
A component of the catalog with its props. A read-only field is filled by AI, and everyone sees it. A field that is not read-only is an input that people fill: while the version is open, each person sees only their own, so that no one steers the others, as in a brainstorm, and AI reads them all and may use them in what it writes for everyone. A required input must be filled before a person can react. AI may add fields to a version, using the catalog.

**Listener**\
A workspace file that reacts to an event, such as a flow ending, by starting another flow, an execution or a script on the same artifact.

**Artifact**\
An id that everything about one piece of work hangs from, from an empty start through specs to production and its observation: every version its flows write, such as its spec, its plan, a design or a supporting image, with people's inputs, comments and reactions. Several flows run on the same artifact, one at a time and each once, apart from the new runs that reopening a step starts, and the implementation uses it too. Only the platform writes artifacts: AI writes versions, and people attach files, fill inputs, comment and react through Studio. Implementation code stays in the company's Git repositories, on the artifact's own branch until it is merged.

**Tag**\
A short label on an artifact that says what kind of work it is, such as `hotfix` or `long-term-plan`, so a company's app can give each kind of work its own interface. Only the flows that run on the artifact apply and remove tags, exactly as their files declare; people and AI never do. The text is the tag: nothing registers tags beforehand. Every change stays in the artifact's history. See [Workspace](/product/workspace#flows).

**Artifact file**\
A file in the artifact's library, attached by a person or written by AI in a round for people to see, such as a market analysis. The other files AI writes, such as a spec that passes context to the next session, stay in their version and are not artifact files. Each file is considered or disregarded; people choose which existing files to consider, and AI uses the considered files when writing a version. The library and its history stay with the artifact. See [Artifacts](/architecture/artifacts#artifact-file-library).

**Version**\
A step's fields and files at one moment, each field with its component, props and, when AI fills it, its value. A version never changes.

**Comment**\
A person's text on a field of a version, optionally pinned to a place in what the field shows, such as a spot on a mockup, for people to discuss. The field's component defines what a place is. Everyone sees it and who wrote it, and it is never edited or deleted. A comment never creates a version and is not a reaction; AI never answers it, and reads the comments when it writes the next version.

**Reaction**\
A person's decision on the current version of a step: approve it or request a revision. Sending answers for review is a revision request. A version with inputs can be approved only on a step without skills, which cannot be revised. A person may change their reaction while the version is open, and the last one counts. A change to the considered files makes earlier reactions stop counting. Anyone may react; a rule with no roles counts anyone, otherwise only people with one of its roles count. Once the rule is met, a revision request makes AI write a new version, and approval by all of them finishes the step. See [Workspace](/product/workspace#flows).

**Approval**\
A reaction that says a version is good enough to move on. It points to that exact version and every file in it, and approves the considered artifact files shown with it. Every step finishes with a person's approval.

**Spec**\
What a step writes to describe a change: the problem, the expected result and the metrics that judge it. When the change launches in production, the same version carries its rollout definition, `rollout.json`, and people approve both together. The launch follows the approved file, never a newer one.

**Rollout definition**\
The part of a spec that names the launch area, flag, experiment, metrics and limits for a change, including any irreversible effects and who handles them. People review it with the spec as one version.

**Metric**\
A deterministic measure defined in a spec, used to judge, launch and roll back the change.

**Plan**\
What a step writes to say how a spec will be implemented. People with the roles its step requires approve it, and the Orchestrator executes it.

## Orchestrator

**Agentic flow**\
The development flow engineers design for the Orchestrator: review strategies, model and thinking per step, skills, lifecycle scripts. They write it as executions in the workspace.

**Execution**\
A workspace file that defines how the Orchestrator executes a change, with no people in the middle: session steps, each with its model, skill and context limit, and steps that validate it with a skill, such as the project's own tests. A failing validation goes back by itself to the step it names, up to the limit it declares; past it, or when a step needs something it lacks, the execution is cancelled and people run it again, by default from scratch. People may also run again an execution that finished, whatever its outcome, as long as it is not running. Steps run one at a time.

**Service**\
A workspace file about something the company runs in production: where it runs, its repository, the services it depends on, the metrics it always has and the configuration of each environment. Every repository Quatilo touches is declared by a service.

**Guardrail**\
A protection that limits the impact of a change while it launches, such as a feature flag or a metric limit.

**Launch**\
The change's separate observation and protection run after the implementation merges.

**Comparison**\
The control and treatment results for the approved product metric over the same experiment window.

**Promotion**\
A person's decision to make the treatment available at full exposure outside the holdout.

**A/B experiment**\
The comparison a launch runs: A, the control, sees the original, and B, the treatment, sees the change, with a split that stays fixed for a minimum window measured in days. The company's experiment tool assigns people to each group; Quatilo never draws the assignments. Each protection metric compares B with A, and at the end a person decides from both results.

**Launch area**\
A stable workspace name for the area a change affects, such as checkout. Only one launch runs in an area at a time; the others wait in that area's queue, first in, first out, while launches in different areas run together. See [Orchestrator](/architecture/orchestrator#production).

**Lifecycle**\
The stages a change goes through in production: launch, watch, advance, pause, roll back. Each company can define its own.

**Signal**\
The value of a metric observed in production. A missing or unknown signal never counts as success.

**Pending request**\
The record in Studio that a change or launch needs a person's decision. See [Guarantees](/product/guarantees).

## Runner

**Agent**\
An AI that writes, researches, implements or verifies.

**Session**\
One run of an agent, executed by the Runner, isolated and limited to the access it declared.

**Default and fallback model**\
The model every AI session uses unless its step names another, with its thinking, and the model a session moves to when the AI provider refuses or fails the first, with its own thinking. The workspace names both once, for every component. See [Workspace](/product/workspace#what-each-folder-configures).

**Thinking**\
How much a model reasons before it answers, such as low or high, among the levels each model offers.

**Skill**\
A reusable capability an agent can use, with the access it needs declared up front. Skills live in the workspace's `.opencode/` folder.
