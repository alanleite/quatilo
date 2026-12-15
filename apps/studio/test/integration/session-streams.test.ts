import { afterAll, beforeAll, expect, test } from "bun:test";
import { admin, recreate } from "./setup.ts";
import {
  fixtureWorkspace,
  removeFolder,
  startStudio,
} from "./studio-process.ts";

const workspace = fixtureWorkspace();
const sql = admin();
let studio: Awaited<ReturnType<typeof startStudio>>;
let artifact = "";
let password = "a-long-password";
let position = 9000000000;

beforeAll(async () => {
  await recreate();
  studio = await startStudio(workspace);
  await studio.signIn("ana");
  const started = await studio.call("POST", "/flow-runs", "ana", {
    flow: "idea",
  });
  artifact = started.body.artifact as string;
}, 30_000);

afterAll(async () => {
  await studio?.stop();
  removeFolder(workspace);
});

async function token() {
  const response = await fetch(`${studio.base}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "ana", password }),
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { token: string }).token;
}

for (const stream of ["updates", "events/stream"] as const) {
  test(`${stream} disconnect does not end the session`, async () => {
    const current = await token();
    const headers = { authorization: `Bearer ${current}` };
    const controller = new AbortController();
    const path = stream === "updates" ? stream : `${stream}?after=${position}`;
    const response = await fetch(
      `${studio.base}/artifacts/${artifact}/${path}`,
      {
        headers,
        signal: controller.signal,
      },
    );
    const reader = response.body?.getReader();
    if (!reader) throw new Error("missing stream");
    await reader.read();
    controller.abort();
    await expect(reader.read()).rejects.toThrow();
    expect((await fetch(`${studio.base}/flows`, { headers })).status).toBe(200);
  }, 15_000);

  test(`${stream} closes on a session lookup failure`, async () => {
    const current = await token();
    const headers = { authorization: `Bearer ${current}` };
    const path = stream === "updates" ? stream : `${stream}?after=${position}`;
    const response = await fetch(
      `${studio.base}/artifacts/${artifact}/${path}`,
      { headers },
    );
    const reader = response.body?.getReader();
    if (!reader) throw new Error("missing stream");
    await reader.read();
    try {
      await sql`revoke select on quatilo.session_tokens from quatilo_studio`;
      const next = await Promise.race([
        reader.read(),
        Bun.sleep(5000).then(() => {
          throw new Error("stream did not close");
        }),
      ]);
      expect(next.done).toBe(true);
    } finally {
      await sql`grant select on quatilo.session_tokens to quatilo_studio`;
    }
  }, 15_000);

  test(`${stream} delivers changes while the session is valid`, async () => {
    const current = await token();
    const controller = new AbortController();
    const headers = { authorization: `Bearer ${current}` };
    const path = stream === "updates" ? stream : `${stream}?after=${position}`;
    const response = await fetch(
      `${studio.base}/artifacts/${artifact}/${path}`,
      {
        headers,
        signal: controller.signal,
      },
    );
    const reader = response.body?.getReader();
    if (!reader) throw new Error("missing stream");
    await reader.read();
    await sql`update quatilo.artifacts set revision = revision + 1 where id = ${artifact}`;
    position += 1;
    const event = {
      position: String(position),
      artifact,
      type: "flow-run.started",
    };
    await sql`insert into quatilo.artifact_events (position, artifact, event)
      values (${position}, ${artifact}, ${sql.json(event)})`;
    const next = await Promise.race([
      reader.read(),
      Bun.sleep(5000).then(() => {
        throw new Error("no update");
      }),
    ]);
    expect(new TextDecoder().decode(next.value)).toContain(
      stream === "updates" ? "event: changed" : "flow-run.started",
    );
    controller.abort();
  }, 15_000);

  for (const reason of [
    "logout",
    "password",
    "revocation",
    "expiration",
  ] as const) {
    test(`${stream} closes without a new message after ${reason}`, async () => {
      const current = await token();
      const headers = { authorization: `Bearer ${current}` };
      const path =
        stream === "updates" ? stream : `${stream}?after=${position}`;
      const response = await fetch(
        `${studio.base}/artifacts/${artifact}/${path}`,
        { headers },
      );
      expect(response.status).toBe(200);
      const reader = response.body?.getReader();
      if (!reader) throw new Error("missing stream");
      const connected = await reader.read();
      expect(new TextDecoder().decode(connected.value)).toContain(
        ": connected",
      );

      if (reason === "logout") {
        expect(
          (
            await fetch(`${studio.base}/sessions`, {
              method: "DELETE",
              headers,
            })
          ).status,
        ).toBe(204);
      } else if (reason === "password") {
        password = `${password}x`;
        expect((await studio.changePassword("ana", password)).code).toBe(0);
      } else if (reason === "revocation") {
        const hash = new Bun.CryptoHasher("sha256")
          .update(current)
          .digest("hex");
        await sql`delete from quatilo.session_tokens where token_hash = ${hash}`;
      } else {
        const hash = new Bun.CryptoHasher("sha256")
          .update(current)
          .digest("hex");
        await sql`update quatilo.session_tokens set expires_at = now() - interval '1 second' where token_hash = ${hash}`;
      }
      await sql`update quatilo.artifacts set revision = revision + 1 where id = ${artifact}`;
      position += 1;
      const event = {
        position: String(position),
        artifact,
        type: "flow-run.started",
      };
      await sql`insert into quatilo.artifact_events (position, artifact, event)
        values (${position}, ${artifact}, ${sql.json(event)})`;
      const next = await Promise.race([
        reader.read(),
        Bun.sleep(5000).then(() => {
          throw new Error("stream did not close");
        }),
      ]);
      expect(next.done).toBe(true);
      expect((await fetch(`${studio.base}/flows`, { headers })).status).toBe(
        401,
      );
    }, 15_000);
  }
}
