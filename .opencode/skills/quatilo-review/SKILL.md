---
name: quatilo-review
description: Run Quatilo's two-model parallel review at the two Spec Kit review points, /speckit.analyze before implementation and the code review after /speckit.converge before the pull request, and consolidate the findings by severity and scope.
---

# Quatilo review

Every review round dispatches all configured reviewers at the same time, each a
new subagent with the same neutral, closed brief, and returns one consolidated
result. The brief names the exact files a reviewer may read, so the review stays
on the work under review.
A round fixes defects in the work under review. It never adds scope: hardening,
new capabilities and design changes become follow-ups for a person to decide.

## When

Review only at these two points of the Spec Kit flow:

1. **Artifact review** in `/speckit.analyze`, after `/speckit.tasks` and before
   `/speckit.implement`. Scope: `spec.md`, `plan.md`, `tasks.md` and the other
   design documents in the feature folder.
2. **Code review** after `/speckit.converge` reports converged and
   `bun run check:fast` passes, before opening the pull request. Include the local
   result in the pull request, as the `quatilo-verify` skill says. Scope: the branch
   diff from its merge base with `main` through the working tree, including
   untracked files, judged against the same feature artifacts.

Do not add rounds at other steps. Run a round elsewhere only when a person asks.

## Run a round

1. **Freeze the scope.** Write down the scope (paths, or the base commit and the
   diff command), the intent (the feature folder, or a short statement for a
   change without one), what is out of scope, the deployment context and the
   round number. Take out of scope and deployment context from the spec's
   "Out of Scope" and "Deployment Context" sections; for a change without a
   spec, state them in one line each. Do not change files in the scope until
   the round ends.
2. **Build the read list.** See "Read list". Every reviewer gets the same list,
   and nothing else may be read except as the brief allows.
3. **Resolve the reviewers.** The maintainer chooses the reviewer models, and
   optionally one fallback model, in their own configuration outside the
   repository; the instructions of the session say where to read them. They
   must be at least two exact model IDs from different model families. When
   no configuration names them, or it names fewer than two or two of the same
   family, stop and report: never review with fewer models and never pick
   them yourself. The maintainer authorizes the models resolved by
   quatilo-review for these review rounds, including the configured fallback
   where this skill permits it.
4. **Dispatch all reviewers in one response.** Record the time with
   `date -u +%Y-%m-%dT%H:%M:%SZ`, then call the subagent tool once per model in
   the same response, so they run in parallel. Each call starts a new session
   (no session ID), uses the general agent, passes the exact model ID, and
   sends the same brief below. Never dispatch one reviewer after another.
5. **Wait for every reviewer.** Do not consolidate a partial round. If one
   fails because its model is unavailable or rate limited, the configured
   `fallback` may replace it only if it differs from every other reviewer's
   model; dispatch that replacement alone and record the substitution.
   Otherwise report the round as incomplete. Any other failure, such as a
   refused dispatch, also leaves the round incomplete: report it and never
   substitute a model.
6. **Consolidate.** Check each finding against the files: read the cited
   lines and rerun any cited command. Reject a finding that rests on a file
   outside the read list, unless that file is one the change touches. Merge findings with the same root cause
   and list every reviewer that raised them. Classify each one by scope (see
   "Scope of a finding") and keep the severity the evidence supports in the
   stated deployment context, not against a theoretical attacker or setup.
   Reject a finding only with a stated reason; never drop one silently.
7. **Report** the result in the format below.
8. **Act on the verdict.** Only in-scope defects count toward it.
   - No accepted in-scope blocker or high finding: the round passes. Fix
     in-scope medium and low findings within the fix limit, or record why not.
   - Accepted in-scope blocker or high finding: fix it within the fix limit,
     rerun `bun run check`, and run one more round with new reviewers on the
     updated scope. In `/speckit.analyze`, the person approves remediation
     edits first, except mechanical corrections (see below).
   - A mechanical correction never stops the flow and needs no approval, also
     in delegated mode: a missing citation, outdated text, or an artifact
     aligned with what the spec already says. Apply it as the smallest edit and
     list it in the result. Only a change of design or scope (a new or changed
     requirement, behavior, component, dependency or decision) waits for the
     person.
   - If that extra round still has an in-scope blocker or high finding, do not
     start another round and do not stop the work: record each remaining one
     as a follow-up and continue. See "Follow-ups from review".
   - A remaining finding that violates a MUST of the constitution is recorded
     as an `exception pending the maintainer's decision`, not as an ordinary
     follow-up, and listed in the pull request description. It starts no new
     round; the maintainer decides whether the exception stands.
   - Record every out-of-scope finding as a `needs decision` follow-up. Never
     implement one in the round, whatever its severity.

## Read list

Build the list from the project root with `FEATURE_DIR` set to the feature
folder (`specs/NNN-*`), and write it into the brief one path per line:

1. Every file in the feature folder: `find "$FEATURE_DIR" -type f | sort`
   (`spec.md`, `plan.md`, `tasks.md` and its design documents, such as
   `research.md`, `data-model.md`, `quickstart.md`, `contracts/` and
   `checklists/`).
2. `AGENTS.md`, `docs/product/concepts.md`, `docs/architecture/decisions.md`,
   `docs/architecture/code.md` and `.specify/memory/constitution.md`.
3. The `AGENTS.md` of each workspace (`apps/*`, `packages/*`) the change
   touches: in the artifact review, each one whose path `plan.md` or
   `tasks.md` names; in the code review, each one holding a file the change
   touches.
4. Each other architecture page the spec cites, by path or by site link
   (Decisions and Code structure are already in item 2):

   ```sh
   for page in docs/architecture/*.md; do
     name=$(basename "$page" .md)
     case "$name" in decisions | code) continue ;; esac
     grep -qE "architecture/${name}([.]md)?([^A-Za-z0-9_-]|$)" "$FEATURE_DIR/spec.md" && echo "$page"
   done
   ```

For the code review, add the diff: the command
`git diff <BASE>`, where `<BASE>` is `git merge-base origin/main HEAD`, and each
untracked file from `git ls-files --others --exclude-standard`. The files the
change touches are the ones `git diff --name-only <BASE>` and the untracked list
print. For a change without a feature folder, the list is the diff and items
2 and 3.

A reviewer reads only the listed files and the diff. The one exception is a
file the change touches, which it may open in full to confirm a finding there.
It reads nothing outside the repository, does not access the network, and does
not start subagents.

## Scope of a finding

Every accepted finding is exactly one of:

- **In-scope defect**: the change under review breaks something that worked,
  fails a requirement or acceptance scenario of its spec, or breaks a MUST of
  the constitution or a rule in `AGENTS.md`, `docs/architecture/decisions.md` or
  `docs/architecture/code.md`. A doc the
  change leaves outdated is an in-scope defect, even when the spec does not
  name it. Only these are fixed in the round.
- **Out of scope**: hardening beyond what the spec asks, a new capability, a
  design decision, a risk that needs a setup the deployment context excludes,
  or anything the spec lists as out of scope. These become `needs decision`
  follow-ups and are never implemented in the round.

When it is unclear which one applies, treat the finding as out of scope.

## Fix limit

Fix an in-scope defect with the smallest change that resolves it, inside the
files and components the change already touches. A fix in a round never adds
a dependency, a module or component, a configuration setting, or a mechanism
the spec and plan do not already have. When a simple fix exists, such as an
allowlist or a check at the existing call site, it wins over a general
mechanism. If the only fix needs one of those additions, do not make it:
record a `needs decision` follow-up that names the addition and why it is
needed.

## Follow-ups from review

Add follow-ups as unchecked tasks under a `## Follow-ups from review` section
at the end of the feature's `tasks.md` (`specs/NNN-*/tasks.md`), creating the
section once and appending to it afterwards. Use the next free task ID and
never renumber existing tasks. There are three kinds:

```markdown
## Follow-ups from review

- [ ] T051 [follow-up] <severity>: <finding> at <path:line>, found by <reviewer models> (<artifact | code> review, round <N>)
- [ ] T052 [follow-up] needs decision: <proposal> at <path:line>, raised by <reviewer models> (<artifact | code> review, round <N>); <why it is out of scope, or the addition the fix needs>
- [ ] T053 [follow-up] exception pending the maintainer's decision: <severity>: <finding> violates constitution principle <N> at <path:line>, found by <reviewer models> (<artifact | code> review, round <N>)
```

The first kind is an in-scope blocker or high finding left after the extra
round. The second is an out-of-scope finding, or an in-scope defect whose only
fix exceeds the fix limit; a person decides whether it becomes a spec. The
third is a constitution violation left after the extra round; the maintainer
decides whether it stands as an exception. None is implemented in the round.

Keep the `[follow-up]` marker on every follow-up. `/speckit.implement` does not
execute a `[follow-up]` task or count it toward completion, and
`/speckit.converge` does not assess it; both list it as pending. A person
approves a follow-up by removing its marker, and only then is it an ordinary
task.

In `/speckit.analyze`, list the follow-ups in the analysis report; they are
written to `tasks.md` together with the approved remediation edits and the
mechanical corrections. In the code review, write them before opening the pull
request and list every one in its description under "Follow-ups from review".
For a change without a feature folder, list them only in the pull request
description.

## Neutral brief

Fill in the placeholders, including the read list, and send the same text to
every reviewer. Do not say
who wrote the change, what you think of it, or what earlier rounds found.

```text
Review a change in the Quatilo repository at <ROOT>. Do not modify, create or
delete files, commit, or push.

Read only the files below. The one exception: you may open a file the change
touches, listed under "Touched files", to confirm a finding in it. Read nothing
else, nothing outside <ROOT>, and nothing on the network: no web fetch or
search, and no subagents. The only commands you may run are the diff command
below, if any, and date.

Read list:
<one path per line>
Diff: <"git diff <BASE>", or "none">
Touched files: <one path per line, or "none">

Intent: <feature folder with spec.md, plan.md and tasks.md, or a short statement>
Out of scope: <the spec's "Out of Scope" section, or a one-line statement>
Deployment context: <the spec's "Deployment Context" section, or a one-line statement>
Rules: AGENTS.md, .specify/memory/constitution.md, docs/architecture/decisions.md and
docs/architecture/code.md.

Find defects in this change: behavior or text that contradicts the intent or
the rules, bugs, security problems, missing or wrong tests, unhandled edge
cases, and inconsistent or ambiguous artifacts. Judge severity in the stated
deployment context, not against a theoretical attacker or setup. For each
defect give:
- severity: blocker, high, medium or low
- location: path:line
- the problem, with evidence (quoted text or command output)
- the smallest fix: a change inside the files already touched, with no new
  dependency, module, configuration setting or mechanism; prefer a simple
  check or allowlist over a general mechanism
Severity: blocker breaks a MUST rule, loses data, opens a security hole that is
reachable in the deployment context or breaks core behavior; high leaves a
core requirement wrong or untested; medium is a secondary defect or risk; low
is minor.

Do not report anything the "Out of scope" above already excludes. List other
hardening, new capabilities and design changes separately, under a heading
"Out of scope", one line each with its location. Do not give them a severity
and do not count them as defects.

Start your answer with "Started: " and the output of
date -u +%Y-%m-%dT%H:%M:%SZ run before you begin, and end it with "Finished: "
and the same command run when you are done. Say "No findings" if you have none.
```

Blocker matches the CRITICAL severity of `/speckit.analyze`.

## Result format

```markdown
## Review round <N>: <artifact | code> review of <scope>

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |

Verdict: pass | fix and run round <N+1> | continue with follow-ups

Follow-ups from review: <task IDs with kind, severity, location and reviewers, or "none">
```

Scope is `in scope` or `out of scope`. Severity is empty for out-of-scope
findings. Decision is `fix` (with the minimal change made), `needs decision`
or `rejected` with the reason. In `/speckit.analyze`, add these findings to
the analysis report instead of writing a separate one.
