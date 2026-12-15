// The code part of the step request, the session.run payload and the result,
// and the workspace's services (specs/015-runner-repositories, contracts/).
import { describe, expect, test } from "bun:test";
import {
  branchNamePattern,
  stepRequestSchema,
  stepResultSchema,
  validateEventForWrite,
  validateServices,
} from "../src/index";

const hash = (c: string) => `sha256:${c.repeat(64)}`;

const request = (code?: unknown) => ({
  runId: "run-7f3a",
  attempt: 1,
  session: {
    instructions: "Implement the plan.",
    skill: "implement-plan",
    model: "provider/model-a",
    contextLimit: 200000,
    timeoutSeconds: 1800,
  },
  versions: [],
  input: null,
  ...(code === undefined ? {} : { code }),
});

const issues = (raw: unknown): string =>
  stepRequestSchema
    .safeParse(raw)
    .error?.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
    .join() ?? "";

describe("read-only repository access", () => {
  test("accepts all or selected services", () => {
    expect(
      stepRequestSchema.safeParse({ ...request(), readCode: {} }).success,
    ).toBe(true);
    expect(
      stepRequestSchema.safeParse({
        ...request(),
        readCode: { services: ["web", "api"] },
      }).success,
    ).toBe(true);
  });

  test("refuses empty, duplicate or unsafe services and simultaneous write access", () => {
    for (const readCode of [
      { services: [] },
      { services: ["web", "web"] },
      { services: ["../secret"] },
    ])
      expect(
        stepRequestSchema.safeParse({ ...request(), readCode }).success,
      ).toBe(false);
    expect(
      stepRequestSchema.safeParse({
        ...request({ branch: "feature" }),
        readCode: {},
      }).success,
    ).toBe(false);
  });
});

describe("the request's code part", () => {
  test("is optional: a request without it parses with no code key", () => {
    const parsed = stepRequestSchema.parse(request());
    expect("code" in parsed).toBe(false);
  });

  test("defaults prepare to continue and keeps the branch whole", () => {
    expect(
      stepRequestSchema.parse(request({ branch: "quatilo/art-7f3a" })).code,
    ).toEqual({ branch: "quatilo/art-7f3a", prepare: "continue" });
  });

  test.each(["continue", "update", "from-scratch"])(
    "accepts prepare %s",
    (prepare) => {
      expect(issues(request({ branch: "quatilo/a", prepare }))).toBe("");
    },
  );

  test("refuses an unknown prepare and unknown keys", () => {
    expect(issues(request({ branch: "a", prepare: "rebase" }))).toContain(
      "code.prepare",
    );
    expect(issues(request({ branch: "a", base: "main" }))).toContain("base");
  });

  test.each([
    "main",
    "quatilo/art-7f3a",
    "quatilo/6f1c2a7e-8d34-4b51-9a0e-2c7d9e1f4b38",
    "release/2026.12",
    "a_b.c-d/e",
  ])("accepts the branch %p", (branch) => {
    expect(issues(request({ branch }))).toBe("");
    expect(branchNamePattern.test(branch)).toBe(true);
  });

  test.each([
    "",
    "HEAD",
    "-main",
    ".hidden",
    "a..b",
    "a.-b",
    "a--b",
    "a/",
    "/a",
    "a//b",
    "a/b.lock",
    "a.lock/b",
    "a b",
    "a@{1}",
    "a~1",
    "a^",
    "a:b",
    "a\\b",
    "a*",
    `${"a".repeat(201)}`,
  ])("refuses the branch %p", (branch) => {
    expect(issues(request({ branch }))).toContain("code.branch");
  });
});

describe("the session.run payload's code part", () => {
  const item = (code?: unknown) => ({
    id: crypto.randomUUID(),
    type: "session.run",
    version: 1,
    time: "2026-12-08T10:00:00.000Z",
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    flowRun: crypto.randomUUID(),
    payload: {
      session: request().session,
      versions: [],
      input: null,
      ...(code === undefined ? {} : { code }),
    },
  });

  test("accepts a code session and an artifact session", () => {
    expect(validateEventForWrite(item()).ok).toBe(true);
    expect(
      validateEventForWrite(
        item({ branch: "quatilo/art-1", prepare: "from-scratch" }),
      ).ok,
    ).toBe(true);
    expect(validateEventForWrite(item({ branch: "quatilo/art-1" })).ok).toBe(
      true,
    );
  });

  test("refuses a bad branch or prepare", () => {
    expect(validateEventForWrite(item({ branch: "a..b" })).ok).toBe(false);
    expect(
      validateEventForWrite(item({ branch: "a", prepare: "rebase" })).ok,
    ).toBe(false);
  });
});

describe("the result's code report", () => {
  const sha = (c: string) => c.repeat(40);
  const report = () => ({
    branch: "quatilo/art-7f3a",
    repositories: [
      {
        service: "checkout-web",
        startCommit: sha("a"),
        endCommit: sha("b"),
        pushed: true,
        pullRequest: { number: 12, url: "https://example.com/pull/12" },
      },
      {
        service: "payments-api",
        startCommit: sha("c"),
        endCommit: sha("c"),
        pushed: false,
        pullRequest: { number: 3, url: "https://example.com/pull/3" },
      },
      {
        service: "search",
        startCommit: "d".repeat(64),
        endCommit: "d".repeat(64),
        pushed: false,
        pullRequest: null,
      },
    ],
  });
  const result = (outcome: "succeeded" | "failed", code?: unknown) => ({
    runId: "run-7f3a",
    attempt: 1,
    outcome,
    diagnostic: outcome === "succeeded" ? null : "branch-moved",
    output: outcome === "succeeded" ? { files: [] } : null,
    usage: null,
    evidence: { messages: hash("7") },
    durationMs: 10,
    ...(code === undefined ? {} : { code }),
  });
  const resultIssues = (raw: unknown): string =>
    stepResultSchema
      .safeParse(raw)
      .error?.issues.map((i) => `${i.path.join(".")}: ${i.message}`)
      .join() ?? "";

  test("is accepted on a succeeded result, a pull request with or without a push", () => {
    expect(resultIssues(result("succeeded", report()))).toBe("");
  });

  test("is refused on any other outcome", () => {
    expect(resultIssues(result("failed", report()))).toContain(
      "code must be absent unless the outcome is succeeded",
    );
  });

  test("refuses a bad commit or service", () => {
    const bad = report();
    expect(
      resultIssues(
        result("succeeded", {
          ...bad,
          repositories: [{ ...bad.repositories[0], endCommit: "abc" }],
        }),
      ),
    ).toContain("endCommit");
    expect(
      resultIssues(
        result("succeeded", {
          ...bad,
          repositories: [{ ...bad.repositories[0], service: "Web" }],
        }),
      ),
    ).toContain("service");
  });
});

describe("validateServices", () => {
  const service = (id: string, extra: Record<string, unknown> = {}) => ({
    file: `${id}.yaml`,
    value: {
      version: 1,
      id,
      repository: `https://github.com/example/${id}.git`,
      branch: "main",
      ...extra,
    },
  });

  test("returns the services sorted by id, dependsOn defaulting to empty", () => {
    const read = validateServices([
      service("web", { dependsOn: ["api"], signedCommits: true }),
      service("api", { signedCommits: false }),
    ]);
    expect(read).toEqual({
      kind: "services",
      services: [
        {
          version: 1,
          id: "api",
          repository: "https://github.com/example/api.git",
          branch: "main",
          signedCommits: false,
          dependsOn: [],
        },
        {
          version: 1,
          id: "web",
          repository: "https://github.com/example/web.git",
          branch: "main",
          signedCommits: true,
          dependsOn: ["api"],
        },
      ],
    });
  });

  test("an SSH address keeps its user", () => {
    expect(
      validateServices([
        service("web", { repository: "ssh://git@github.com/acme/web.git" }),
        service("api", { repository: "git@github.com:acme/api.git" }),
      ]).kind,
    ).toBe("services");
  });

  test("no file declares no service", () => {
    expect(validateServices([])).toEqual({ kind: "services", services: [] });
  });

  const refused = (files: Parameters<typeof validateServices>[0]): string => {
    const read = validateServices(files);
    return read.kind === "services-refused" ? read.problems.join("\n") : "";
  };

  test("refuses unknown keys, such as metrics and environments", () => {
    expect(refused([service("web", { metrics: ["errors"] })])).toContain(
      "metrics",
    );
    expect(refused([service("web", { environments: { prod: {} } })])).toContain(
      "environments",
    );
  });

  test("validates an explicit service merge method without adding a review override", () => {
    for (const method of ["merge", "squash", "rebase"])
      expect(
        validateServices([service("web", { merge: { method } })]),
      ).toMatchObject({ kind: "services", services: [{ merge: { method } }] });
    expect(
      refused([service("web", { merge: { method: "fast-forward" } })]),
    ).toContain("method");
    expect(
      refused([
        service("web", { merge: { method: "merge", requireApproval: true } }),
      ]),
    ).toContain("requireApproval");
  });

  test.each([
    ["version", { version: 2 }],
    ["id", { id: "Web" }],
    ["branch", { branch: "a..b" }],
    ["repository", { repository: "" }],
    ["repository", { repository: "-uhttps://x" }],
    ["repository", { repository: "https://x/a b.git" }],
    ["repository", { repository: "https://x/a\nb.git" }],
    ["repository", { repository: "https://user:secret@github.com/a/b.git" }],
    ["dependsOn", { dependsOn: ["Bad"] }],
    ["signedCommits", { signedCommits: "true" }],
  ])("refuses a bad %s", (field, patch) => {
    expect(refused([service("web", patch)])).toContain(`web.yaml: ${field}`);
  });

  test("refuses a file that is not an object", () => {
    expect(refused([{ file: "x.yaml", value: "text" }])).toContain("x.yaml");
  });

  test("refuses a repeated id and a repeated repository", () => {
    expect(
      refused([service("web"), { ...service("web"), file: "other.yaml" }]),
    ).toContain("other.yaml: id web is also declared by web.yaml");
    expect(
      refused([
        service("web"),
        service("api", { repository: "https://github.com/example/web.git" }),
      ]),
    ).toContain("repository https://github.com/example/web.git");
  });

  test("refuses an unknown or repeated dependency", () => {
    expect(refused([service("web", { dependsOn: ["api"] })])).toContain(
      "dependsOn names api, which no service declares",
    );
    expect(
      refused([service("api"), service("web", { dependsOn: ["api", "api"] })]),
    ).toContain("dependsOn repeats api");
  });

  test("refuses a cycle, naming it", () => {
    expect(
      refused([
        service("a", { dependsOn: ["b"] }),
        service("b", { dependsOn: ["c"] }),
        service("c", { dependsOn: ["a"] }),
      ]),
    ).toContain("the dependencies form a cycle: a -> b -> c -> a");
    expect(refused([service("a", { dependsOn: ["a"] })])).toContain("a -> a");
  });

  test("reports every problem at once", () => {
    const text = refused([
      service("web", { version: 2 }),
      service("api", { dependsOn: ["nope"] }),
    ]);
    expect(text).toContain("web.yaml: version");
    expect(text).toContain("dependsOn names nope");
  });
});
