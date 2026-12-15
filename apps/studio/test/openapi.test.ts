// The OpenAPI document (apps/studio/openapi.yaml) against Studio's code: the
// routes Studio serves, the error codes it answers and the shapes its tests
// see (test/app/harness.ts checks every answer).
import { describe, expect, test } from "bun:test";
import { route, routes, statusOf } from "../src/domain/api.ts";
import { launchesOf } from "../src/domain/launch.ts";
import {
  documentedRoutes,
  exchangeProblems,
  methods,
  type OpenApi,
  openApi,
  problemsOf,
  resolve,
  routeDifferences,
} from "./openapi.ts";

type Item = Readonly<Record<string, unknown>>;
const operations = Object.entries(openApi.paths).flatMap(([path, item]) =>
  methods
    .filter((method) => item[method] !== undefined)
    .map((method) => ({ path, method, item, op: item[method] as Item })),
);

describe("the routes", () => {
  test("the document lists exactly the routes Studio serves", () => {
    expect(openApi.openapi).toBe("3.1.0");
    expect(routeDifferences(routes, openApi)).toEqual({
      undocumented: [],
      notServed: [],
    });
    expect(documentedRoutes(openApi)).toHaveLength(routes.length);
  });

  test("a route missing from the document, or one Studio does not serve, is found", () => {
    const { "/catalog": _, ...paths } = openApi.paths;
    const changed: OpenApi = {
      ...openApi,
      paths: { ...paths, "/extra": { get: { responses: {} } } },
    };
    expect(routeDifferences(routes, changed)).toEqual({
      undocumented: ["GET /catalog"],
      notServed: ["GET /extra"],
    });
  });

  test("each operation declares its path parameters, its token and its errors", () => {
    for (const { path, method, item, op } of operations) {
      const declared = [
        ...((item.parameters ?? []) as Item[]),
        ...((op.parameters ?? []) as Item[]),
      ]
        .map((p) => (typeof p.$ref === "string" ? resolve(openApi, p.$ref) : p))
        .filter((p) => p.in === "path")
        .map((p) => p.name);
      const named = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      expect(`${path} ${declared.toSorted()}`).toBe(
        `${path} ${named.toSorted()}`,
      );
      const signIn = path === "/sessions" && method === "post";
      expect(`${method} ${path} ${JSON.stringify(op.security)}`).toBe(
        `${method} ${path} ${signIn ? "[]" : undefined}`,
      );
      const responses = op.responses as Item;
      for (const status of ["400", "401", "default"])
        expect(`${method} ${path} ${status} ${status in responses}`).toBe(
          `${method} ${path} ${status} true`,
        );
    }
  });
});

describe("the errors", () => {
  /** Codes only the account commands give; no HTTP route answers them. */
  const accountCodes = [
    "account-exists",
    "unknown-account",
    "invalid-password",
    "not-a-member",
  ];
  const documented = Object.entries(openApi.components.schemas ?? {})
    .filter(([name]) => /^Error\d{3}$/.test(name))
    .flatMap(([name, schema]) => {
      const code = (
        (schema.properties as Item).error as {
          properties: { code: { enum: string[] } };
        }
      ).properties.code;
      return code.enum.map((c) => [c, Number(name.slice(5))] as const);
    });

  test("the document gives each code Studio answers over HTTP its status", () => {
    const answered = Object.entries(statusOf).filter(
      ([code]) => !accountCodes.includes(code),
    );
    expect(Object.fromEntries(documented)).toEqual({
      ...Object.fromEntries(answered),
      defect: 500,
    });
    expect(documented).toHaveLength(answered.length + 1);
  });

  test("each error response holds the error of its status", () => {
    for (const [name, response] of Object.entries(
      openApi.components.responses ?? {},
    )) {
      const schema = (response.content as Item | undefined)?.[
        "application/json"
      ] as { schema: { $ref: string } } | undefined;
      if (schema === undefined) continue;
      const status = schema.schema.$ref.slice(-3);
      for (const { op } of operations)
        for (const [code, listed] of Object.entries(op.responses as Item))
          if ((listed as Item).$ref === `#/components/responses/${name}`)
            expect(`${name} ${code}`).toBe(
              `${name} ${status === "500" ? "default" : status}`,
            );
    }
  });
});

describe("the shapes", () => {
  test("a launch as Studio reads it matches the document", () => {
    const launch = "10000000-0000-4000-8000-000000000001";
    const request = "10000000-0000-4000-8000-000000000002";
    const time = "2026-12-15T00:00:00Z";
    const facts = [
      {
        type: "launch.progress-changed",
        payload: {
          launch,
          execution: "implementation",
          area: "checkout",
          stage: "awaiting-comparison",
          service: "api",
          environment: "test",
          reason: null,
          exposedAt: time,
          nextCheckAt: time,
          windowEnd: time,
          pending: {
            id: request,
            kind: "comparison",
            reason: "Review comparison",
            actions: ["promote", "disable"],
          },
        },
      },
      {
        type: "launch.protection-checked",
        payload: {
          launch,
          readings: [
            {
              metric: "errors",
              variant: "b",
              minimumSample: 10,
              anomalyRules: [],
              worseWhen: "higher",
              limit: 1,
              value: 0.2,
              sampleCount: 40,
              observedAt: time,
              problem: null,
            },
          ],
        },
      },
      {
        type: "launch.comparison-recorded",
        payload: {
          launch,
          comparison: {
            status: "ready",
            experiment: "checkout",
            metric: "orders",
            windowStart: time,
            windowEnd: time,
            criteria: "Compare orders.",
            observedAt: time,
            difference: 3,
            groups: [
              { variant: "a", value: 0, sampleCount: 42 },
              { variant: "b", value: 3, sampleCount: 43 },
            ],
          },
        },
      },
      {
        type: "launch.effect-recorded",
        payload: { launch, effect: "configure", outcome: "confirmed" },
      },
    ];
    const read = launchesOf(facts).map((l) => ({ ...l, canDecide: true }));
    expect(read).toHaveLength(1);
    const schema = { $ref: "#/components/schemas/Launch" };
    expect(problemsOf(openApi, read[0], schema)).toEqual([]);
    expect(
      problemsOf(
        openApi,
        { ...read[0], comparison: null, pending: null },
        schema,
      ),
    ).toEqual([]);
  });

  test("the checker refuses what does not match", () => {
    const check = (value: unknown, schema: Item) =>
      problemsOf(openApi, value, schema).length > 0;
    const session = { $ref: "#/components/schemas/Session" };
    const good = {
      token: "a".repeat(64),
      username: "ana",
      expiresAt: "2026-12-15T00:00:00.000Z",
    };
    expect(check(good, session)).toBe(false);
    expect(check({ ...good, extra: 1 }, session)).toBe(true);
    expect(check({ token: good.token, username: "ana" }, session)).toBe(true);
    expect(check({ ...good, token: "short" }, session)).toBe(true);
    expect(check({ ...good, expiresAt: "tomorrow" }, session)).toBe(true);
    expect(check({ ...good, username: 1 }, session)).toBe(true);
    expect(check(null, session)).toBe(true);
    const state = { $ref: "#/components/schemas/StepState" };
    expect(check("open", state)).toBe(false);
    expect(check("closed", state)).toBe(true);
    const ran = { $ref: "#/components/schemas/Ran" };
    expect(check(null, ran)).toBe(false);
    expect(check({ model: "m", thinking: null, fallback: null }, ran)).toBe(
      false,
    );
    expect(check({ model: "m" }, ran)).toBe(true);
    expect(check([1], { type: "array", items: { type: "string" } })).toBe(true);
    expect(check(1.5, { type: "integer" })).toBe(true);
    expect(check(0, { type: "integer", minimum: 1 })).toBe(true);
    expect(check({ a: 1 }, { type: "object" })).toBe(false);
    expect(
      check({ a: 1 }, { type: "object", additionalProperties: false }),
    ).toBe(true);
    const event = { $ref: "#/components/schemas/ArtifactEvent" };
    expect(
      check(
        {
          position: "1",
          type: "x",
          time: "2026-12-15T00:00:00Z",
          artifact: "00000000-0000-4000-8000-000000000001",
          step: "s",
        },
        event,
      ),
    ).toBe(false);
  });

  test("an exchange with an undocumented status, body or kind is found", () => {
    const artifact = "00000000-0000-4000-8000-000000000001";
    const problems = (exchange: Parameters<typeof exchangeProblems>[1]) =>
      exchangeProblems(openApi, exchange);
    expect(
      problems({
        method: "PUT",
        path: `/artifacts/${artifact}/title`,
        status: 204,
        answer: { kind: "empty" },
        request: { title: "T" },
      }),
    ).toEqual([]);
    expect(
      problems({
        method: "PUT",
        path: `/artifacts/${artifact}/title`,
        status: 204,
        answer: { kind: "empty" },
        request: { title: "T", more: 1 },
      }),
    ).toHaveLength(1);
    expect(
      problems({
        method: "PUT",
        path: `/artifacts/${artifact}/title`,
        status: 418,
        answer: { kind: "empty" },
      }),
    ).toHaveLength(1);
    expect(
      problems({
        method: "GET",
        path: `/artifacts/${artifact}/updates`,
        status: 200,
        answer: { kind: "json", body: {} },
      }),
    ).toHaveLength(1);
    expect(
      problems({
        method: "GET",
        path: `/artifacts/${artifact}`,
        status: 404,
        answer: {
          kind: "json",
          body: { error: { code: "stale-version", message: "x" } },
        },
      }),
    ).toHaveLength(1);
    expect(
      problems({
        method: "GET",
        path: "/nothing",
        status: 404,
        answer: {
          kind: "json",
          body: { error: { code: "not-found", message: "x" } },
        },
      }),
    ).toEqual([]);
    for (const [status, body] of [
      [200, { error: { code: "not-found", message: "x" } }],
      [404, { error: { code: "not-found" } }],
      [404, { error: { code: "invalid-request", message: "x" } }],
    ] as const)
      expect(
        problems({
          method: "GET",
          path: "/nothing",
          status,
          answer: { kind: "json", body },
        }),
      ).not.toEqual([]);
    const file = `/flow-runs/${artifact}/steps/s/versions/1/files/a.md`;
    expect(
      problems({
        method: "GET",
        path: file,
        status: 200,
        answer: { kind: "file", contentType: "text/markdown; charset=utf-8" },
      }),
    ).toEqual([]);
    expect(
      problems({
        method: "GET",
        path: file,
        status: 200,
        answer: { kind: "file", contentType: "text/event-stream" },
      }),
    ).toHaveLength(1);
    expect(
      problems({
        method: "GET",
        path: `/artifacts/${artifact}/files/${artifact}`,
        status: 200,
        answer: { kind: "file", contentType: "text/html" },
      }),
    ).toHaveLength(1);
  });

  test("a schema keyword the checker does not enforce fails loudly", () => {
    expect(() =>
      problemsOf(openApi, [1, 1], { type: "array", uniqueItems: true }),
    ).toThrow("uniqueItems");
  });
});

test("the activity cursor's documented bounds are the ones Studio keeps", () => {
  const after = (
    (
      (openApi.paths["/artifacts/{artifact}/events/stream"] as Item).get as {
        parameters: Item[];
      }
    ).parameters[0] as { schema: Item }
  ).schema;
  const artifact = "00000000-0000-4000-8000-000000000001";
  const answer = (value: string) =>
    route({
      method: "GET",
      path: `/artifacts/${artifact}/events/stream`,
      body: undefined,
      after: value,
    });
  expect(after.maxLength).toBe(16);
  expect(problemsOf(openApi, "12345678901234567", after)).not.toEqual([]);
  expect(answer("12345678901234567")).toMatchObject({
    code: "invalid-request",
  });
  expect(answer("9007199254740992")).toMatchObject({ code: "invalid-request" });
  expect(answer("9007199254740991")).toMatchObject({
    op: "artifact-events-stream",
  });
});
