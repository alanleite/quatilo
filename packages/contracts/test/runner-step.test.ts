import { describe, expect, test } from "bun:test";
import {
  diagnosticOutcome,
  filePathConflicts,
  filePathProblem,
  runDiagnostics,
  stepRequestSchema,
  stepResultSchema,
} from "../src/index";

const hash = (c: string) => `sha256:${c.repeat(64)}`;

/** The request on docs/architecture/runner.md, with full hashes. */
const request = () => ({
  runId: "run-7f3a",
  attempt: 1,
  session: {
    instructions:
      "Write the first version of the spec. The request is in /run/input/input.json.",
    skill: "write-spec",
    model: "provider/model-a",
    contextLimit: 200000,
    timeoutSeconds: 1800,
  },
  versions: [
    {
      name: "brief",
      version: 2,
      files: [
        { path: "brief.md", hash: hash("9") },
        { path: "images/flow.png", hash: hash("4") },
      ],
    },
  ],
  input: { comment: "Keep the first release small." },
});

const issues = (raw: unknown): readonly string[] => {
  const parsed = stepRequestSchema.safeParse(raw);
  return parsed.success
    ? []
    : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

const withPaths = (paths: readonly string[]) => ({
  ...request(),
  versions: [
    {
      name: "brief",
      version: 1,
      files: paths.map((path) => ({ path, hash: hash("a") })),
    },
  ],
});

describe("stepRequestSchema", () => {
  test("accepts the page's request", () => {
    expect(stepRequestSchema.parse(request())).toEqual(request());
  });

  test("accepts only distinct declared TCP ports and never the control port", () => {
    const withPreview = (preview: unknown) => ({
      ...request(),
      session: { ...request().session, preview },
    });
    expect(
      stepRequestSchema.parse(withPreview([1, 3000, 65535])).session.preview,
    ).toEqual([1, 3000, 65535]);
    for (const preview of [
      [],
      [0],
      [65536],
      [2.5],
      ["3000"],
      [3000, 3000],
      Array.from({ length: 17 }, (_, i) => 3000 + i),
    ]) {
      expect(issues(withPreview(preview)).join()).toContain("session.preview");
    }
    expect(issues(withPreview([3000, 4096])).join()).toContain(
      "session.preview",
    );
  });

  test("accepts null input and no versions", () => {
    expect(issues({ ...request(), input: null, versions: [] })).toEqual([]);
  });

  test("accepts a thinking and a fallback, each optional (spec 018)", () => {
    const session = {
      ...request().session,
      thinking: "high",
      fallback: {
        model: "openrouter/anthropic/claude-haiku-5.5",
        thinking: "low",
      },
    };
    expect(issues({ ...request(), session })).toEqual([]);
    expect(
      issues({
        ...request(),
        session: { ...session, fallback: { model: "openrouter/x" } },
      }),
    ).toEqual([]);
    expect(
      issues({
        ...request(),
        session: { ...session, thinking: "High!" },
      }).join(),
    ).toContain("thinking");
    expect(
      issues({
        ...request(),
        session: { ...session, fallback: { model: "no-slash" } },
      }).join(),
    ).toContain("fallback");
  });

  test("has no timeout ceiling of its own", () => {
    expect(
      issues({
        ...request(),
        session: { ...request().session, timeoutSeconds: 10_000_000 },
      }),
    ).toEqual([]);
  });

  test("refuses unknown keys and missing fields", () => {
    expect(issues({ ...request(), extra: true }).join()).toContain("extra");
    const { input: _, ...noInput } = request();
    expect(issues(noInput).join()).toContain("input");
    expect(issues({ ...request(), expectFields: true }).join()).toContain(
      "expectFields",
    );
    expect(
      issues({
        ...request(),
        session: { ...request().session, unexpected: "x" },
      }).join(),
    ).toContain("unexpected");
  });

  test.each([
    ["runId", { runId: "Run" }],
    ["runId", { runId: "a".repeat(65) }],
    ["attempt", { attempt: 0 }],
    ["attempt", { attempt: 1.5 }],
  ])("refuses a bad %s", (field, patch) => {
    expect(issues({ ...request(), ...patch }).join()).toContain(field);
  });

  test.each([
    ["instructions", ""],
    ["skill", "Write-Spec"],
    ["model", "no-provider"],
    ["model", "provider/"],
    ["contextLimit", 0],
    ["timeoutSeconds", -1],
  ] as const)("refuses session.%s %p", (field, value) => {
    expect(
      issues({
        ...request(),
        session: { ...request().session, [field]: value },
      }).join(),
    ).toContain(`session.${field}`);
  });

  test("refuses a bad artifact name, version or hash, and a repeated name", () => {
    const at = (versions: unknown) => issues({ ...request(), versions }).join();
    expect(at([{ name: "Brief", version: 1, files: [] }])).toContain(
      "versions.0.name",
    );
    expect(at([{ name: "brief", version: 0, files: [] }])).toContain(
      "versions.0.version",
    );
    expect(
      at([
        {
          name: "brief",
          version: 1,
          files: [{ path: "a.md", hash: `sha256:${"A".repeat(64)}` }],
        },
      ]),
    ).toContain("versions.0.files.0.hash");
    expect(
      at([
        { name: "brief", version: 1, files: [] },
        { name: "brief", version: 2, files: [] },
      ]),
    ).toContain("version name brief is repeated");
  });

  test.each([
    ["/abs.md"],
    ["../up.md"],
    ["a/./b.md"],
    ["a//b.md"],
    ["a\\b.md"],
    ["a\tb.md"],
    [""],
  ])("refuses the path %p", (path) => {
    expect(issues(withPaths([path])).join()).toContain(
      "versions.0.files.0.path",
    );
  });

  test("refuses paths equal ignoring case and a path inside a file", () => {
    expect(issues(withPaths(["Spec.md", "spec.md"])).join()).toContain(
      "spec.md repeats Spec.md",
    );
    expect(issues(withPaths(["A", "a/b.txt"])).join()).toContain(
      "a/b.txt is inside A",
    );
  });
});

describe("filePathProblem and filePathConflicts", () => {
  test("a safe nested path has no problem", () => {
    expect(filePathProblem("images/flow.png")).toBeNull();
  });

  test("conflicts are named once each", () => {
    expect(filePathConflicts(["a", "b", "A", "a/x", "ab/c"])).toEqual([
      "A repeats a (letter case ignored)",
      "a/x is inside a, which is a file (letter case ignored)",
    ]);
  });
});

/** The succeeded result on the page, with full hashes. */
const succeeded = () => ({
  runId: "run-7f3a",
  attempt: 1,
  outcome: "succeeded",
  diagnostic: null,
  output: {
    files: [{ path: "spec.md", hash: hash("c"), size: 5120 }],
  },
  usage: { inputTokens: 48210, outputTokens: 6034 },
  evidence: { messages: hash("7") },
  durationMs: 412000,
});

/** The failed result on the page. */
const failed = () => ({
  runId: "run-7f3a",
  attempt: 2,
  outcome: "failed",
  diagnostic: "timeout",
  output: null,
  usage: { inputTokens: 121400, outputTokens: 15210 },
  evidence: { messages: hash("a") },
  durationMs: 1804210,
});

const resultIssues = (raw: unknown): readonly string[] => {
  const parsed = stepResultSchema.safeParse(raw);
  return parsed.success
    ? []
    : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("stepResultSchema", () => {
  test("accepts the page's two results", () => {
    expect(resultIssues(succeeded())).toEqual([]);
    expect(resultIssues(failed())).toEqual([]);
  });

  test("accepts an empty output, null usage and evidence", () => {
    expect(
      resultIssues({
        ...succeeded(),
        output: { files: [] },
        usage: null,
        evidence: null,
      }),
    ).toEqual([]);
  });

  test("refuses output on an outcome other than succeeded", () => {
    expect(
      resultIssues({ ...failed(), output: succeeded().output }).join(),
    ).toContain("output must be present exactly when");
  });

  test("refuses succeeded without output", () => {
    expect(resultIssues({ ...succeeded(), output: null }).join()).toContain(
      "output",
    );
  });

  test("refuses a diagnostic on succeeded and none on failed", () => {
    expect(
      resultIssues({ ...succeeded(), diagnostic: "timeout" }).join(),
    ).toContain("diagnostic must be null exactly when");
    expect(resultIssues({ ...failed(), diagnostic: null }).join()).toContain(
      "diagnostic",
    );
  });

  test("refuses a diagnostic outside the closed list and an unknown outcome", () => {
    expect(
      resultIssues({ ...failed(), diagnostic: "crashed" }).join(),
    ).toContain("diagnostic");
    expect(resultIssues({ ...failed(), outcome: "aborted" }).join()).toContain(
      "outcome",
    );
  });

  test.each(runDiagnostics.map((d) => [d]))(
    "%s is accepted with its outcome and refused with another",
    (diagnostic) => {
      const outcome = diagnosticOutcome[diagnostic];
      expect(resultIssues({ ...failed(), outcome, diagnostic })).toEqual([]);
      const wrong = outcome === "failed" ? "lost" : "failed";
      expect(
        resultIssues({ ...failed(), outcome: wrong, diagnostic }).join(),
      ).toContain(`goes with the outcome ${outcome}`);
    },
  );

  test("the closed list includes runner-failed and request-invalid", () => {
    expect(runDiagnostics).toContain("runner-failed");
    expect(diagnosticOutcome["request-invalid"]).toBe("failed");
    expect(runDiagnostics.length).toBe(19);
    expect(diagnosticOutcome["integration-unavailable"]).toBe("failed");
  });

  test("the code diagnostics of spec 015 all fail", () => {
    for (const d of [
      "repository-failed",
      "branch-moved",
      "code-host-failed",
    ] as const)
      expect(diagnosticOutcome[d]).toBe("failed");
    expect(diagnosticOutcome["provider-failed"]).toBe("failed");
  });

  test("accepts what ran, null when no session was created, and no ran at all", () => {
    for (const ran of [
      { model: "openrouter/x", thinking: "low", fallback: "usage-limit" },
      { model: "openrouter/x", thinking: null, fallback: null },
      null,
    ])
      expect(resultIssues({ ...succeeded(), ran })).toEqual([]);
    expect(resultIssues(succeeded())).toEqual([]);
    expect(
      resultIssues({
        ...succeeded(),
        ran: { model: "openrouter/x", thinking: null, fallback: "bored" },
      }).join(),
    ).toContain("fallback");
  });

  test("refuses unknown keys, negative counts and bad hashes", () => {
    expect(resultIssues({ ...failed(), extra: 1 }).join()).toContain("extra");
    expect(
      resultIssues({
        ...failed(),
        usage: { inputTokens: -1, outputTokens: 0 },
      }).join(),
    ).toContain("usage.inputTokens");
    expect(
      resultIssues({ ...failed(), evidence: { messages: "sha256:x" } }).join(),
    ).toContain("evidence.messages");
    expect(
      resultIssues({
        ...succeeded(),
        output: {
          files: [{ path: "../x", hash: hash("c"), size: 1 }],
        },
      }).join(),
    ).toContain("output.files.0.path");
  });

  test("refuses fields in the output (spec 005, FR-025)", () => {
    expect(
      resultIssues({
        ...succeeded(),
        output: { files: [], fields: null },
      }).join(),
    ).toContain("fields");
  });
});
