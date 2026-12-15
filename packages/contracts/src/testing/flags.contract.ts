import { expect, test } from "bun:test";
import {
  capabilityRequests,
  capabilityResponses,
} from "../domain/capabilities";
import { pluginConformance } from "./index";

type Request = {
  capability: "flags";
  version: 1;
  operation: "set" | "observe" | "exists" | "setTarget" | "observeTarget";
  data: Record<string, unknown>;
};
type Response = {
  data: { state: string; percentage: number; observedAt: string };
};
type EvidenceResponse = {
  data: Record<string, unknown>;
};
export type FlagProvider = (request: Request) => Promise<unknown>;

export function flagsConformance(
  create: (
    now: () => string,
    inventory?: readonly { flag: string; environment: string }[],
  ) => Promise<FlagProvider>,
) {
  pluginConformance(
    {
      capability: "flags",
      version: 1,
      operation: "set",
      data: {
        flag: "checkout",
        environment: "stage",
        operationId: "kit",
        percentage: 20,
      },
    },
    async (request) =>
      (await create(() => "2026-12-12T00:00:00Z"))(request as Request),
  );
  test("sets, observes and isolates flag exposure", async () => {
    let time = "2026-12-12T00:00:00Z";
    const invoke = await create(() => time);
    const send = async (
      operation: Request["operation"],
      data: Request["data"],
    ) =>
      (await invoke({
        capability: "flags",
        version: 1,
        operation,
        data,
      })) as Response;
    for (const [operationId, percentage] of [
      ["zero", 0],
      ["fraction", 37.5],
      ["all", 100],
    ] as const) {
      const data = {
        flag: "checkout",
        environment: "stage",
        operationId,
        percentage,
      };
      expect((await send("set", data)).data).toMatchObject({
        ...data,
        state: "applied",
      });
      expect((await send("set", data)).data).toMatchObject({
        ...data,
        state: "applied",
      });
      time = "2026-12-12T00:00:01Z";
      expect(
        (
          await send("observe", {
            flag: data.flag,
            environment: data.environment,
            operationId,
          })
        ).data,
      ).toMatchObject({ ...data, state: "applied", observedAt: time });
    }
    expect(
      (
        await send("observe", {
          flag: "checkout",
          environment: "stage",
          operationId: "zero",
        })
      ).data.state,
    ).toBe("unknown");
    expect(
      (
        await send("set", {
          flag: "other",
          environment: "stage",
          operationId: "all",
          percentage: 100,
        })
      ).data.state,
    ).toBe("unknown");
    expect(
      (
        await send("set", {
          flag: "checkout",
          environment: "prod",
          operationId: "prod",
          percentage: 8,
        })
      ).data.state,
    ).toBe("applied");
    expect(
      (
        await send("observe", {
          flag: "checkout",
          environment: "stage",
          operationId: "all",
        })
      ).data.percentage,
    ).toBe(100);
    expect(
      (
        await send("observe", {
          flag: "missing",
          environment: "stage",
          operationId: "missing",
        })
      ).data.state,
    ).toBe("unknown");
    expect(
      (
        await send("observe", {
          flag: "other",
          environment: "stage",
          operationId: "all",
        })
      ).data.state,
    ).toBe("unknown");
    expect(
      (
        await send("set", {
          flag: "checkout",
          environment: "stage",
          operationId: "all",
          percentage: 50,
        })
      ).data.state,
    ).toBe("unknown");
    expect(
      (
        await send("set", {
          flag: "checkout",
          environment: "stage",
          operationId: "zero",
          percentage: 0,
        })
      ).data.state,
    ).toBe("unknown");
    expect(
      (
        await send("observe", {
          flag: "checkout",
          environment: "stage",
          operationId: "all",
        })
      ).data.percentage,
    ).toBe(100);
  });
  test("reports only explicitly inventoried flags", async () => {
    const now = () => "2026-12-12T00:00:00Z";
    const request = (flag: string, environment: string): Request => ({
      capability: "flags",
      version: 1,
      operation: "exists",
      data: { flag, environment },
    });
    const unknown = await create(now);
    expect(
      ((await unknown(request("checkout", "stage"))) as EvidenceResponse).data,
    ).toEqual({
      flag: "checkout",
      environment: "stage",
      existence: "unknown",
      observedAt: now(),
    });
    await unknown({
      capability: "flags",
      version: 1,
      operation: "set",
      data: {
        flag: "checkout",
        environment: "stage",
        operationId: "no-inventory",
        percentage: 20,
      },
    });
    expect(
      ((await unknown(request("checkout", "stage"))) as EvidenceResponse).data
        .existence,
    ).toBe("unknown");
    const invoke = await create(now, [
      { flag: "checkout", environment: "stage" },
    ]);
    expect(
      ((await invoke(request("checkout", "stage"))) as EvidenceResponse).data,
    ).toEqual({
      flag: "checkout",
      environment: "stage",
      existence: "present",
      observedAt: now(),
    });
    expect(
      ((await invoke(request("checkout", "prod"))) as EvidenceResponse).data,
    ).toEqual({
      flag: "checkout",
      environment: "prod",
      existence: "absent",
      observedAt: now(),
    });
    await invoke({
      capability: "flags",
      version: 1,
      operation: "set",
      data: {
        flag: "unlisted",
        environment: "stage",
        operationId: "legacy",
        percentage: 10,
      },
    });
    expect(
      ((await invoke(request("unlisted", "stage"))) as EvidenceResponse).data
        .existence,
    ).toBe("absent");
  });
  test("targets and observes experiment variants without reusing operation IDs", async () => {
    let time = "2026-12-12T00:00:00Z";
    const invoke = await create(() => time);
    const send = async (
      operation: Request["operation"],
      data: Request["data"],
    ) =>
      (
        (await invoke({
          capability: "flags",
          version: 1,
          operation,
          data,
        })) as EvidenceResponse
      ).data;
    const target = {
      flag: "checkout",
      environment: "stage",
      operationId: "target-1",
      experiment: "trial",
      variant: "treatment",
    };
    expect(await send("setTarget", target)).toEqual({
      ...target,
      state: "applied",
      observedAt: time,
    });
    expect(await send("setTarget", target)).toEqual({
      ...target,
      state: "applied",
      observedAt: time,
    });
    time = "2026-12-12T00:00:01Z";
    const identity = {
      flag: target.flag,
      environment: target.environment,
      operationId: target.operationId,
    };
    expect(await send("observeTarget", identity)).toEqual({
      ...target,
      state: "applied",
      observedAt: time,
    });
    expect(await send("observeTarget", target)).toEqual({
      ...target,
      state: "applied",
      observedAt: time,
    });
    for (const changed of [{ experiment: "other" }, { variant: "control" }]) {
      expect(
        (await send("observeTarget", { ...target, ...changed })).state,
      ).toBe("unknown");
    }
    for (const changed of [
      { variant: "control" },
      { experiment: "other" },
      { flag: "other" },
      { environment: "prod" },
    ]) {
      expect((await send("setTarget", { ...target, ...changed })).state).toBe(
        "unknown",
      );
    }
    expect((await send("set", { ...identity, percentage: 25 })).state).toBe(
      "unknown",
    );
    expect((await send("observe", identity)).state).toBe("unknown");
    expect(
      (await send("observeTarget", { ...identity, flag: "other" })).state,
    ).toBe("unknown");
    const later = { ...target, operationId: "target-2", variant: "control" };
    expect((await send("setTarget", later)).state).toBe("applied");
    expect((await send("observeTarget", identity)).state).toBe("unknown");
    expect((await send("setTarget", target)).state).toBe("unknown");
    expect(
      (
        await send("set", {
          ...identity,
          operationId: "legacy",
          percentage: 25,
        })
      ).state,
    ).toBe("applied");
    expect(
      (await send("observeTarget", { ...identity, operationId: "target-2" }))
        .state,
    ).toBe("unknown");
    expect(
      (await send("setTarget", { ...target, operationId: "legacy" })).state,
    ).toBe("unknown");
    expect(
      (await send("observeTarget", { ...identity, operationId: "legacy" }))
        .state,
    ).toBe("unknown");
    expect(
      (await send("observeTarget", { ...identity, operationId: "missing" }))
        .state,
    ).toBe("unknown");
  });
  for (const [operation, data] of [
    ["exists", { flag: "checkout", environment: "stage" }],
    [
      "setTarget",
      {
        flag: "checkout",
        environment: "stage",
        operationId: "target",
        experiment: "trial",
        variant: "treatment",
      },
    ],
    [
      "observeTarget",
      { flag: "checkout", environment: "stage", operationId: "target" },
    ],
  ] as const) {
    test(`${operation} conforms to the versioned schemas`, async () => {
      const invoke = await create(() => "2026-12-12T00:00:00Z");
      if (operation === "observeTarget") {
        await invoke({
          capability: "flags",
          version: 1,
          operation: "setTarget",
          data: {
            ...data,
            experiment: "trial",
            variant: "treatment",
          },
        });
      }
      expect(capabilityRequests.flags[operation].safeParse(data).success).toBe(
        true,
      );
      const response = (await invoke({
        capability: "flags",
        version: 1,
        operation,
        data,
      })) as EvidenceResponse;
      expect(capabilityResponses.flags.safeParse(response.data).success).toBe(
        true,
      );
      expect(response.data).toMatchObject(data);
    });
  }
}
