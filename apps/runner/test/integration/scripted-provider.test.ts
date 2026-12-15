import { describe, expect, test } from "bun:test";
import { recordUnexpected, scriptedResponse } from "./scripted-provider.ts";

describe("scripted provider", () => {
  test("an unwritable unexpected-request log throws rather than hiding the failure", () => {
    expect(() => recordUnexpected(import.meta.dir, "unexpected")).toThrow();
  });
  test("streams a deterministic answer for a known request", () => {
    const response = scriptedResponse({
      model: "demo",
      messages: [{ role: "user", content: "synthetic:hello" }],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    expect(response.chunks.join("")).toContain('"content":"hello"');
    expect(response.chunks.join("")).toContain("data: [DONE]");
  });

  test("rejects an unknown model or unexpected interaction", () => {
    expect(
      scriptedResponse({
        model: "external",
        messages: [{ role: "user", content: "synthetic:hello" }],
      }).kind,
    ).toBe("unexpected");
    expect(
      scriptedResponse({
        model: "demo",
        messages: [{ role: "user", content: "unexpected" }],
      }).kind,
    ).toBe("unexpected");
  });

  test("requests an actual shell tool call for a scripted operation", () => {
    const response = scriptedResponse({
      model: "demo",
      messages: [{ role: "user", content: "synthetic:write-output" }],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    const stream = response.chunks.join("");
    expect(stream).toContain('"name":"shell"');
    expect(stream).toContain("sh /run/workspace/scripts/write-output.sh");
    expect(stream).toContain('"finish_reason":"tool_calls"');
  });

  test("stops the script after the tool reports its result", () => {
    const response = scriptedResponse({
      model: "demo",
      messages: [
        { role: "user", content: "synthetic:write-output" },
        { role: "tool", content: "written" },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    expect(response.chunks.join("")).toContain('"finish_reason":"stop"');
    expect(response.chunks.join("")).not.toContain('"tool_calls"');
  });

  test("rejects a script with more tool results than it issued", () => {
    expect(
      scriptedResponse({
        model: "demo",
        messages: [
          { role: "user", content: "synthetic:write-output" },
          { role: "tool", content: "first" },
          { role: "tool", content: "unexpected" },
        ],
      }).kind,
    ).toBe("unexpected");
  });

  test("answers OpenCode's title request without executing tools", () => {
    const response = scriptedResponse({
      model: "demo",
      messages: [
        {
          role: "system",
          content: "You name conversations so the user can find them later",
        },
        { role: "user", content: "Here is the first message" },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    expect(response.chunks.join("")).toContain('"finish_reason":"stop"');
  });

  test("routes a fixture skill and does not repeat the command", () => {
    const message = {
      role: "user",
      content:
        '<skill_content name="link">\nfixture\n</skill_content>Follow the skill exactly.',
    };
    const first = scriptedResponse({ model: "main", messages: [message] });
    expect(first.kind).toBe("stream");
    if (first.kind !== "stream") return;
    expect(first.chunks.join("")).toContain(
      "sh /run/workspace/scripts/link.sh files",
    );
    const next = scriptedResponse({
      model: "main",
      messages: [message, { role: "tool", content: "done" }],
    });
    expect(next.kind).toBe("stream");
    if (next.kind !== "stream") return;
    expect(next.chunks.join("")).toContain('"finish_reason":"stop"');
  });

  test("returns a scripted authentication error rather than marking it unexpected", () => {
    expect(
      scriptedResponse({
        model: "refused",
        messages: [
          {
            role: "user",
            content:
              '<skill_content name="write-output">\nfixture\n</skill_content>Say done.',
          },
        ],
      }),
    ).toEqual({ kind: "provider-error", status: 401 });
    expect(
      scriptedResponse({
        model: "refused",
        messages: [{ role: "user", content: "unexpected" }],
      }).kind,
    ).toBe("unexpected");
    expect(
      scriptedResponse({
        model: "rejected",
        messages: [
          {
            role: "user",
            content:
              '<skill_content name="write-output">\nfixture\n</skill_content>Say done.',
          },
        ],
      }),
    ).toEqual({ kind: "provider-error", status: 400 });
  });

  test("launches both configured children in one scripted response", () => {
    const response = scriptedResponse({
      model: "main",
      messages: [
        {
          role: "user",
          content:
            '<skill_content name="orchestrate">\nfixture\n</skill_content>Follow the skill exactly.',
        },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    const stream = response.chunks.join("");
    expect(stream).toContain('"name":"subagent"');
    expect(stream).toContain("child-a");
    expect(stream).toContain("child-b");
    expect(stream).toContain('"finish_reason":"tool_calls"');
  });

  test("requests a real question for the question skill", () => {
    const response = scriptedResponse({
      model: "main",
      messages: [
        {
          role: "user",
          content:
            '<skill_content name="question">\nfixture\n</skill_content>Follow the skill exactly.',
        },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    expect(response.chunks.join("")).toContain('"name":"question"');
  });

  test("routes a child agent's known command", () => {
    const response = scriptedResponse({
      model: "go",
      messages: [
        {
          role: "user",
          content: "Run `sh /run/workspace/scripts/barrier.sh a b`",
        },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    expect(response.chunks.join("")).toContain(
      "sh /run/workspace/scripts/barrier.sh a b",
    );
  });

  test("routes the code-session probe instructions exactly", () => {
    const response = scriptedResponse({
      model: "main",
      messages: [
        {
          role: "user",
          content:
            '<skill_content name="write-output">\nfixture\n</skill_content>Run `sh /run/workspace/scripts/write-output.sh && sh /run/workspace/scripts/edit-repos.sh && sh /run/workspace/scripts/probe.sh` with the bash tool in one call, then reply done.',
        },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    expect(response.chunks.join("")).toContain(
      "sh /run/workspace/scripts/edit-repos.sh",
    );
    expect(response.chunks.join("")).toContain(
      "sh /run/workspace/scripts/probe.sh",
    );
  });

  test("writes Studio's declared fields without manufacturing input values", () => {
    const request = {
      kind: "start",
      step: { id: "evidence" },
      output: "/run/output/files",
      fields: [
        {
          name: "materials",
          component: "text",
          props: {},
          declared: true,
          required: true,
          readOnly: true,
        },
        {
          name: "observed",
          component: "text",
          props: {},
          declared: true,
          required: true,
          readOnly: false,
        },
      ],
    };
    const response = scriptedResponse({
      model: "main",
      messages: [
        {
          role: "user",
          content: `<skill_content name="plan-evidence">fixture</skill_content>Instructions\n\n${JSON.stringify(request)}`,
        },
      ],
    });
    expect(response.kind).toBe("stream");
    if (response.kind !== "stream") return;
    const stream = response.chunks.join("");
    expect(stream).toContain('"name":"write"');
    expect(stream).toContain("/run/output/files/fields.json");
    expect(stream).toContain("Synthetic materials");
    expect(stream).not.toContain("Synthetic observed");
  });

  test("rejects malformed Studio round requests", () => {
    const base = {
      kind: "start",
      step: { id: "evidence" },
      output: "/run/output/files",
      fields: [
        {
          name: "materials",
          component: "text",
          props: {},
          declared: true,
          required: true,
          readOnly: true,
        },
      ],
    };
    const cases = [
      { ...base, step: { id: "other" } },
      { ...base, output: "/tmp/other" },
      { ...base, fields: [{ ...base.fields[0], component: "unknown" }] },
    ];
    for (const round of cases)
      expect(
        scriptedResponse({
          model: "main",
          messages: [
            {
              role: "user",
              content: `<skill_content name="plan-evidence">fixture</skill_content>Instructions\n\n${JSON.stringify(round)}`,
            },
          ],
        }).kind,
      ).toBe("unexpected");
  });
});
