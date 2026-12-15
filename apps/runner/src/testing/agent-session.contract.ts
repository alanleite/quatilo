import { describe, expect, test } from "bun:test";
import { isFinished, type Snapshot } from "../domain/finished.ts";
import type { Connection } from "../domain/observed.ts";
import type { AgentSession } from "../ports.ts";

export type AgentSessionHarness = Readonly<{
  session: AgentSession;
  connection: Connection;
  model: string;
  /** New ids for sessions and messages, in OpenCode's formats. */
  ids: () => Readonly<{ sessionId: string; messageId: string }>;
  /** A skill whose session starts these subagents, each its own child session. */
  subagents: Readonly<{
    skill: string;
    children: readonly Readonly<{ agent: string; model: string }>[];
  }>;
  /** A skill whose session asks for a permission the server must ask about. */
  permissionSkill: string;
  /** A skill whose session asks the person a question. */
  questionSkill: string;
  /** A skill of the workspace that starts no subagent and asks nothing. */
  plainSkill: string;
  /** A model whose provider refuses its credential, free (spec 018). */
  refusedModel: string;
  /** A model its provider rejects as a bad request, free (spec 018). */
  rejectedModel: string;
  /** Ends this harness's server. */
  close: () => Promise<void>;
}>;

const poll = async (
  check: () => Promise<Snapshot>,
  until: (s: Snapshot) => boolean,
  timeoutMs: number,
): Promise<Snapshot> => {
  const deadline = Date.now() + timeoutMs;
  let last = await check();
  while (!until(last) && Date.now() < deadline) {
    await Bun.sleep(250);
    last = await check();
  }
  return last;
};

/** The run's end as the Runner sees it: two finished snapshots one second apart. */
const finishedTwice = async (
  check: () => Promise<Snapshot>,
  timeoutMs: number,
): Promise<Readonly<{ finished: boolean; last: Snapshot }>> => {
  const deadline = Date.now() + timeoutMs;
  let previous = false;
  for (;;) {
    const last = await check();
    const finished = isFinished(last);
    if (finished && previous) return { finished: true, last };
    if (Date.now() > deadline) return { finished: false, last };
    previous = finished;
    await Bun.sleep(finished ? 1000 : 250);
  }
};

const startRun = async (h: AgentSessionHarness, skill: string) => {
  const { sessionId, messageId } = h.ids();
  expect(
    await h.session.create(h.connection, { sessionId, model: h.model }),
  ).toBe("created");
  expect(
    await h.session.send(h.connection, {
      sessionId,
      messageId,
      instructions: "Follow the skill exactly.",
      skill,
    }),
  ).toEqual({ kind: "sent" });
  return sessionId;
};

const byAgent = (
  list: readonly Readonly<{ agent: string | null; model: string | null }>[],
) =>
  list
    .map((c) => ({ agent: c.agent, model: c.model }))
    .toSorted((a, b) => (a.agent ?? "").localeCompare(b.agent ?? ""));

export const readinessWaitMs = 30_000;
export const sessionContractTimeout = (timeoutMs: number) =>
  timeoutMs + readinessWaitMs + 30_000;

export function agentSessionSuite(
  name: string,
  setup: () => Promise<AgentSessionHarness>,
  timeoutMs = 120_000,
) {
  describe(`agent session contract: ${name}`, () => {
    test(
      "a sent instruction arrives once and the session finishes with usage",
      async () => {
        const h = await setup();
        try {
          const deadline = Date.now() + readinessWaitMs;
          let ready = await h.session.ready(h.connection);
          while (!ready && Date.now() < deadline) {
            await Bun.sleep(250);
            ready = await h.session.ready(h.connection);
          }
          expect(ready).toBe(true);
          const { sessionId, messageId } = h.ids();
          expect(
            await h.session.create(h.connection, { sessionId, model: h.model }),
          ).toBe("created");
          expect(
            await h.session.create(h.connection, { sessionId, model: h.model }),
          ).toBe("created");
          expect(
            await h.session.arrival(h.connection, sessionId, messageId),
          ).toBe("not-arrived");
          const input = {
            sessionId,
            messageId,
            instructions: "Follow the skill exactly.",
            skill: "write-output",
          };
          expect(await h.session.send(h.connection, input)).toEqual({
            kind: "sent",
          });
          expect(await h.session.send(h.connection, input)).toEqual({
            kind: "sent",
          });
          expect(
            await h.session.arrival(h.connection, sessionId, messageId),
          ).toBe("arrived");
          const end = await poll(
            () => h.session.snapshot(h.connection, sessionId, null),
            isFinished,
            timeoutMs,
          );
          expect(isFinished(end)).toBe(true);
          expect(await h.session.runSessions(h.connection, sessionId)).toEqual([
            sessionId,
          ]);
          const record = await h.session.read(h.connection, sessionId);
          expect(record).not.toBe("unreadable");
          if (record === "unreadable") return;
          expect(record.parentId).toBeNull();
          expect(record.model).toBe(h.model);
          const users = (
            record.messages as { type?: string; role?: string }[]
          ).filter((m) => m.type === "user" || m.role === "user");
          expect(users.length).toBe(1);
          expect(record.usage?.inputTokens).toBeGreaterThan(0);
          expect(record.usage?.outputTokens).toBeGreaterThan(0);
          expect(record.failed).toBe(false);
          expect(record.answersWithoutTokens).toBe(0);
        } finally {
          await h.close();
        }
      },
      sessionContractTimeout(timeoutMs),
    );

    test(
      "stopping a working session makes it idle",
      async () => {
        const h = await setup();
        try {
          const { sessionId, messageId } = h.ids();
          await h.session.create(h.connection, { sessionId, model: h.model });
          await h.session.send(h.connection, {
            sessionId,
            messageId,
            instructions: "Follow the skill exactly.",
            skill: "wait",
          });
          const busy = await poll(
            () => h.session.snapshot(h.connection, sessionId, null),
            (s) => s.complete && s.sessions.some((v) => v.state === "busy"),
            timeoutMs,
          );
          expect(
            busy.complete && busy.sessions.some((v) => v.state === "busy"),
          ).toBe(true);
          expect(await h.session.stopAll(h.connection, sessionId)).toBe(
            "stopped",
          );
          const idle = await poll(
            () => h.session.snapshot(h.connection, sessionId, null),
            (s) => s.complete && s.sessions.every((v) => v.state === "idle"),
            30_000,
          );
          expect(
            idle.complete && idle.sessions.every((v) => v.state === "idle"),
          ).toBe(true);
          expect(await h.session.read(h.connection, sessionId)).not.toBe(
            "unreadable",
          );
        } finally {
          await h.close();
        }
      },
      timeoutMs + 60_000,
    );

    test(
      "child sessions are found by their parent and the run finishes",
      async () => {
        const h = await setup();
        try {
          const mainId = await startRun(h, h.subagents.skill);
          const end = await finishedTwice(
            () => h.session.snapshot(h.connection, mainId, null),
            2 * timeoutMs,
          );
          expect(end.finished).toBe(true);
          const ids = await h.session.runSessions(h.connection, mainId);
          expect(ids).not.toBe("unknown");
          if (ids === "unknown") return;
          expect(ids[0]).toBe(mainId);
          expect(ids.length).toBe(1 + h.subagents.children.length);
          const snap = end.last;
          if (!snap.complete) return;
          const children = snap.sessions.filter((s) => s.parentId === mainId);
          expect(children.map((s) => s.id).toSorted()).toEqual(
            ids.slice(1).toSorted(),
          );
          const records = await Promise.all(
            children.map((s) => h.session.read(h.connection, s.id)),
          );
          const read = records.filter((r) => r !== "unreadable");
          expect(read.length).toBe(children.length);
          expect(read.every((r) => r.parentId === mainId)).toBe(true);
          expect(byAgent(read)).toEqual(byAgent(h.subagents.children));
        } finally {
          await h.close();
        }
      },
      2 * timeoutMs + 60_000,
    );

    for (const [kind, skillOf] of [
      ["permission", (h: AgentSessionHarness) => h.permissionSkill],
      ["question", (h: AgentSessionHarness) => h.questionSkill],
    ] as const)
      test(
        `a ${kind} request is refused and the run finishes with nothing pending`,
        async () => {
          const h = await setup();
          try {
            const mainId = await startRun(h, skillOf(h));
            const asked = await poll(
              () => h.session.snapshot(h.connection, mainId, null),
              (s) => s.complete && s.pending.length > 0,
              timeoutMs,
            );
            expect(asked.complete && asked.pending.length).toBe(1);
            const request = asked.complete ? asked.pending[0] : undefined;
            expect(request?.kind).toBe(kind);
            if (!request || !asked.complete) return;
            expect(asked.sessions.map((s) => s.id)).toContain(
              request.sessionId,
            );
            expect(isFinished(asked)).toBe(false);
            expect(await h.session.refuse(h.connection, request)).toBe(
              "refused",
            );
            const end = await finishedTwice(
              () => h.session.snapshot(h.connection, mainId, null),
              timeoutMs,
            );
            expect(end.finished).toBe(true);
            expect(end.last.complete && end.last.pending.length).toBe(0);
          } finally {
            await h.close();
          }
        },
        2 * timeoutMs + 60_000,
      );

    test(
      "a refused credential reads as provider.auth on a failed main session (spec 018)",
      async () => {
        const h = await setup();
        try {
          const { sessionId, messageId } = h.ids();
          expect(
            await h.session.create(h.connection, {
              sessionId,
              model: h.refusedModel,
            }),
          ).toBe("created");
          await h.session.send(h.connection, {
            sessionId,
            messageId,
            instructions: "Say done.",
            skill: h.plainSkill,
          });
          const failed = await poll(
            () => h.session.snapshot(h.connection, sessionId, null),
            (s) => s.complete && s.mainError && s.mainProblem !== null,
            timeoutMs,
          );
          expect(failed.complete && failed.mainError).toBe(true);
          expect(failed.complete && failed.mainProblem).toMatchObject({
            error: { type: "provider.auth", status: 401 },
            waiting: false,
          });
        } finally {
          await h.close();
        }
      },
      timeoutMs + 60_000,
    );

    test(
      "after a switch and a resume, only what follows the resume message counts (spec 018)",
      async () => {
        const h = await setup();
        try {
          const { sessionId, messageId } = h.ids();
          await h.session.create(h.connection, {
            sessionId,
            model: h.refusedModel,
          });
          await h.session.send(h.connection, {
            sessionId,
            messageId,
            instructions: "Say done.",
            skill: h.plainSkill,
          });
          await poll(
            () => h.session.snapshot(h.connection, sessionId, null),
            (s) => s.complete && s.mainProblem !== null,
            timeoutMs,
          );
          expect(
            await h.session.switchModel(h.connection, sessionId, {
              model: h.rejectedModel,
            }),
          ).toBe("switched");
          const resume = h.ids().messageId;
          expect(
            await h.session.resume(h.connection, {
              sessionId,
              messageId: resume,
              text: "Continue.",
            }),
          ).toEqual({ kind: "sent" });
          const seen: string[] = [];
          const last = await poll(
            async () => {
              const s = await h.session.snapshot(
                h.connection,
                sessionId,
                resume,
              );
              if (s.complete && s.mainProblem !== null)
                seen.push(s.mainProblem.error.type);
              return s;
            },
            (s) =>
              s.complete &&
              s.mainProblem?.error.type === "provider.invalid-request",
            timeoutMs,
          );
          // The primary's refusal, before the resume message, is never read.
          expect(seen).not.toContain("provider.auth");
          expect(last.complete && last.mainError).toBe(true);
          expect(await h.session.arrival(h.connection, sessionId, resume)).toBe(
            "arrived",
          );
        } finally {
          await h.close();
        }
      },
      timeoutMs + 60_000,
    );

    test("an unknown session's interrupt and switch fail", async () => {
      const h = await setup();
      try {
        const { sessionId } = h.ids();
        expect(await h.session.interrupt(h.connection, sessionId)).toBe(
          "failed",
        );
        expect(
          await h.session.switchModel(h.connection, sessionId, {
            model: h.model,
          }),
        ).toBe("failed");
      } finally {
        await h.close();
      }
    }, 60_000);

    test("an unknown session is unreadable and its snapshot incomplete", async () => {
      const h = await setup();
      try {
        const { sessionId } = h.ids();
        expect(await h.session.read(h.connection, sessionId)).toBe(
          "unreadable",
        );
        expect(await h.session.snapshot(h.connection, sessionId, null)).toEqual(
          {
            complete: false,
          },
        );
        expect(await h.session.runSessions(h.connection, sessionId)).toBe(
          "unknown",
        );
      } finally {
        await h.close();
      }
    }, 60_000);

    test("a wrong password is refused", async () => {
      const h = await setup();
      try {
        const wrong = { ...h.connection, password: "not-the-password-0000" };
        expect(await h.session.ready(wrong)).toBe(false);
        expect(
          await h.session.create(wrong, { ...h.ids(), model: h.model }),
        ).toBe("failed");
      } finally {
        await h.close();
      }
    }, 60_000);
  });
}
