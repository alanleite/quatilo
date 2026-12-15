import { describe, expect, test } from "bun:test";
import {
  isRequestRefused,
  pathProblem,
  type StepRequest,
  validateRequest,
} from "../../src/domain/request.ts";

const hash = (c: string) => `sha256:${c.repeat(64)}`;

const valid = (): StepRequest => ({
  runId: "run-7f3a",
  attempt: 1,
  session: {
    instructions: "Write the first version of the spec.",
    skill: "write-spec",
    model: "openrouter/anthropic/claude-haiku-5.5",
    contextLimit: 200000,
    timeoutSeconds: 1800,
  },
  versions: [
    {
      name: "brief",
      version: 2,
      files: [
        { path: "brief.md", hash: hash("a") },
        { path: "images/flow.png", hash: hash("b") },
      ],
    },
  ],
  input: { comment: "Keep the first release small." },
});

const config = { timeoutCeilingSeconds: 3600 };

test("refuses a preview without Runner opt-in and keeps its declared ports when enabled", () => {
  const request = {
    ...valid(),
    session: { ...valid().session, preview: [3000, 5173] },
  };
  const refused = validateRequest(request, config);
  expect(isRequestRefused(refused)).toBe(true);
  if (isRequestRefused(refused))
    expect(refused.problems.join()).toContain("previewHost");
  expect(
    validateRequest(request, { ...config, previewHost: "10.42.0.216" }),
  ).toEqual(request);
});

const problems = (raw: unknown): readonly string[] => {
  const result = validateRequest(raw, config);
  return isRequestRefused(result) ? result.problems : [];
};

const withFiles = (paths: readonly string[]) => ({
  ...valid(),
  versions: [
    {
      name: "brief",
      version: 1,
      files: paths.map((path, i) => ({ path, hash: hash(String(i % 10)) })),
    },
  ],
});

describe("validateRequest", () => {
  test("accepts the page's request", () => {
    expect(validateRequest(valid(), config)).toEqual(valid());
  });

  test("accepts null input, no versions and an artifact with no files", () => {
    const request = {
      ...valid(),
      input: null,
      versions: [{ name: "empty", version: 1, files: [] }],
    };
    expect(validateRequest(request, config)).toEqual(request);
    expect(
      isRequestRefused(validateRequest({ ...valid(), versions: [] }, config)),
    ).toBe(false);
  });

  test("refuses a value that is not an object", () => {
    expect(problems("run")).not.toEqual([]);
    expect(problems(null)).not.toEqual([]);
  });

  test("refuses an invalid session image", () => {
    expect(
      problems({
        ...valid(),
        session: { ...valid().session, image: "-bad" },
      }).join(),
    ).toContain("image");
  });

  test("refuses a missing field and an unknown key, at every level", () => {
    expect(problems({ ...valid(), expectFields: true }).join()).toContain(
      "expectFields",
    );
    const { input: __, ...noInput } = valid();
    expect(problems(noInput).join()).toContain("input");
    expect(problems({ ...valid(), extra: 1 }).join()).toContain("extra");
    expect(
      problems({
        ...valid(),
        session: { ...valid().session, unexpected: "x" },
      }).join(),
    ).toContain("unexpected");
    expect(
      problems({
        ...valid(),
        versions: [{ name: "a", version: 1, files: [], kind: "x" }],
      }).join(),
    ).toContain("kind");
    expect(
      problems({
        ...valid(),
        versions: [
          {
            name: "a",
            version: 1,
            files: [{ path: "a", hash: hash("a"), size: 1 }],
          },
        ],
      }).join(),
    ).toContain("size");
  });

  test("refuses fields of the wrong type", () => {
    expect(problems({ ...valid(), attempt: "1" }).join()).toContain("attempt");
  });

  test.each([
    ["Run-1"],
    ["-run"],
    ["run_1"],
    [""],
    ["a".repeat(65)],
    ["run/1"],
  ])("refuses the run id %p", (runId) => {
    expect(problems({ ...valid(), runId }).join()).toContain("runId");
  });

  test("accepts a run id of 64 characters", () => {
    expect(problems({ ...valid(), runId: "a".repeat(64) })).toEqual([]);
  });

  test.each([[0], [-1], [1.5]])("refuses the attempt %p", (attempt) => {
    expect(problems({ ...valid(), attempt }).join()).toContain("attempt");
  });

  test("refuses empty instructions", () => {
    expect(
      problems({
        ...valid(),
        session: { ...valid().session, instructions: "" },
      }).join(),
    ).toContain("session.instructions");
  });

  test.each([["Write-Spec"], ["../skill"], [""]])(
    "refuses the skill %p",
    (skill) => {
      expect(
        problems({ ...valid(), session: { ...valid().session, skill } }).join(),
      ).toContain("session.skill");
    },
  );

  test.each([["haiku"], ["/haiku"], ["openrouter/"], [""]])(
    "refuses the model %p",
    (model) => {
      expect(
        problems({ ...valid(), session: { ...valid().session, model } }).join(),
      ).toContain("session.model");
    },
  );

  test("splits the model at the first slash only", () => {
    expect(
      problems({
        ...valid(),
        session: {
          ...valid().session,
          model: "openrouter/openai/gpt-4.1-nano",
        },
      }),
    ).toEqual([]);
  });

  test.each([[0], [-5], [2.5]])(
    "refuses the context limit %p",
    (contextLimit) => {
      expect(
        problems({
          ...valid(),
          session: { ...valid().session, contextLimit },
        }).join(),
      ).toContain("session.contextLimit");
    },
  );

  test("refuses a timeout above the ceiling and accepts one equal to it", () => {
    const at = (timeoutSeconds: number) =>
      problems({ ...valid(), session: { ...valid().session, timeoutSeconds } });
    expect(at(3600)).toEqual([]);
    expect(at(3601).join()).toContain("ceiling of 3600 seconds");
    expect(at(0).join()).toContain("session.timeoutSeconds");
  });

  test("refuses an unsafe artifact name and a repeated one", () => {
    expect(
      problems({
        ...valid(),
        versions: [{ name: "Brief", version: 1, files: [] }],
      }).join(),
    ).toContain("versions.0.name");
    expect(
      problems({
        ...valid(),
        versions: [
          { name: "brief", version: 1, files: [] },
          { name: "brief", version: 2, files: [] },
        ],
      }).join(),
    ).toContain("version name brief is repeated");
  });

  test.each([[0], [-1], [1.5]])("refuses the version %p", (version) => {
    expect(
      problems({
        ...valid(),
        versions: [{ name: "brief", version, files: [] }],
      }).join(),
    ).toContain("versions.0.version");
  });

  test.each([
    [`sha256:${"A".repeat(64)}`],
    [`sha256:${"a".repeat(63)}`],
    [`sha1:${"a".repeat(64)}`],
    ["a".repeat(64)],
  ])("refuses the hash %p", (bad) => {
    expect(
      problems({
        ...valid(),
        versions: [
          { name: "brief", version: 1, files: [{ path: "a.md", hash: bad }] },
        ],
      }).join(),
    ).toContain("versions.0.files.0.hash");
  });

  test.each([
    ["/etc/passwd"],
    ["../a.md"],
    ["a/../b.md"],
    ["./a.md"],
    ["a//b.md"],
    ["a/"],
    [""],
    ["a\\b.md"],
    ["a\u0000b"],
    ["a\nb"],
    ["a\u007fb"],
  ])("refuses the path %p", (path) => {
    expect(problems(withFiles([path])).join()).toContain(
      "versions.0.files.0.path",
    );
  });

  test("refuses paths equal ignoring letter case", () => {
    expect(problems(withFiles(["Spec.md", "spec.md"])).join()).toContain(
      "spec.md repeats Spec.md",
    );
    expect(problems(withFiles(["a.md", "a.md"])).join()).toContain(
      "a.md repeats a.md",
    );
  });

  test("refuses a path that is a folder of another, also ignoring case", () => {
    expect(problems(withFiles(["a", "a/b.txt"])).join()).toContain(
      "a/b.txt is inside a",
    );
    expect(problems(withFiles(["A", "a/b.txt"])).join()).toContain(
      "a/b.txt is inside A",
    );
    expect(problems(withFiles(["a/b/c.txt", "A/B"])).join()).toContain(
      "a/b/c.txt is inside A/B",
    );
  });

  test("accepts the same path in two versions and siblings sharing a prefix", () => {
    expect(
      problems({
        ...valid(),
        versions: [
          { name: "a", version: 1, files: [{ path: "x.md", hash: hash("a") }] },
          { name: "b", version: 1, files: [{ path: "x.md", hash: hash("a") }] },
        ],
      }),
    ).toEqual([]);
    expect(problems(withFiles(["a", "ab/c.txt", "a.md"]))).toEqual([]);
  });

  test("the timeout above the ceiling is reported with the schema's problems", () => {
    const found = problems({
      ...valid(),
      runId: "Bad",
      session: { ...valid().session, timeoutSeconds: 3601 },
    });
    expect(found.join()).toContain("runId");
    expect(found.join()).toContain("ceiling of 3600 seconds");
  });

  test("returns every problem at once", () => {
    const found = problems({
      ...valid(),
      runId: "Bad",
      attempt: 0,
      session: { ...valid().session, skill: "Bad", timeoutSeconds: 99999 },
    });
    expect(found.length).toBe(4);
  });
});

describe("pathProblem", () => {
  test("a safe nested path has no problem", () => {
    expect(pathProblem("images/flow.png")).toBeNull();
    expect(pathProblem("a..b/c.d")).toBeNull();
  });
});
