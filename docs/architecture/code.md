---
pageClass: entries-page
---

# Code structure

Every module, that is every app in `apps/*` and every package in `packages/*`, has the same shape: pure decisions in a domain at the center, and PostgreSQL, the disk, Docker, Git, HTTP, the clock, randomness, AI and workspace scripts at the edges, behind ports. Bun calls these modules workspaces; this page does not, to keep the word for the company's [workspace](/product/workspace). The reasons are in [Decisions](/architecture/decisions). [How we work](https://github.com/alanleite/quatilo/blob/main/docs/contributing/how-we-work.md#checks) lists the checks that verify these rules.

## Layers

**Domain**\
Pure decisions and their types, in `src/domain/`. A decision takes data, including the time, identifiers and random values it needs, and returns the new state and a description of the effects. It never changes its input: no assignment to a property, no `delete`, no reassigned parameter and no mutating method such as `push` or `sort`; it builds new values with spread, `toSorted` or `new Map(entries)`. Its types are `readonly`. It imports only other domain files and the pure libraries `zod` and `@quatilo/contracts`.

**Application**\
Use cases, in `src/app/`. A use case reads what it needs through ports, calls the domain and performs the effects the domain returned, through ports. It imports the domain, other use cases, the port types and the same pure libraries, never an adapter: everything it touches arrives as a parameter.

**Neither reaches the outside world**\
The domain and the application never use the clock or randomness (`Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto`, `performance`), the process or the runtime (`process`, `Bun`, `globalThis`, `import.meta`), the network (`fetch`), timers, `console`, `require` or a dynamic `import()`. Whatever they need from outside arrives through a port or as data.

**Adapters**\
Real implementations of ports, in `src/adapters/`: SQL on PostgreSQL, the disk, Docker, Git, HTTP, the clock, randomness, AI through OpenCode and the running of workspace scripts. An adapter may use any library its module declares, and imports the port types and the domain, never the application, the fakes or the composition point.

**Composition**\
`src/main.ts` builds the adapters and passes them to the use cases. It is the only place where real adapters and use cases meet. Every app has one; a package has one only when it ships a command line, such as the schema export of `packages/contracts`.

An arrow points from a layer to the layer it imports:

```mermaid
flowchart TB
  main["Composition<br/>src/main.ts"]
  app["Application<br/>src/app/"]
  adapters["Adapters<br/>src/adapters/"]
  testing["Fakes and contract suites<br/>src/testing/"]
  ports["Ports<br/>src/ports.ts"]
  domain["Domain<br/>src/domain/"]
  main --> app
  main --> adapters
  app --> ports
  adapters --> ports
  testing --> ports
  app --> domain
  adapters --> domain
  testing --> domain
  ports --> domain
```

## Folders

```text
<module>/
  package.json  tsconfig.json  AGENTS.md
  src/
    domain/      pure decisions and their types (subfolders allowed)
    app/         use cases that call the domain and perform its effects through ports
    adapters/    real implementations of ports
    testing/     in-memory fakes and port contract suites
    ports.ts     port types only
    main.ts      composition point (apps, and packages with a command line)
    index.ts     public entry (packages only)
  test/              fast tests
  test/integration/  adapter tests against real infrastructure
  sql/, schemas/     data folders, when needed
```

**Only what is needed**\
A folder exists only when the module needs it. A module with no infrastructure has no `src/adapters/` and no `test/integration/`.

**`src/ports.ts`**\
Types only: each exported type is one port. It imports types from the domain and compiles to nothing.

**`src/testing/`**\
The in-memory fake and the contract suite of each port. It imports the port types, the domain and `bun:test`, never an adapter or a use case.

**`src/index.ts`**\
The public entry of a package, which other modules import by the package's name. It exports from the domain, the application, the ports and the adapters, never from `src/testing/` or `main.ts`. Apps have none.

**`test/`**\
Fast tests of the domain, the use cases and the fakes. They import anything in `src/` except adapters and `main.ts`, and no library that reaches infrastructure, such as `postgres`, `node:child_process`, `node:net`, `node:http`, `node:https` or `bun:sqlite`.

**`test/integration/`**\
The contract suites of the ports against the real adapters, on real infrastructure. Only adapters are tested here. These tests may import the repository's tooling in `scripts/`, such as the database setup, by relative path; no other code leaves its module that way.

**Data folders**\
Files that are not code, such as the baseline SQL of a package's tables in `sql/`, later migrations owned by that package, or the JSON Schemas exported by `packages/contracts` in `schemas/`.

## Dependencies

**Inside a module**\
Imports follow the layers, by relative path:

- `src/domain/` imports only `src/domain/`.
- `src/ports.ts` imports only types from `src/domain/`.
- `src/app/` imports `src/domain/`, `src/app/` and `src/ports.ts`.
- `src/adapters/` imports `src/adapters/`, `src/ports.ts` and `src/domain/`.
- `src/testing/` imports `src/testing/`, `src/ports.ts` and `src/domain/`.
- `src/main.ts` imports anything in its own `src/` except `src/testing/`.
- Nothing in `src/` imports `test/` or reaches outside `src/` by a relative path.

**Between modules**\
A module imports another only by its package name, such as `@quatilo/contracts`, never by a relative path out of the module, and declares every library it imports in its `package.json`. Nothing imports an app: Studio, the Orchestrator and the Runner talk only through events, as [Communication](/architecture/communication) describes. Packages are small and hold only what crosses components, such as the event contracts.

**Package entries**\
A package's `exports` maps `.` to `./src/index.ts` and, when other modules use its fakes or contract suites, `./testing` to `./src/testing/index.ts`. Apps declare no exports.

## Ports and adapters

**Port**\
What the application needs from the outside world, as a record of functions, such as loading and saving tickets. Each port has a real adapter, an in-memory fake and one contract suite that both pass.

**Contract suite**\
A function that takes a factory of the port and defines the tests every implementation must pass. Run on the fake, it is a fast test; run on the adapter, it is the adapter's integration test. Because both pass the same suite, a fast test that uses the fake can trust it to behave like the adapter.

**Naming**\
Files are named after the port's type in kebab case. For a port `SchemaFiles`:

- `src/testing/schema-files.fake.ts`: the in-memory fake, created by a function.
- `src/testing/schema-files.contract.ts`: the contract suite.
- `test/schema-files.contract.test.ts`: the suite run on the fake.
- `test/integration/schema-files.contract.test.ts`: the suite run on the real adapter from `src/adapters/`.

## Tests

**Domain**\
Fast tests in `test/` call a decision with data and compare the state and effects it returns.

**Application**\
Fast tests in `test/` run a use case with the fakes and check what the fakes hold and received afterwards.

**Ports and adapters**\
Each port's contract suite runs on the fake in `test/` and on the real adapter in `test/integration/`, against real PostgreSQL, a real container or the real disk. We test our SQL and our adapters, never that PostgreSQL works.

## Functions, not classes

**No classes**\
No `class`, inheritance, `this`, `instanceof`, decorators or dependency injection containers in any of the repository's code, tooling included. A port is created by a function that returns a record of functions, and every dependency arrives as a parameter.

**Errors as values**\
An expected failure, such as a refused event, is a value the function returns: a plain object created by a function and recognized by a type guard. `throw new Error(message)` is only for defects: a broken invariant, a malformed definition at startup or a bad command-line argument.

**Example**\
A made-up ticket, from the port to the composition point:

```ts
// src/ports.ts: each port is a record of functions
import type { Ticket } from "./domain/ticket.ts";

export type Tickets = {
  readonly load: (id: string) => Promise<Ticket | undefined>;
  readonly save: (ticket: Ticket) => Promise<void>;
};
export type Clock = { readonly now: () => string };
export type Notices = { readonly send: (text: string) => Promise<void> };
```

```ts
// src/domain/ticket.ts: a decision returns the new state and its effects
export type Ticket = {
  readonly id: string;
  readonly title: string;
  readonly closedAt?: string;
};
export type Effect = { readonly kind: "notify"; readonly text: string };
export type Refusal = { readonly kind: "refusal"; readonly reason: string };

export const refusal = (reason: string): Refusal => ({ kind: "refusal", reason });

export const isRefusal = (value: unknown): value is Refusal =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "refusal";

export function close(
  ticket: Ticket,
  now: string,
): { readonly ticket: Ticket; readonly effects: readonly Effect[] } | Refusal {
  if (ticket.closedAt) return refusal("already closed");
  return {
    ticket: { ...ticket, closedAt: now },
    effects: [{ kind: "notify", text: `${ticket.title} closed` }],
  };
}
```

```ts
// src/app/close-ticket.ts: the use case performs the effects through ports
import { close, isRefusal, refusal, type Refusal } from "../domain/ticket.ts";
import type { Clock, Notices, Tickets } from "../ports.ts";

export const closeTicket =
  (ports: { readonly tickets: Tickets; readonly clock: Clock; readonly notices: Notices }) =>
  async (id: string): Promise<Refusal | undefined> => {
    const ticket = await ports.tickets.load(id);
    if (!ticket) return refusal("unknown ticket");
    const result = close(ticket, ports.clock.now());
    if (isRefusal(result)) return result;
    await ports.tickets.save(result.ticket);
    for (const effect of result.effects) await ports.notices.send(effect.text);
    return undefined;
  };
```

```ts
// src/main.ts: the composition point builds the adapters
const run = closeTicket({
  tickets: createPostgresTickets(sql),
  clock: createSystemClock(),
  notices: createConsoleNotices(),
});
```

```ts
// src/testing/tickets.contract.ts: one suite for the fake and the adapter
import { expect, test } from "bun:test";
import type { Tickets } from "../ports.ts";

export function ticketsContract(create: () => Promise<Tickets>) {
  test("a saved ticket loads back", async () => {
    const tickets = await create();
    await tickets.save({ id: "t1", title: "Fix the build" });
    expect(await tickets.load("t1")).toEqual({ id: "t1", title: "Fix the build" });
  });
}

// test/tickets.contract.test.ts runs it on the fake:
//   ticketsContract(async () => createFakeTickets());
// test/integration/tickets.contract.test.ts runs it on the real adapter:
//   ticketsContract(async () => createPostgresTickets(await freshSql()));
```

## Repository tooling

**Outside the layout**\
`scripts/` and `.opencode/pstack` hold the repository's tooling, not a component or a package: they follow no layer layout, and only the rules of [Functions, not classes](#functions-not-classes) apply there.
