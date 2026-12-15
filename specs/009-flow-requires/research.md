# Research: A flow requires other flows

## R1. The key and what meets it

- **Decision**: `requires`, a list of flow ids, optional, empty by default. A requirement is met on an artifact by any finished flow run whose copy has that id, whatever its version (confirmed by the maintainer). A flow runs at most once on an artifact: a second start of the same id is refused with `flow-already-ran` (decided by the maintainer).
- **Rationale**: "change requires idea" reads as the maintainer said it; a flow's version is how its file evolves, not a different flow, so an `idea` finished under version 1 is still an idea. Running a flow again would replace its final result, which the maintainer leaves for later. A flow run is only going or finished, so the refusal needs no case for a failed or abandoned run.
- **Alternatives considered**: `after` or `dependsOn` (less plain); requiring a version (out of scope); allowing a second run (today's behaviour, which the maintainer changed).

## R2. One decision for the start and the read

- **Decision**: a pure `startRefusal(flow, artifact | null): Refusal | null` in `src/domain/requires.ts`. `startFlowRun` returns its refusal; the artifact's `startable` list maps every valid flow through it.
- **Rationale**: the web app offers what Studio accepts only if both come from the same function; SC-003 checks it through the API.
- **Alternatives considered**: computing startability in the web app from `requires` and the flow runs (duplicates Studio's rule in a client, against "the server decides").

## R3. Validation across the folder

- **Decision**: `parseFlow` checks `requires` per file (safe names, none repeated). `loadFlows` then, on the flows that parsed and are not duplicated: (1) refuses every flow on a cycle, found by walking the requirement graph from each flow and seeing whether it reaches itself, with the cycle's path in the problem; (2) repeats until stable: a flow requiring an id that is not a loaded flow is refused, saying whether no valid flow has the id or the flow with it is refused.
- **Rationale**: after this, every loaded flow's requirements are loaded flows, so a flow that can never start is never offered. Cycles are found before cascading so each flow on one says it is on a cycle, not only that it requires a refused flow.
- **Alternatives considered**: checking against every file's id, refused ones included (a refused flow can never start, so the requirement could never be met); refusing only the first flow found on a cycle (arbitrary).

## R4. Where the artifact's information lives

- **Decision**: `flows` on every artifact (`GET /artifacts` and `GET /artifacts/{id}`), derived from its flow runs: one entry per flow id in the order it first ran, with the latest run's name and whether any run finished. `startable` only on `GET /artifacts/{id}`; when the flows cannot be read (an invalid catalog) it is empty, and `GET /flows` answers the refusal as before.
- **Rationale**: the list stays a read of the database; the one artifact's page is where a person starts a flow on it.
- **Alternatives considered**: a stored tag per artifact (a second source of truth for what the flow runs already say).

## R5. Flow copies stored before `requires`

- **Decision**: the PostgreSQL store reads a copy without `requires` as `requires: []`.
- **Rationale**: databases that keep data, such as staging, hold copies from before; nothing reads a copy's `requires`, but the type says it is there.
