import type { ReleaseSource } from "../ports";
import { createReleaseSource } from "./release-source";

async function githubToken(): Promise<string | null> {
  const supplied = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  if (supplied !== undefined)
    return /^[^\s]{1,4096}$/.test(supplied) ? supplied : null;
  let child: ReturnType<typeof Bun.spawn> | null = null;
  try {
    const running = Bun.spawn(
      ["gh", "auth", "token", "--hostname", "github.com"],
      {
        env: { ...process.env, GH_PROMPT_DISABLED: "1" },
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
        signal: AbortSignal.timeout(10_000),
      },
    );
    child = running;
    const reader = running.stdout.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.length;
      if (length > 4097) throw new Error("token output too large");
      chunks.push(part.value);
    }
    const value = new TextDecoder().decode(Buffer.concat(chunks)).trim();
    return (await running.exited) === 0 && /^[^\s]{1,4096}$/.test(value)
      ? value
      : null;
  } catch {
    if (child) {
      child.kill();
      await child.exited;
    }
    return null;
  }
}

export function createGithubReleaseSource(signed = false): ReleaseSource {
  return createReleaseSource({ token: githubToken, signed });
}
