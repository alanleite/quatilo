// The workspace's models file and the rule that resolves a step's models
// (specs/018-workspace-models, FR-001 to FR-004, contracts/models.md).
import { describe, expect, test } from "bun:test";
import {
  declaredProviders,
  isModelProblems,
  type ModelsFile,
  parseModels,
  sessionModels,
} from "../src/index";

const providers = ["opencode-go", "openrouter"];

const raw = () => ({
  version: 1,
  default: { model: "opencode-go/glm-5.4", thinking: "high" },
  fallback: { model: "openrouter/anthropic/claude-haiku-5.5", thinking: "low" },
});

const file = (): ModelsFile => {
  const parsed = parseModels(raw(), providers);
  if (isModelProblems(parsed)) throw new Error(parsed.problems.join());
  return parsed;
};

const problemsOf = (value: unknown): readonly string[] =>
  isModelProblems(value) ? value.problems : [];

describe("parseModels", () => {
  test("accepts the contract's file, thinking optional", () => {
    expect(file()).toEqual(raw() as ModelsFile);
    const plain = {
      version: 1,
      default: { model: "openrouter/a" },
      fallback: { model: "opencode-go/b" },
    };
    expect(parseModels(plain, providers)).toEqual(plain as ModelsFile);
  });

  test("refuses unknown keys, a missing fallback and another version, naming the field", () => {
    expect(
      problemsOf(parseModels({ ...raw(), extra: 1 }, providers)).join(),
    ).toContain("models.yaml");
    expect(
      problemsOf(
        parseModels(
          { ...raw(), default: { ...raw().default, effort: "high" } },
          providers,
        ),
      ).join(),
    ).toContain("default");
    const { fallback: _, ...noFallback } = raw();
    expect(problemsOf(parseModels(noFallback, providers)).join()).toContain(
      "models.yaml: fallback",
    );
    expect(
      problemsOf(parseModels({ ...raw(), version: 2 }, providers)),
    ).not.toEqual([]);
    expect(problemsOf(parseModels(null, providers))).not.toEqual([]);
  });

  test("refuses a model that is not provider/model and a bad thinking", () => {
    for (const model of [
      "glm-5.4",
      "/glm",
      "OpenRouter/x",
      "open_router/x",
      "openrouter/",
    ])
      expect(
        problemsOf(
          parseModels({ ...raw(), default: { model } }, providers),
        ).join(),
      ).toContain("models.yaml: default.model");
    for (const thinking of ["High", "a b", "", "x".repeat(33), "-low"])
      expect(
        problemsOf(
          parseModels(
            { ...raw(), fallback: { ...raw().fallback, thinking } },
            providers,
          ),
        ).join(),
      ).toContain("models.yaml: fallback.thinking");
  });

  test("refuses a provider opencode.json does not declare, for the default and the fallback", () => {
    expect(problemsOf(parseModels(raw(), ["openrouter"]))).toEqual([
      "models.yaml: default.model: the provider opencode-go is not declared in opencode.json",
    ]);
    expect(problemsOf(parseModels(raw(), []))).toHaveLength(2);
  });
});

describe("declaredProviders", () => {
  test("the keys of provider, none without it", () => {
    expect(
      declaredProviders({ provider: { openrouter: {}, "opencode-go": {} } }),
    ).toEqual(["openrouter", "opencode-go"]);
    expect(declaredProviders({ share: "disabled" })).toEqual([]);
  });

  test("refuses a file that is not an object or a provider that is not one", () => {
    expect(problemsOf(declaredProviders([]))).not.toEqual([]);
    expect(problemsOf(declaredProviders({ provider: [] }))).not.toEqual([]);
  });
});

describe("sessionModels (FR-004)", () => {
  test("propagates the workspace image for default and overridden models", () => {
    const parsed = parseModels(
      { ...raw(), image: "company/session:local" },
      providers,
    );
    if (isModelProblems(parsed)) throw new Error(parsed.problems.join());
    expect(sessionModels(parsed, {}, providers)).toMatchObject({
      image: "company/session:local",
    });
    expect(
      sessionModels(parsed, { model: "openrouter/openai/gpt-5.5" }, providers),
    ).toMatchObject({ image: "company/session:local" });
    for (const image of [
      "",
      "-bad",
      "bad image",
      "company//session",
      "company/session:",
      "company/session@@sha256:abc",
    ]) {
      expect(isModelProblems(parseModels({ ...raw(), image }, providers))).toBe(
        true,
      );
    }
  });
  const fallback = {
    model: "openrouter/anthropic/claude-haiku-5.5",
    thinking: "low",
  };

  test("a step that names nothing gets the default with its thinking", () => {
    expect(sessionModels(file(), {}, providers)).toEqual({
      model: "opencode-go/glm-5.4",
      thinking: "high",
      fallback,
    });
  });

  test("a step that names only a thinking keeps the default model", () => {
    expect(sessionModels(file(), { thinking: "max" }, providers)).toEqual({
      model: "opencode-go/glm-5.4",
      thinking: "max",
      fallback,
    });
  });

  test("a step that names a model runs it with no thinking of its own", () => {
    expect(
      sessionModels(file(), { model: "openrouter/openai/gpt-5.5" }, providers),
    ).toEqual({ model: "openrouter/openai/gpt-5.5", fallback });
  });

  test("a step that names both gets both", () => {
    expect(
      sessionModels(
        file(),
        { model: "openrouter/openai/gpt-5.5", thinking: "high" },
        providers,
      ),
    ).toEqual({
      model: "openrouter/openai/gpt-5.5",
      thinking: "high",
      fallback,
    });
  });

  test("no thinking anywhere, and a fallback without thinking", () => {
    const plain: ModelsFile = {
      version: 1,
      default: { model: "openrouter/a" },
      fallback: { model: "opencode-go/b" },
    };
    expect(sessionModels(plain, {}, providers)).toEqual({
      model: "openrouter/a",
      fallback: { model: "opencode-go/b" },
    });
  });

  test("refuses a step's model whose provider is not declared", () => {
    expect(
      problemsOf(sessionModels(file(), { model: "nope/x" }, providers)),
    ).toEqual([
      "the step's model nope/x: the provider nope is not declared in opencode.json",
    ]);
  });
});
