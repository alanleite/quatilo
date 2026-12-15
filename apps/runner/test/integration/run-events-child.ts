// Run by the RunEvents integration test in its own process: reads events as
// JSON from standard input and emits them through the real adapter, so the
// test reads what standard output really carries.
import { createStdoutRunEvents } from "../../src/adapters/stdout-run-events.ts";
import type { RunEvent } from "../../src/domain/events.ts";

const { events, concurrent } = (await Bun.stdin.json()) as {
  events: RunEvent[];
  concurrent: boolean;
};
const runEvents = createStdoutRunEvents();
if (concurrent) await Promise.all(events.map((e) => runEvents.emit(e)));
else for (const e of events) await runEvents.emit(e);
