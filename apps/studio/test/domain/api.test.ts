// Routes and bodies of the Studio API (specs/007-studio/contracts/api.md).
import { describe, expect, test } from "bun:test";
import {
  bearerToken,
  contentTypeOf,
  matchRoute,
  route,
  routes,
} from "../../src/domain/api.ts";
import { isArgumentsRefused, parseCommand } from "../../src/domain/command.ts";

const run = "00000000-0000-4000-8000-000000000001";

describe("routes", () => {
  test("each operation of the table", () => {
    const r = (method: string, path: string, body?: unknown) =>
      route({ method, path, body });
    expect(
      r("POST", "/sessions", { username: "ana", password: "x" }),
    ).toMatchObject({ op: "sign-in" });
    expect(r("GET", "/catalog")).toEqual({ op: "catalog" });
    expect(r("GET", "/flows")).toEqual({ op: "flows" });
    expect(r("POST", "/flow-runs", { flow: "idea" })).toEqual({
      op: "start",
      flow: "idea",
      artifact: null,
    });
    expect(r("GET", "/artifacts")).toEqual({
      op: "artifacts",
      archived: false,
    });
    expect(r("GET", `/artifacts/${run}`)).toEqual({
      op: "artifact",
      artifact: run,
    });
    expect(r("GET", `/artifacts/${run}/updates`)).toEqual({
      op: "updates",
      artifact: run,
    });
    expect(r("GET", `/flow-runs/${run}/steps/shape`)).toEqual({
      op: "step",
      flowRun: run,
      step: "shape",
    });
    expect(r("GET", `/flow-runs/${run}/steps/shape/versions/2`)).toMatchObject({
      op: "version",
      number: 2,
    });
    expect(
      r("GET", `/flow-runs/${run}/steps/shape/versions/2/files/docs/a%20b.md`),
    ).toMatchObject({ op: "file", path: "docs/a b.md" });
    expect(
      r("PUT", `/flow-runs/${run}/steps/shape/inputs/q`, {
        version: 1,
        value: null,
      }),
    ).toMatchObject({ op: "input", field: "q", value: null });
    expect(
      r("POST", `/flow-runs/${run}/steps/shape/comments`, {
        version: 1,
        field: "q",
        text: "hi",
      }),
    ).toMatchObject({ op: "comment" });
    expect(
      r("POST", `/flow-runs/${run}/steps/shape/reactions`, {
        version: 1,
        reaction: "approve",
      }),
    ).toMatchObject({ op: "react" });
    expect(r("POST", `/flow-runs/${run}/steps/shape/retry`)).toMatchObject({
      op: "retry",
    });
    expect(
      r("POST", `/flow-runs/${run}/steps/shape/reopen`, {
        reason: "  The plan missed the API  ",
      }),
    ).toEqual({
      op: "reopen",
      flowRun: run,
      step: "shape",
      reason: "The plan missed the API",
    });
    for (const body of [{}, { reason: "  " }, { reason: "x".repeat(10_001) }])
      expect(
        r("POST", `/flow-runs/${run}/steps/shape/reopen`, body),
      ).toMatchObject({ kind: "refusal", code: "invalid-request" });
  });

  test("unknown paths are not found and bad bodies are invalid", () => {
    expect(
      route({ method: "GET", path: "/nothing", body: undefined }),
    ).toMatchObject({ code: "not-found" });
    expect(
      route({
        method: "GET",
        path: "/flow-runs/not-a-uuid/steps/x",
        body: undefined,
      }),
    ).toMatchObject({ code: "not-found" });
    expect(
      route({
        method: "GET",
        path: `/flow-runs/${run}/steps/x/versions/0`,
        body: undefined,
      }),
    ).toMatchObject({ code: "not-found" });
    expect(
      route({
        method: "POST",
        path: `/flow-runs/${run}/steps/x/reactions`,
        body: { version: 1, reaction: "like" },
      }),
    ).toMatchObject({ code: "invalid-request" });
    expect(
      route({
        method: "POST",
        path: `/flow-runs/${run}/steps/x/comments`,
        body: { version: 1, field: "q", text: "" },
      }),
    ).toMatchObject({ code: "invalid-request" });
    expect(
      route({ method: "GET", path: "/%E0%A4%A", body: undefined }),
    ).toMatchObject({ code: "invalid-request" });
  });

  test("archiving, bringing back and listing the archived (specs/037-artifact-archive)", () => {
    const r = (
      method: string,
      path: string,
      body?: unknown,
      archived?: string | null,
    ) => route({ method, path, body, archived });
    expect(r("POST", `/artifacts/${run}/archive`)).toEqual({
      op: "archive-artifact",
      artifact: run,
    });
    expect(r("POST", `/artifacts/${run}/unarchive`, {})).toEqual({
      op: "unarchive-artifact",
      artifact: run,
    });
    expect(
      r("POST", `/artifacts/${run}/archive`, { why: "old" }),
    ).toMatchObject({ code: "invalid-request" });
    expect(r("POST", "/artifacts/not-a-uuid/archive")).toMatchObject({
      code: "not-found",
    });
    expect(r("GET", `/artifacts/${run}/archive`)).toMatchObject({
      code: "not-found",
    });
    expect(r("GET", "/artifacts", undefined, "true")).toEqual({
      op: "artifacts",
      archived: true,
    });
    expect(r("GET", "/artifacts", undefined, "false")).toEqual({
      op: "artifacts",
      archived: false,
    });
    for (const bad of ["yes", ""])
      expect(r("GET", "/artifacts", undefined, bad)).toMatchObject({
        code: "invalid-request",
      });
  });

  test("every listed route names an operation, and only listed routes do", () => {
    const sample: Readonly<Record<string, string>> = {
      artifact: run,
      file: run,
      executionRun: run,
      launch: run,
      flowRun: run,
      step: "shape",
      field: "q",
      number: "2",
      path: "docs/a.md",
    };
    const bodies: Readonly<Record<string, unknown>> = {
      "POST /sessions": { username: "ana", password: "x" },
      "POST /flow-runs": { flow: "idea" },
      "POST /flow-runs/{flowRun}/steps/{step}/reopen": { reason: "Wrong" },
      "PUT /artifacts/{artifact}/title": { title: "T" },
      "POST /artifacts/{artifact}/files": {
        name: "a.txt",
        operationId: "o",
        declaredType: "text/plain",
        bytes: new Uint8Array([1]),
      },
      "PUT /artifacts/{artifact}/files/{file}/consideration": {
        considered: true,
        operationId: "o",
      },
      "POST /artifacts/{artifact}/execution-runs/{executionRun}/resolve": {
        note: "done",
      },
      "POST /artifacts/{artifact}/launches/{launch}/decisions": {
        request: run,
        action: "recheck",
      },
      "PUT /flow-runs/{flowRun}/steps/{step}/inputs/{field}": {
        version: 1,
        value: null,
      },
      "POST /flow-runs/{flowRun}/steps/{step}/comments": {
        version: 1,
        field: "q",
        text: "hi",
      },
      "POST /flow-runs/{flowRun}/steps/{step}/reactions": {
        version: 1,
        reaction: "approve",
      },
    };
    const ops = routes.map(({ method, path }) => {
      const concrete = path.replace(
        /\{(\w+)\}/g,
        (_, name: string) => sample[name] ?? "",
      );
      expect(matchRoute(method, concrete)?.route.path).toBe(path);
      const op = route({
        method,
        path: concrete,
        body: bodies[`${method} ${path}`],
        after: "0",
      });
      expect(op).not.toMatchObject({ kind: "refusal" });
      return (op as { op: string }).op;
    });
    expect(new Set(ops).size).toBe(routes.length);
    expect(matchRoute("PATCH", `/artifacts/${run}`)).toBeNull();
    expect(matchRoute("GET", "/v1")).toBeNull();
  });

  test("no two listed routes match the same request", () => {
    const disjoint = (a: string, b: string) => {
      const x = a.split("/").slice(1);
      const y = b.split("/").slice(1);
      const rest = (t: string[]) => t.at(-1) === "{path}";
      if (!rest(x) && !rest(y) && x.length !== y.length) return true;
      if (rest(x) && !rest(y) && y.length < x.length) return true;
      if (rest(y) && !rest(x) && x.length < y.length) return true;
      return x.some(
        (part, i) =>
          !part.startsWith("{") &&
          y[i] !== undefined &&
          !y[i]?.startsWith("{") &&
          part !== y[i],
      );
    };
    for (const [i, a] of routes.entries())
      for (const b of routes.slice(i + 1))
        if (a.method === b.method)
          expect(`${a.path} ${disjoint(a.path, b.path)}`).toBe(
            `${a.path} true`,
          );
  });

  test("each path segment keeps its rule", () => {
    const at = (method: string, path: string) =>
      matchRoute(method, path)?.params ?? null;
    expect(at("GET", "/artifacts/not-a-uuid")).toBeNull();
    expect(at("GET", `/artifacts/${run}/files/x`)).toBeNull();
    expect(at("GET", "/flow-runs/x/steps/shape")).toBeNull();
    expect(at("GET", `/flow-runs/${run}/steps/`)).toBeNull();
    expect(at("PUT", `/flow-runs/${run}/steps/s/inputs/`)).toBeNull();
    for (const bad of ["0", "01", "1234567890", "", "-1"])
      expect(at("GET", `/flow-runs/${run}/steps/s/versions/${bad}`)).toBeNull();
    expect(at("GET", `/flow-runs/${run}/steps/s/versions/999999999`)).toEqual({
      flowRun: run,
      step: "s",
      number: "999999999",
    });
    expect(at("GET", `/flow-runs/${run}/steps/s/versions/1/files`)).toBeNull();
    expect(
      at("GET", `/flow-runs/${run}/steps/a%2Fb/versions/1/files/x//y%20z`),
    ).toEqual({ flowRun: run, step: "a/b", number: "1", path: "x//y z" });
    expect(at("GET", "/c%61talog")).toEqual({});
    expect(at("GET", "/catalog/")).toBeNull();
    expect(at("GET", "/v1/artifacts")).toEqual({});
    expect(at("GET", "/v1/%61rtifacts")).toBeNull();
    expect(at("GET", "/%E0%A4%A")).toBeNull();
  });

  test("tokens and content types", () => {
    expect(bearerToken(`Bearer ${"a".repeat(64)}`)).toBe("a".repeat(64));
    expect(bearerToken("Bearer short")).toBeNull();
    expect(bearerToken(null)).toBeNull();
    expect(contentTypeOf("a/fields.json")).toBe("application/json");
    expect(contentTypeOf("spec.md")).toStartWith("text/markdown");
    expect(contentTypeOf("blob")).toBe("application/octet-stream");
  });
});

describe("Studio's arguments", () => {
  test("serve and user-add", () => {
    expect(parseCommand(["serve", "--workspace", "w"])).toEqual({
      command: "serve",
      workspace: "w",
      port: 4310,
    });
    expect(parseCommand(["user-add", "ana", "--workspace", "w"])).toEqual({
      command: "user-add",
      workspace: "w",
      username: "ana",
    });
    expect(parseCommand(["user-password", "ana", "--workspace", "w"])).toEqual({
      command: "user-password",
      workspace: "w",
      username: "ana",
    });
    expect(
      parseCommand(["user-add", "ana", "--first", "--workspace", "w"]),
    ).toEqual({
      command: "user-add",
      workspace: "w",
      username: "ana",
      first: true,
    });
    for (const argv of [
      ["user-add", "ana", "--workspace", "w", "--first", "--first"],
      ["user-password", "ana", "--workspace", "w", "--first"],
      ["user-add", "ana", "--workspace", "--first"],
      ["user-password", "--workspace", "w"],
      ["user-password", "ana", "a-long-password", "--workspace", "w"],
      ["user-password", "ana"],
      ["serve"],
      ["serve", "--workspace", "w", "--port", "x"],
      ["user-add", "--workspace", "w"],
      ["user-add", "Ana", "--workspace", "w"],
      ["other"],
    ])
      expect(isArgumentsRefused(parseCommand(argv))).toBe(true);
  });
});
