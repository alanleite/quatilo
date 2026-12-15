# Step input review: proposed plan

Alan's decisions of 9 December supersede the earlier proposal. This outline
precedes the Spec Kit specification and implementation plan.

## Scope

Studio enforces the gate from the current version's fields, including optional,
declared and AI-added inputs. Sending answers records a revision request and its
snapshot; the existing role and minimum-person rule decides when to create the
next version in the same step through a skill. The idea and fix forms gain a
skill to structure and judge the submitted answers in one round, returning
read-only fields or inputs when more is needed. A later
step reads the approved version; snapshots remain audit history. Comments do not
trigger a version. The reference app shows the available actions and who sent.
Confidence scoring and proof or file uploads are excluded. Responses are
free-form and the same fields are presented to every person. There is no
revision-round limit. No compatibility policy or migration for old runs is
needed before the first release. The lead handles staging cleanup after merge.

## Work

1. Run Spec Kit specify and clarify, then plan and tasks, with deterministic
   acceptance criteria and contracts for the representation of form answers.
2. Change Studio's field validation, state transitions, persistence and API,
   and its fake and PostgreSQL contract suites. Preserve historical records and
   refuse stale writes; prove concurrency and failure paths.
3. Update the example workspace's round text and bet-cycle skills to consume
   submitted snapshots in the current step and approved version contents in
   later steps, including the idea and fix forms.
4. Update the reference app and tests; capture and inspect changed screens in
   the disposable browser pool under the requested q025 artifact directory.
5. Run the two required model reviews at the project's review points, checks
   including the full credentialed check, and open a pull request without
   merging. Leave staging untouched.

Choose whether to retain separate start and revision skills or use one skill
per step by comparing the existing flow and skill structure; explain the
choice in the pull request.
