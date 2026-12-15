---
pageClass: entries-page communication-page
---

# Communication

Studio, Orchestrator and Runner never call each other. They exchange facts and work through PostgreSQL. The archive-state read is the one exception described in [Decisions](/architecture/decisions#decided). Studio and the Orchestrator never call or start a Runner: a Runner is already running, and takes the work they create.

## Events

**Event**\
A record that Studio, the Orchestrator and the Runner exchange through PostgreSQL, since they never call each other. Every event is either a fact or a work item, and has an envelope and a payload.

**Fact**\
An event that records something that happened, such as a version approved or a session finished. It is written once, never changes, and every component that cares reads it, at its own pace. Facts are named in the past tense, such as `version.approved`.

**Work item**\
An event that asks one component to do something, such as running a session. Many Runners may be waiting; exactly one takes each work item. Work items are named in the imperative, such as `session.run`.

**Internal only**\
Events are internal to Studio, the Orchestrator and the Runner. Systems outside Quatilo integrate through Studio's APIs or through plugins, never through events, so nothing outside the three components depends on the event format.

```mermaid
sequenceDiagram
  participant S as Studio
  participant DB as PostgreSQL
  participant O as Orchestrator
  participant A as Runner A
  participant B as Runner B
  S->>DB: fact: version approved
  DB-->>O: new facts
  O->>DB: work: run session
  A->>DB: claims the work
  B->>DB: finds nothing to claim
  A->>DB: renews the lease
  A->>DB: completes the work, fact: session finished
  DB-->>S: new facts
  DB-->>O: new facts
```

## Facts

**Written in order**\
Facts are numbered, and every transaction that writes facts takes the same lock just before writing them. Facts become visible in the order of their numbers, so a reader never skips one.

**Each reader keeps its place**\
Each component stores the number of the last fact it handled, in the same transaction as what it did with it. After a restart it continues from there.

**Kept as history**\
Facts are not deleted after reading. They are the record of what happened.

## Work

**Asked for inside the requester's transaction**\
A component writes work items in the same transaction as its own changes, so the work exists only if they commit. A work type may have several owners: `session.run`, one AI session, is produced by Studio and by the Orchestrator, and taken by the Runner.

**Claimed with a lease**\
A Runner claims the oldest waiting item for a short time, two minutes by default, and renews the claim about every 30 seconds while it works. The claim records who claimed the attempt, as the claimer names itself; the queue keeps it and never reads it. PostgreSQL row locks make sure two Runners never claim the same item, and lease times are measured by the database's clock, so Runners on different machines agree.

**Only success completes an item**\
An attempt whose result is not a success fails, and so does an attempt whose lease runs out. Nothing from a failed attempt is reused: the item goes back to the queue at once and a new attempt starts from scratch. Every failure counts, so a paid one, such as a session that times out, runs and costs up to the retry limit times.

**Late results are refused**\
Every attempt has a number. A result counts only if its attempt is still the current one and its lease has not run out; a result from an older attempt is refused, even if it arrives later. Recording a result again from the attempt that already recorded it answers how that attempt ended, so a result whose answer was lost is retried safely.

**Every attempt ends in a fact**\
The transaction that ends an attempt also writes the Runner's fact `run.attempt-ended`, with the result, or that the lease ran out, how the item goes on: waiting, completed or given up, and which Runner held the attempt, by its name and instance. When the item ends, it lists every attempt with the Runner that held it. A lease that ran out is recorded by the Runner that claims next, so that fact's actor is not the Runner that held the attempt. A requester learns how its work ended from that fact, through its fact reader. A transaction that changes an item and writes facts locks the item first and takes the fact write lock after.

**Attempts do not collide**\
Each attempt works in its own run folder and container, named after it, so a new attempt never mixes with what an older one left on the machine. Code is the exception: every attempt pushes to the artifact's branch, and a push is accepted only if the branch's remote head is still the one the Runner prepared for that attempt, so an attempt that is no longer current fails instead of pushing over a newer one. See [Runs](/architecture/runs).

**Retries have a limit**\
After a set number of failed attempts, three by default, the item is given up and the failure is reported with every attempt's ending. It is never hidden or counted as success. A requester may give an item a lower limit, such as Studio for a round that already spent attempts on earlier items. A taker may also give an item up at once with the attempt that fails, as the Runner does with a request it refuses; see [Runner](/architecture/runner#outcomes).

**The Runner's queue**\
The Runner takes its step requests from this queue, with the lease, the keep-alive and the attempt check above. It reads input files and writes new files and evidence in the content store, PostgreSQL with large files in S3-compatible storage, and records its run events as facts. See [Runner](/architecture/runner).

## Runners

**Every Runner has a name**\
Each Runner has a name people read, such as `runner-a`, unique among the Runners, and a new instance each time its process starts, so every attempt and every fact says which Runner it came from. See [Runner](/architecture/runner#identity).

**Runners report they are alive**\
Every Runner records that it is alive inside the queries it already makes to poll for work and renew leases, about every 30 seconds, with no extra query.

**A Runner without contact stops itself**\
A Runner that cannot reach PostgreSQL for about two minutes stops its own sessions.

**The Orchestrator declares a lost Runner**\
After about three minutes without a sign of life, the Orchestrator records the fact `runner.lost` and returns the Runner's work to the queue, where a new attempt starts from scratch. This wait is always longer than the Runner's own limit, so a Runner that only lost contact has stopped its sessions by then. A Runner that hangs proves nothing, so nothing relies on its sessions having stopped: their results belong to an attempt that is no longer current and are refused.

**Only the Orchestrator merges**\
An attempt produces its output: the content of its new artifact files, or the commits it pushed to the artifact's branch and the pull requests it opened. Studio records the artifact version only from the current attempt, and the Orchestrator decides the next step only from the current attempt's end. Only the Orchestrator merges, through the code host. A merge whose outcome is unknown, such as when the code host's answer was lost, is never repeated blindly: the Orchestrator checks the code host and merges only if it is not merged, and when it cannot check, it holds and calls a person. See [Orchestrator](/architecture/orchestrator#merge).

**Timings are configuration**\
These timings are defaults that each installation can change.

## Envelope

**Envelope**\
The fixed part of every event: its order, id, type, version, time, the component that produced it and its actor, and, when they apply, the artifact, the artifact version, the flow run and the event that caused it. The rest of the event is its payload.

**Actor**\
Who caused an event: a person, a component or an agent session. An approval's actor is always a person. A Runner's facts name the Runner that recorded them, such as `runner/runner-a`.

**Fixed columns**\
Every fact and work item stores its envelope as columns, with the actor's kind next to the actor, so tracing an artifact, a person or a flow run is a plain indexed query.

**Payload**\
Everything else is a jsonb payload, validated by the Zod 4 schema of the event's type and version in `packages/contracts`. The writer validates before inserting, and the reader validates again.

**Approvals come from people**\
The database refuses an approval event whose actor is not a person. Only Studio's database user can insert approval events.

**Names and owners**\
The components that produce a type own its schema and name it: facts in the past tense, work items in the imperative. Most types have one owner; a work item that several components ask for, such as `session.run`, lists each.

**Versions**\
A compatible change only adds optional fields. Any other change is a new version, and `packages/contracts` converts older versions to the current one, so readers only know the current version. A script exports one JSON Schema per type and version, and a check fails when the exported files drift.

**Unknown events stop the reader**\
A component that meets a type or version it does not know stops and reports it. The three components ship together in one release, so this only happens when versions are mixed.

**Invalid payloads stop the reader**\
A reader that meets a fact whose payload fails its contract stops and reports it without advancing past it or committing effects from it.

## Waking up

**Notify to wake, poll to be sure**\
A component that writes an event also sends a notification, so waiting components react at once. Notifications can be lost, so every component also checks for new events on a short interval.
