import { expect, test } from "bun:test";
import { createOpenCodeSession } from "../../src/adapters/opencode-session.ts";

test("a full recent window is ordered against the resume before a provider error counts", async () => {
  const old = [
    ...Array.from({ length: 9 }, (_, i) => ({ id: `old-${i}`, type: "user" })),
    {
      id: "old-failure",
      type: "idle",
      outcome: "failed",
      error: { type: "provider.auth", message: "old error" },
    },
  ];
  let history: object[] = old;
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path === "/api/session/main")
        return Response.json({ data: { id: "main", outcome: "failed" } });
      if (path === "/api/session") return Response.json({ data: [] });
      if (path === "/api/session/active") return Response.json({ data: {} });
      if (
        path === "/api/experimental/job" ||
        path === "/api/permission/request" ||
        path === "/api/form"
      )
        return Response.json({ data: [] });
      if (path === "/api/session/main/inbox")
        return Response.json({ data: [{ id: "resume" }] });
      if (path === "/api/session/main/message") {
        if (url.searchParams.get("order") === "desc")
          return Response.json({ data: [...history].reverse().slice(0, 10) });
        const start = Number(url.searchParams.get("cursor") ?? 0);
        const data = history.slice(start, start + 200);
        return Response.json({
          data,
          cursor: {
            next: start + 200 < history.length ? String(start + 200) : null,
          },
        });
      }
      return new Response(null, { status: 404 });
    },
  });
  try {
    const session = createOpenCodeSession();
    const connection = { endpoint: server.url.origin, password: "test" };
    const pending = await session.snapshot(connection, "main", "resume");
    expect(pending).toMatchObject({
      complete: true,
      mainError: false,
      mainProblem: null,
      sessions: [{ id: "main", state: "busy" }],
    });

    history = [
      ...old,
      { id: "resume", type: "synthetic" },
      ...Array.from({ length: 210 }, (_, i) => ({
        id: `new-${i}`,
        type: "assistant",
      })),
      {
        id: "new-failure",
        type: "idle",
        outcome: "failed",
        error: { type: "provider.quota", message: "new error" },
      },
    ];
    const failed = await session.snapshot(connection, "main", "resume");
    expect(failed).toMatchObject({
      complete: true,
      mainError: true,
      mainProblem: { error: { type: "provider.quota" } },
    });
  } finally {
    server.stop(true);
  }
});
