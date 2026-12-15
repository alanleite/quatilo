import { appendFileSync } from "node:fs";

type Message = Readonly<{ role?: string; content?: unknown }>;
type Request = Readonly<{ model?: unknown; messages?: readonly Message[] }>;
type ScriptedResponse =
  | Readonly<{ kind: "unexpected"; reason: string }>
  | Readonly<{ kind: "provider-error"; status: 400 | 401 }>
  | Readonly<{ kind: "stream"; chunks: readonly string[] }>;

export function recordUnexpected(log: string, reason: string): void {
  appendFileSync(log, `${reason}\n`);
}

function studioFields(text: string, skill: string | undefined): string | null {
  const allowed: Readonly<Record<string, string>> = {
    "structure-idea": "register",
    "frame-bet": "frame",
    "revise-bet-card": "frame",
    "plan-evidence": "evidence",
    "revise-evidence": "evidence",
    "consolidate-decision": "decision",
    "revise-decision": "decision",
  };
  if (!skill || !allowed[skill]) return null;
  const at = text.lastIndexOf("\n\n{");
  if (at < 0) return null;
  try {
    const request = JSON.parse(text.slice(at + 2)) as {
      kind?: string;
      step?: { id?: string };
      output?: string;
      fields?: {
        name: string;
        component: string;
        props: unknown;
        declared: boolean;
        readOnly: boolean;
        required: boolean;
      }[];
    };
    if (
      request.step?.id !== allowed[skill] ||
      request.output !== "/run/output/files" ||
      !["start", "revision"].includes(request.kind ?? "") ||
      !Array.isArray(request.fields) ||
      request.fields.some(
        (field) =>
          typeof field.name !== "string" ||
          !["text", "textarea"].includes(field.component),
      )
    )
      return null;
    return JSON.stringify({
      fields: request.fields
        .filter((field) => field.declared)
        .map((field) => {
          const readOnly = request.kind === "revision" || field.readOnly;
          return {
            name: field.name,
            component: field.component,
            props: field.props,
            required: field.required,
            readOnly,
            ...(readOnly ? { value: `Synthetic ${field.name}` } : {}),
          };
        }),
    });
  } catch {
    return null;
  }
}

export function scriptedResponse(request: Request): ScriptedResponse {
  const user =
    request.messages?.find(
      (message) =>
        message.role === "user" &&
        typeof message.content === "string" &&
        message.content.startsWith("<skill_content "),
    ) ?? request.messages?.findLast((message) => message.role === "user");
  const text = typeof user?.content === "string" ? user.content : "";
  const matches = (script: string) =>
    text === script || text.endsWith(`</skill_content>${script}`);
  const skill = text.match(/^<skill_content name="([^"]+)">/)?.[1];
  const round = studioFields(text, skill);
  const commands: Readonly<Record<string, string>> = {
    "write-output": "sh /run/workspace/scripts/write-output.sh",
    link: "sh /run/workspace/scripts/link.sh files",
    "eat-memory": "sh /run/workspace/scripts/eat-memory.sh",
    ask: "sh /run/workspace/scripts/ask.sh",
    wait: "sh /run/workspace/scripts/wait.sh 600",
    "wait-short": "sh /run/workspace/scripts/wait.sh 5",
    probe: "sh /run/workspace/scripts/probe.sh",
  };
  const skillCommand =
    text.endsWith("</skill_content>Follow the skill exactly.") && skill
      ? commands[skill]
      : undefined;
  const specialSkill =
    text.endsWith("</skill_content>Follow the skill exactly.") &&
    ["question", "orchestrate", "orchestrate-wait"].includes(skill ?? "");
  const libraryProof = skill === "library-proof";
  const childCommands = [
    "sh /run/workspace/scripts/barrier.sh a b",
    "sh /run/workspace/scripts/barrier.sh b a",
    "sh /run/workspace/scripts/wait.sh 600",
  ];
  const childCommand = childCommands.find(
    (value) =>
      text === `Run \`${value}\`` ||
      text ===
        `You are a subagent spawned by another session.\nRun \`${value}\``,
  );
  const customCommands = [
    "sh /run/workspace/scripts/write-output.sh",
    "sh /run/workspace/scripts/write-output.sh && sh /run/workspace/scripts/edit-repos.sh && sh /run/workspace/scripts/probe.sh",
  ];
  const customCommand =
    skill === "write-output"
      ? customCommands.find((value) =>
          matches(
            `Run \`${value}\` with the bash tool in one call, then reply done.`,
          ),
        )
      : undefined;
  const title = request.messages?.some(
    (message) =>
      message.role === "system" &&
      typeof message.content === "string" &&
      message.content.startsWith("You name conversations so the user can find"),
  );
  if (
    (request.model === "refused" || request.model === "rejected") &&
    (title ||
      (skill === "write-output" &&
        (matches("Say done.") ||
          matches("Follow the skill exactly.") ||
          matches(
            "Run `sh /run/workspace/scripts/write-output.sh` with the bash tool in one call, then reply done.",
          ))))
  )
    return {
      kind: "provider-error",
      status: request.model === "refused" ? 401 : 400,
    };
  if (
    !["demo", "main", "go", "child"].includes(String(request.model)) ||
    !Array.isArray(request.messages) ||
    (!title &&
      !skillCommand &&
      !specialSkill &&
      !libraryProof &&
      !childCommand &&
      !customCommand &&
      round === null &&
      !matches("synthetic:hello") &&
      !matches("synthetic:write-output"))
  )
    return { kind: "unexpected", reason: "unknown model or interaction" };

  const chunk = (delta: unknown, finishReason: string | null) =>
    `data: ${JSON.stringify({
      id: "chatcmpl-synthetic",
      object: "chat.completion.chunk",
      created: 1,
      model: request.model,
      choices: [{ index: 0, delta, finish_reason: finishReason }],
      ...(finishReason === null
        ? {}
        : {
            usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
          }),
    })}\n\n`;
  const toolResults = request.messages.filter(
    (message) => message.role === "tool",
  ).length;
  const maxResults =
    skill === "orchestrate"
      ? 3
      : skill === "orchestrate-wait"
        ? 2
        : title || matches("synthetic:hello")
          ? 0
          : 1;
  if (
    !title &&
    (toolResults > maxResults || (maxResults > 1 && toolResults === 1))
  )
    return { kind: "unexpected", reason: "unexpected scripted transition" };
  const command =
    childCommand ??
    customCommand ??
    (libraryProof ? "sh /run/workspace/scripts/library-proof.sh" : undefined) ??
    skillCommand ??
    "sh /run/workspace/scripts/write-output.sh";
  const call = (name: string, args: unknown) => ({ name, args });
  let calls: { name: string; args: unknown }[] = [];
  if (!title && toolResults === 0) {
    if (round !== null)
      calls = [
        call("write", {
          path: "/run/output/files/fields.json",
          content: round,
        }),
      ];
    else if (skill === "question" && specialSkill)
      calls = [
        call("question", {
          questions: [
            {
              question: "Which color do you prefer?",
              header: "Color",
              options: [
                { label: "red", description: "Red" },
                { label: "blue", description: "Blue" },
              ],
            },
          ],
        }),
      ];
    else if (
      (skill === "orchestrate" || skill === "orchestrate-wait") &&
      specialSkill
    )
      calls = ["a", "b"].map((child) =>
        call("subagent", {
          agent: `child-${child}`,
          description: `Run child ${child}`,
          prompt:
            skill === "orchestrate"
              ? `Run \`sh /run/workspace/scripts/barrier.sh ${child} ${child === "a" ? "b" : "a"}\``
              : "Run `sh /run/workspace/scripts/wait.sh 600`",
        }),
      );
    else if (
      matches("synthetic:write-output") ||
      skillCommand ||
      childCommand ||
      customCommand ||
      libraryProof
    )
      calls = [call("shell", { command })];
  } else if (skill === "orchestrate" && toolResults === 2) {
    calls = [
      call("shell", {
        command:
          'i=0; while [ ! -f /run/output/files/a.txt ] || [ ! -f /run/output/files/b.txt ]; do i=$((i+1)); [ "$i" -lt 100 ] || exit 1; sleep 0.1; done; sh /run/workspace/scripts/summary.sh',
      }),
    ];
  }
  const delta =
    calls.length > 0
      ? {
          role: "assistant",
          tool_calls: calls.map((item, index) => ({
            index,
            id: `call_synthetic_${index}`,
            type: "function",
            function: {
              name: item.name,
              arguments: JSON.stringify(item.args),
            },
          })),
        }
      : { role: "assistant", content: "hello" };
  return {
    kind: "stream",
    chunks: [
      chunk(delta, null),
      chunk({}, calls.length > 0 ? "tool_calls" : "stop"),
      "data: [DONE]\n\n",
    ],
  };
}

if (import.meta.main) {
  const target = process.env.SYNTHETIC_RELAY_TARGET;
  if (target !== undefined) {
    if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(target))
      throw new Error("invalid synthetic relay target");
    Bun.serve({
      hostname: "0.0.0.0",
      port: 4096,
      fetch(request) {
        const url = new URL(request.url);
        const headers = new Headers(request.headers);
        headers.set("accept-encoding", "identity");
        return fetch(`http://${target}:4096${url.pathname}${url.search}`, {
          method: request.method,
          headers,
          body: ["GET", "HEAD"].includes(request.method) ? null : request.body,
          redirect: "manual",
        });
      },
    });
  } else {
    const log = process.env.SYNTHETIC_UNEXPECTED_LOG;
    if (!log) throw new Error("SYNTHETIC_UNEXPECTED_LOG is required");
    Bun.serve({
      hostname: "127.0.0.1",
      port: 18080,
      async fetch(request) {
        let reason = "invalid request";
        try {
          if (
            request.method !== "POST" ||
            new URL(request.url).pathname !== "/v1/chat/completions"
          )
            throw new Error("unexpected endpoint");
          const body = (await request.json()) as Request;
          const result = scriptedResponse(body);
          if (result.kind === "stream")
            return new Response(result.chunks.join(""), {
              headers: { "content-type": "text/event-stream" },
            });
          if (result.kind === "provider-error")
            return Response.json(
              { error: { message: "synthetic provider refusal" } },
              { status: result.status },
            );
          reason = result.reason;
        } catch {
          reason = "invalid request";
        }
        try {
          recordUnexpected(log, reason);
        } catch (error) {
          console.error(`cannot record unexpected provider request: ${error}`);
          process.exit(1);
        }
        return new Response("unexpected scripted provider request", {
          status: 400,
        });
      },
    });
  }
}
