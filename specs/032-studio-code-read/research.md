# Research

- **Decision**: Reuse `Repositories.prepare` with the service's base branch and `from-scratch`. **Rationale**: The adapter fetches the base and checks out its fetched commit with Git metadata separate; no publishing call is needed. **Alternative**: a second port method duplicates the established preparation path.
- **Decision**: Separate read access from the existing writable `code` request. **Rationale**: An artifact round still returns files and must never reach publication. **Alternative**: overload the branch request, which makes a safety boundary less explicit.

Evidence: inspected `apps/runner/src/adapters/git-repositories.ts`, `src/domain/code.ts`, `src/app/run-step.ts`, `apps/studio/src/domain/round.ts` and the shared request schemas. This is code inspection, not an executed prototype.
