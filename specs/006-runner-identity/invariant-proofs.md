# Critical invariant proofs

Each behavior was broken in the working tree, its tests run against the development PostgreSQL and Docker on 2026-12-08, and the change restored with `git checkout`. The failing tests are listed as Bun printed them; `(unnamed)` is the leak check of `integrationFile`, which also fails when the broken cleanup removes or leaves the wrong containers.

## CI-001: cleanup's scope (FR-010)

Broken: `leftoverLabels` without the command label, so containers `run-step` started also match.

```text
(fail) removes only the containers and folders an earlier serve of this name left (CI-001)
(fail) only the leftovers of an earlier serve of this name are removed; another name, run-step and an old container are untouched (SC-003, CI-001)
(fail) (unnamed)
 4 pass
 3 fail
```

Broken: `isLeftoverMarker` accepts a marker of any name.

```text
(fail) run folders contract: fake > leftovers are the folders an earlier process of the same name and command created, and only those can be removed as leftovers (spec 006, CI-001)
(fail) removes only the containers and folders an earlier serve of this name left (CI-001)
(fail) only the leftovers of an earlier serve of this name are removed; another name, run-step and an old container are untouched (SC-003, CI-001)
(fail) (unnamed)
 19 pass
 4 fail
```

## CI-002: the claimer is stored with the claim and never changes (FR-005, FR-006)

Broken: `decideClaim` writes the new claimer on the expired attempt's row and names the new claimer as the expired attempt's.

```text
(fail) a lease that runs out on Chronos is recorded by Bahamut, which names Chronos as the holder, and a given-up item lists each attempt's holder (SC-002, CI-003)
(fail) decideClaim > the expired attempt keeps who claimed it and names them; only the new attempt has the new claimer (CI-002)
(fail) decideClaim > an attempt claimed before claimers were recorded expires with no claimer
(fail) decideClaim > an expired lease on the last attempt gives the item up and claims nothing
 19 pass
 4 fail
```

Broken: the PostgreSQL work store updates `claimed_by` when a saved attempt already exists.

```text
(fail) work store contract: PostgreSQL > a saved change records every attempt with its claim time, lease, end, ending and claimer, which a later save never changes (CI-002)
 7 pass
 1 fail
```

## CI-003: the holder of an ended attempt (FR-008)

Broken: the PostgreSQL work source names itself, the recorder, as the holder of a lease-expired attempt.

```text
(fail) a lease that runs out on Chronos is recorded by Bahamut, which names Chronos as the holder, and a given-up item lists each attempt's holder (SC-002, CI-003)
 1 pass
 1 fail
```

After each, `git checkout` restored the file and `git status` showed only the intended changes.
