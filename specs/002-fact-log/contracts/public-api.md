# Public API: `@quatilo/fact-log`

The package has two entry points: `@quatilo/fact-log` (`src/index.ts`) for components, and `@quatilo/fact-log/testing` (`src/testing/index.ts`) for their tests. Types come from postgres.js (`Sql`, `TransactionSql`) and from `@quatilo/contracts` (`CurrentEvent`, `Refusal`, `ValidationResult`). The code follows `docs/architecture/code.md` (research R13): no classes, and expected failures are values.

## Composing

The package has no composition point of its own: a component composes it in its own `src/main.ts`, with its own pool.

```ts
const store = postgresFactStore(sql);
const written = await sql.begin((tx) => writeFacts(store, tx, events));
const reader = createReader(store, systemClock, { name, handle });
```

```ts
function writeFacts<Tx>(store: FactStore<Tx>, tx: Tx, events: readonly unknown[]): Promise<readonly Appended[] | FactWriteRefused>
function createReader<Tx, E = CurrentEvent>(store: FactStore<Tx>, clock: Clock, options: ReaderOptions<E, Tx>): Reader
function postgresFactStore(sql: Sql): FactStore<TransactionSql>
const systemClock: Clock
type Appended = Readonly<{ id: string; order: number }>
```

## Writing

- Must be called inside a transaction the caller holds (`sql.begin`, or the store's `transaction`); the facts commit or roll back with the caller's other changes (FR-008).
- Decides the whole list before anything is stored: the contract's `validateEventForWrite`, the type must be a fact, and no two events of the call share an id (FR-009).
- A refused call stores none of its facts and returns a `FactWriteRefused` value; nothing is thrown for it.
  - The caller decides on the rest of its transaction: keep it and commit, or roll it back.
  - A refusal decided before the store leaves the transaction untouched.
  - An id the store already holds (`duplicate`) fails the one insert statement, so PostgreSQL leaves the transaction unable to commit.
- Inserts all events in one statement; the database takes the write lock first (FR-010). The store's `append` sends one notification on `quatilo_facts` (FR-011).
- Returns each id, as the caller wrote it, with its order number, in the order of `events`.
- An empty list does nothing and returns an empty list.

## Reading

```ts
type ReaderOptions<E, Tx> = Readonly<{
  name: string;
  handle: (fact: E, tx: Tx) => Promise<void>;
  pollIntervalMs?: number; // default 1000
  validate?: (input: unknown) => ValidationResult<E>; // default readEvent
}>

type Reader = Readonly<{
  run: () => Promise<ReaderStopped | undefined>;
  stop: () => Promise<void>;
}>
```

- `name` must be a non-empty string; an empty one is a defect and throws when the reader is created.
- `run()` handles facts after the reader's stored position, one per transaction, in increasing order. Calling `run()` twice on one reader throws.
  - After `stop()`, it resolves with `undefined` once the current transaction ended.
  - When a stored fact is refused (FR-015), or `handle` throws something other than a lost connection (FR-016), it resolves with a `ReaderStopped` value. The position stays before that fact.
- `handle` receives the fact validated and converted to the current version, and the transaction in which the reader stores its new position. Everything the handler does through `tx` commits together with the position (FR-014).
- On a lost connection, the reader waits `pollIntervalMs` and continues from its stored position (clarification 4, research R10); a lost first `listen` is retried the same way.
- Between facts, the reader waits for a notification on `quatilo_facts` or for `pollIntervalMs` (FR-017).
- `validate` exists so tests can prove conversion with a type that has older versions (research R9). Components use the default.

## Expected failures

Plain values, made by functions and recognized by type guards:

```ts
type FactWriteRefused = Readonly<{
  kind: "fact-write-refused";
  refusal: Refusal | { category: "not-a-fact" | "duplicate"; id: string; type: string };
}>
type ReaderStopped = Readonly<{
  kind: "reader-stopped";
  reason: "refused" | "handler-failed";
  reader: string;
  fact: { order: number; id?: string; type?: string; version?: number };
  refusal?: Refusal; // when reason is "refused"
  cause?: unknown; // the handler's error, when reason is "handler-failed"
}>
function isFactWriteRefused(value: unknown): value is FactWriteRefused
function isReaderStopped(value: unknown): value is ReaderStopped
```

## Ports

Types only, in `src/ports.ts`:

```ts
type FactStore<Tx> = Readonly<{
  transaction: <T>(work: (tx: Tx) => Promise<{ commit: boolean; result: T }>) => Promise<T>;
  append: (tx: Tx, facts: readonly WrittenFact[]) => Promise<
    { ok: true; appended: readonly Appended[] } | { ok: false; duplicateId: string }
  >;
  lockPosition: (tx: Tx, reader: string) => Promise<number>;
  nextFact: (tx: Tx, after: number) => Promise<StoredFact | null>;
  movePosition: (tx: Tx, reader: string, order: number) => Promise<void>;
  isAlive: (tx: Tx) => Promise<boolean>;
  isConnectionLost: (error: unknown) => boolean;
  listen: (onWake: () => void) => Promise<() => Promise<void>>;
}>

type Clock = Readonly<{ sleep: (ms: number, cancel: AbortSignal) => Promise<void> }>
```

- `transaction` commits when the work answers `commit: true` and rolls back when it answers `commit: false`. Rolling back is a value, not an exception.
- A thrown error (a defect, or a lost connection the library throws) rolls back and is rethrown.
- The promises each function keeps are the cases of the contract suites below; a new adapter passes them before it is used.

## Testing entry point

`@quatilo/fact-log/testing` exports:

- `createFakeFactStore()` (`fact-store.fake.ts`): a `FactStore<FakeTx>` with helpers to record a handler's work, insert a raw fact, lose a connection, fail the next `listen` and wake listeners.
- `createFakeClock()` (`clock.fake.ts`), with `advance`, `requested` and `sleeping`.
- The contract suites `factStoreSuite(name, setup, teardown?)` (`fact-store.contract.ts`) and `clockSuite(name, setup)` (`clock.contract.ts`).
- The fixtures `planApproved` and `sessionRun`.

## Repository tooling (not exported by the package)

The fact log's SQL is `packages/fact-log/sql/schema.sql`. Recreating the database is repository tooling, because it applies the SQL of every package (research R11).

```ts
// scripts/database.ts
function databaseUrl(env?: Record<string, string | undefined>): string
function describeTarget(url: string): string // host:port/database, without user or password

// scripts/db-recreate.ts
const schemaFiles: readonly string[] // in the order they are applied
function checkSchemaFiles(root?: string, files?: readonly string[]): string[] // problems: unlisted or missing files
function recreateDatabase(sql: Sql, root?: string, files?: readonly string[]): Promise<void>
```

- `databaseUrl` returns `env.DATABASE_URL` (default `process.env`) and throws `DATABASE_URL is not set; copy .env.example to .env or export it` when it is missing or empty.
- `schemaFiles` today is `["packages/fact-log/sql/schema.sql"]`. A package that adds SQL appends its file after the files it depends on.
- `checkSchemaFiles` compares `schemaFiles` with every `.sql` file under `apps/*/sql/` and `packages/*/sql/`.
- `root` defaults to the repository and `files` to `schemaFiles`; tests pass a temporary root and order.
- `recreateDatabase` drops the `quatilo` schema and everything in it, creates it again and applies each file in order, in one transaction; a failing file rolls back everything and the error names the file (FR-019).

## Command

```text
bun run db:recreate
```

Runs `scripts/db-recreate.ts` with `DATABASE_URL`.

| Situation | Exit code | Output |
|-----------|-----------|--------|
| Recreated | 0 | `Recreated the quatilo schema at <host>:<port>/<database>` |
| A package's SQL file is not in `schemaFiles`, or a listed file is missing | 1 | `Schema files out of order: <problem per file>`, before connecting |
| No `DATABASE_URL` | 1 | `DATABASE_URL is not set; copy .env.example to .env or export it` |
| Database unreachable within 5 s, or a file fails (the message names it) | 1 | `Cannot recreate the database at <host>:<port>/<database>: <error message>` |

The password in `DATABASE_URL` is never printed.
