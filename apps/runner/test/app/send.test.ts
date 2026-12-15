// Sending the instructions once (FR-018, CI-003, SC-005): a send whose
// arrival is unknown is read back; arrived continues with one send, not
// arrived resends once with the same message id, and unknown is lost.
import { describe, expect, test } from "bun:test";
import type { RunPorts } from "../../src/app/run-step.ts";
import { harness } from "./harness.ts";

describe("runStep: send", () => {
  test("arrival unknown: one send, lost with prompt-unconfirmed", async () => {
    const h = harness({ config: { unreachableGraceSeconds: 10 } });
    h.agent.failNextSend(true, false);
    // Every call through the port counts, also one the unreachable server
    // never receives: a resend on unknown arrival is a second call.
    let calls = 0;
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          send: async (c, input) => {
            calls += 1;
            const sent = await p.agentSession.send(c, input);
            h.agent.unreachable(true);
            return sent;
          },
        },
      }),
    );
    expect(calls).toBe(1);
    expect(h.agent.sends()).toBe(1);
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "lost",
      diagnostic: "prompt-unconfirmed",
      output: null,
    });
    expect(h.eventsOf("run.instructions-sent")).toEqual([]);
    expect(await h.containerGone()).toBe(true);
    expect(h.folders.names()).toEqual([]);
  });

  test("proven arrived: one send, and the run continues", async () => {
    const h = harness();
    h.agent.failNextSend(true, true);
    const end = await h.run();
    expect(h.agent.sends()).toBe(1);
    expect(h.exit(end)).toBe(0);
    expect(h.eventsOf("run.instructions-sent")).toEqual([
      expect.objectContaining({ sends: 1 }),
    ]);
  });

  test("proven not arrived: sent once more with the same message id, two sends", async () => {
    const h = harness();
    h.agent.failNextSend(true, false);
    const ids: string[] = [];
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          send: (c, input) => {
            ids.push(input.messageId);
            return p.agentSession.send(c, input);
          },
        },
      }),
    );
    expect(h.agent.sends()).toBe(2);
    expect(new Set(ids).size).toBe(1);
    expect(h.exit(end)).toBe(0);
    expect(h.eventsOf("run.instructions-sent")).toEqual([
      expect.objectContaining({ sends: 2 }),
    ]);
    const evidence = await h.evidence();
    const messages = evidence.sessions[0]?.messages as { role: string }[];
    expect(messages.filter((m) => m.role === "user")).toHaveLength(1);
  });

  test("a send refused outright proves it did not arrive: sent once more", async () => {
    const h = harness();
    h.agent.failNextSend(false, false);
    const end = await h.run();
    expect(h.agent.sends()).toBe(2);
    expect(h.exit(end)).toBe(0);
  });

  test("never sent a third time: two proven failures end the run with nothing of the step run", async () => {
    const h = harness();
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        agentSession: {
          ...p.agentSession,
          send: async () => ({ kind: "send-failed", arrivalUnknown: false }),
        },
      }),
    );
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "container-failed",
    });
    expect(await h.containerGone()).toBe(true);
  });
});
