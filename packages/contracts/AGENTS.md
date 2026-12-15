# Contracts

- Keep only versioned contracts here, with their converters and their export, and no component's business logic
- Components never call each other; their communication uses PostgreSQL events, not contract-package calls
- Follow `docs/architecture/code.md`: keep the contracts, validation and schema rendering as pure functions in `src/domain`, the export and check use cases in `src/app`, file access in `src/adapters` behind the `SchemaFiles` port in `src/ports.ts`, the command line in `src/main.ts` and the public API in `src/index.ts`
- Put fast tests in `test/` and the contract tests of adapters against the real disk in `test/integration/`
- After changing an event type or its schema, run `bun run contracts:export` and commit the files it writes in `schemas/`; never edit `schemas/` by hand, since `bun run contracts:check` fails when they drift
