import { expect, test } from "bun:test";
import { pluginConformance } from "./index";

type Request =
  | Readonly<{
      operation: "configure";
      experiment: string;
      operationId: string;
      variants: readonly string[];
    }>
  | Readonly<{
      operation: "observe";
      experiment: string;
      operationId: string;
    }>
  | Readonly<{
      operation: "assign";
      experiment: string;
      subject: string;
      variants: readonly string[];
    }>
  | Readonly<{
      operation: "configureSplit";
      experiment: string;
      operationId: string;
      variants: readonly string[];
      allocations: readonly number[];
      flag: string;
      treatment: string;
    }>
  | Readonly<{
      operation: "observeSplit";
      experiment: string;
      operationId: string;
      variants: readonly string[];
      allocations: readonly number[];
      flag: string;
      treatment: string;
    }>
  | Readonly<{
      operation: "observeEnd";
      experiment: string;
      operationId: string;
    }>
  | Readonly<{
      operation: "end";
      experiment: string;
      operationId: string;
    }>
  | Readonly<{
      operation: "assignSplit";
      experiment: string;
      subject: string;
    }>;

export function experimentSimulatorContract(
  create: () => Promise<{
    invoke: (request: Request, now: string) => Promise<unknown>;
  }>,
) {
  pluginConformance(
    {
      capability: "experiments",
      version: 1,
      operation: "configure",
      data: {
        experiment: "kit",
        operationId: "kit-op",
        variants: ["control", "candidate"],
      },
    },
    async (request) => {
      const provider = await create();
      const data = await provider.invoke(
        {
          operation: "configure",
          ...(request.data as {
            experiment: string;
            operationId: string;
            variants: string[];
          }),
        },
        "2026-12-12T00:00:00Z",
      );
      return { ...request, data };
    },
  );
  test("configures, assigns and reconciles without changing an operation", async () => {
    const provider = await create();
    const now = "2026-12-12T00:00:00Z";
    const configure = {
      operation: "configure" as const,
      experiment: "checkout",
      operationId: "first",
      variants: ["control", "candidate"],
    };
    const configured = await provider.invoke(configure, now);
    expect(configured).toMatchObject({
      state: "applied",
      experiment: "checkout",
      operationId: "first",
      variants: configure.variants,
    });
    expect(await provider.invoke(configure, now)).toEqual(configured);
    expect(
      await provider.invoke(
        { ...configure, operationId: "invalid", variants: ["same", "same"] },
        now,
      ),
    ).toBeNull();
    const assigned = {
      operation: "assign" as const,
      experiment: "checkout",
      subject: "subject",
      variants: configure.variants,
    };
    const result = await provider.invoke(assigned, now);
    expect(result).toEqual(await provider.invoke(assigned, now));
    expect((result as { variant: string }).variant).toBe("candidate");
    expect(
      await provider.invoke({ ...assigned, subject: "person" }, now),
    ).toMatchObject({ variant: "control" });
    expect(
      await provider.invoke(
        { operation: "observe", experiment: "checkout", operationId: "first" },
        now,
      ),
    ).toEqual(configured);
    expect(
      await provider.invoke({ ...configure, variants: ["x", "y"] }, now),
    ).toBeNull();
    expect(
      await provider.invoke({ ...configure, experiment: "another" }, now),
    ).toBeNull();
    expect(
      await provider.invoke(
        {
          operation: "observe",
          experiment: "checkout",
          operationId: "missing",
        },
        now,
      ),
    ).toBeNull();
    const updated = {
      ...configure,
      operationId: "second",
      variants: ["x", "y"],
    };
    expect(await provider.invoke(updated, now)).toMatchObject({
      state: "applied",
      variants: ["x", "y"],
    });
    expect(
      await provider.invoke(
        { operation: "observe", experiment: "checkout", operationId: "first" },
        now,
      ),
    ).toEqual(configured);
    expect(await provider.invoke(configure, now)).toEqual(configured);
    expect(await provider.invoke(assigned, now)).toBeNull();
  });

  test("superseded split retries do not confirm or reactivate the split", async () => {
    const provider = await create();
    const now = "2026-12-12T00:00:00Z";
    const split = {
      operation: "configureSplit" as const,
      experiment: "checkout",
      operationId: "split",
      variants: ["control", "treatment"],
      allocations: [25, 75],
      flag: "checkout-flag",
      treatment: "treatment",
    };
    expect(await provider.invoke(split, now)).toMatchObject({
      state: "applied",
    });
    const end = {
      operation: "end" as const,
      experiment: split.experiment,
      operationId: "end",
    };
    expect(await provider.invoke(end, now)).toMatchObject({ state: "ended" });
    const retry = await provider.invoke(split, now);
    expect(
      retry === null || (retry as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke({ ...end, operation: "observeEnd" }, now),
    ).toMatchObject({ state: "ended" });
    expect(
      await provider.invoke(
        {
          operation: "assignSplit",
          experiment: split.experiment,
          subject: "person",
        },
        now,
      ),
    ).toBeNull();
  });

  test("superseded end retries do not confirm or end the new split", async () => {
    const provider = await create();
    const now = "2026-12-12T00:00:00Z";
    const split = {
      operation: "configureSplit" as const,
      experiment: "checkout",
      operationId: "split",
      variants: ["control", "treatment"],
      allocations: [25, 75],
      flag: "checkout-flag",
      treatment: "treatment",
    };
    expect(await provider.invoke(split, now)).toMatchObject({
      state: "applied",
    });
    const end = {
      operation: "end" as const,
      experiment: split.experiment,
      operationId: "end",
    };
    expect(await provider.invoke(end, now)).toMatchObject({ state: "ended" });
    const next = { ...split, operationId: "next", allocations: [60, 40] };
    expect(await provider.invoke(next, now)).toMatchObject({
      state: "applied",
    });
    const retry = await provider.invoke(end, now);
    expect(
      retry === null || (retry as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke({ ...next, operation: "observeSplit" }, now),
    ).toMatchObject({ state: "applied" });
    expect(
      await provider.invoke(
        {
          operation: "assignSplit",
          experiment: split.experiment,
          subject: "person",
        },
        now,
      ),
    ).toMatchObject({ operationId: "next" });
  });

  test("enriched observations hold when their operation is superseded", async () => {
    const provider = await create();
    const now = "2026-12-12T00:00:00Z";
    const split = {
      operation: "configureSplit" as const,
      experiment: "checkout",
      operationId: "split",
      variants: ["control", "treatment"],
      allocations: [25, 75],
      flag: "checkout-flag",
      treatment: "treatment",
    };
    const configured = await provider.invoke(split, now);
    expect(configured).toMatchObject({ state: "applied" });
    expect(
      await provider.invoke({ ...split, operation: "observeSplit" }, now),
    ).toEqual(configured);
    const end = {
      operation: "end" as const,
      experiment: split.experiment,
      operationId: "end",
    };
    const ended = await provider.invoke(end, now);
    expect(ended).toMatchObject({ state: "ended" });
    const oldSplit = await provider.invoke(
      { ...split, operation: "observeSplit" },
      now,
    );
    expect(
      oldSplit === null || (oldSplit as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke(
        {
          operation: "observe",
          experiment: split.experiment,
          operationId: split.operationId,
        },
        now,
      ),
    ).toEqual(configured);
    expect(
      await provider.invoke({ ...end, operation: "observeEnd" }, now),
    ).toEqual(ended);
    expect(
      await provider.invoke(
        { ...split, operationId: "next", allocations: [60, 40] },
        now,
      ),
    ).toMatchObject({ state: "applied" });
    expect(
      await provider.invoke(
        {
          ...split,
          operation: "observeSplit",
          operationId: "next",
          allocations: [60, 40],
        },
        now,
      ),
    ).toMatchObject({ state: "applied" });
    const oldEnd = await provider.invoke(
      { ...end, operation: "observeEnd" },
      now,
    );
    expect(
      oldEnd === null || (oldEnd as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke(
        {
          operation: "observe",
          experiment: end.experiment,
          operationId: end.operationId,
        },
        now,
      ),
    ).toEqual(ended);
    expect(
      await provider.invoke(
        {
          ...split,
          operationId: "next",
          allocations: [60, 40],
          experiment: "other",
        },
        now,
      ),
    ).toBeNull();
    expect(
      await provider.invoke(
        { ...split, operationId: "other-split", experiment: "other" },
        now,
      ),
    ).toMatchObject({ state: "applied" });
    expect(
      await provider.invoke(
        {
          ...split,
          operation: "observeSplit",
          operationId: "next",
          allocations: [60, 40],
        },
        now,
      ),
    ).toMatchObject({ state: "applied" });
  });

  test("keeps a weighted split fixed until its identified end", async () => {
    const provider = await create();
    const now = "2026-12-12T00:00:00Z";
    const later = "2026-12-12T00:01:00Z";
    const configure = {
      operation: "configureSplit" as const,
      experiment: "checkout",
      operationId: "split-one",
      variants: ["control", "treatment"],
      allocations: [25, 75],
      flag: "checkout-flag",
      treatment: "treatment",
    };
    const { operation: _, ...configuration } = configure;
    const configured = await provider.invoke(configure, now);
    expect(configured).toEqual({
      ...configuration,
      state: "applied",
      observedAt: now,
    });
    expect(await provider.invoke(configure, later)).toEqual({
      ...configuration,
      state: "applied",
      observedAt: later,
    });
    expect(
      await provider.invoke(
        {
          operation: "observe",
          experiment: configure.experiment,
          operationId: configure.operationId,
        },
        later,
      ),
    ).toEqual({ ...configuration, state: "applied", observedAt: later });
    expect(
      await provider.invoke({ ...configure, operation: "observeSplit" }, later),
    ).toEqual({ ...configuration, state: "applied", observedAt: later });
    for (const changed of [
      { variants: ["control", "other"], treatment: "other" },
      { allocations: [40, 60] },
      { flag: "other" },
      { treatment: "control" },
    ]) {
      const answer = await provider.invoke(
        { ...configure, operation: "observeSplit", ...changed },
        later,
      );
      expect(
        answer === null || (answer as { state: string }).state === "unknown",
      ).toBe(true);
    }
    for (const changed of [
      { allocations: [50, 50] },
      { variants: ["control", "other"], treatment: "other" },
      { flag: "another-flag" },
      { treatment: "control" },
    ]) {
      expect(
        await provider.invoke({ ...configure, ...changed }, now),
      ).toBeNull();
      expect(
        await provider.invoke(
          { ...configure, operationId: "new", ...changed },
          now,
        ),
      ).toBeNull();
    }
    expect(
      await provider.invoke({ ...configure, experiment: "another" }, now),
    ).toBeNull();
    expect(
      await provider.invoke(
        { ...configure, operationId: "bad", allocations: [0, 100] },
        now,
      ),
    ).toBeNull();
    expect(
      await provider.invoke(
        { ...configure, operationId: "bad", allocations: [25, 74] },
        now,
      ),
    ).toBeNull();
    expect(
      await provider.invoke(
        { ...configure, operationId: "bad", treatment: "other" },
        now,
      ),
    ).toBeNull();
    const unchanged = await provider.invoke(
      { ...configure, operationId: "same-configuration" },
      now,
    );
    expect(unchanged).toMatchObject({
      ...configuration,
      operationId: "same-configuration",
      state: "applied",
    });

    for (let index = 0; index < 4; index++) {
      const request = {
        operation: "assignSplit" as const,
        experiment: configure.experiment,
        subject: `subject-${index}`,
      };
      const assigned = await provider.invoke(request, now);
      expect(assigned).toMatchObject({
        ...configuration,
        operationId: "same-configuration",
        subject: request.subject,
        state: "applied",
        observedAt: now,
      });
      expect(assigned).toEqual(await provider.invoke(request, now));
      const variant = (assigned as { variant: string }).variant;
      expect(configure.variants).toContain(variant);
    }

    const end = {
      operation: "end" as const,
      experiment: "checkout",
      operationId: "end-one",
    };
    const ended = {
      experiment: end.experiment,
      operationId: end.operationId,
      state: "ended",
      observedAt: now,
    };
    expect(await provider.invoke(end, now)).toEqual(ended);
    expect(await provider.invoke(end, now)).toEqual(ended);
    expect(
      await provider.invoke({ ...end, operation: "observeEnd" }, now),
    ).toEqual(ended);
    const unknownEnd = await provider.invoke(
      { operation: "end", experiment: "missing", operationId: "unknown-end" },
      now,
    );
    expect(
      unknownEnd === null ||
        (unknownEnd as { state: string }).state === "unknown",
    ).toBe(true);
    const observedUnknown = await provider.invoke(
      {
        operation: "observeEnd",
        experiment: "missing",
        operationId: "unknown-end",
      },
      now,
    );
    expect(
      observedUnknown === null ||
        (observedUnknown as { state: string }).state === "unknown",
    ).toBe(true);
    const wrongKind = await provider.invoke(
      { ...end, operation: "observeEnd", operationId: configure.operationId },
      now,
    );
    expect(
      wrongKind === null ||
        (wrongKind as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke(
        {
          operation: "observe",
          experiment: end.experiment,
          operationId: end.operationId,
        },
        now,
      ),
    ).toEqual(ended);
    expect(
      await provider.invoke({ ...end, operationId: "second-end" }, now),
    ).toMatchObject({ state: "ended", operationId: "second-end" });
    expect(
      await provider.invoke(
        {
          operation: "assignSplit",
          experiment: end.experiment,
          subject: "subject",
        },
        now,
      ),
    ).toBeNull();
    expect(
      await provider.invoke(
        { ...configure, operationId: end.operationId },
        now,
      ),
    ).toBeNull();
    expect(
      await provider.invoke(
        { ...end, operationId: configure.operationId },
        now,
      ),
    ).toBeNull();
    expect(
      await provider.invoke({ ...end, experiment: "another" }, now),
    ).toBeNull();
    const next = {
      ...configure,
      operationId: "split-two",
      allocations: [60, 40],
    };
    expect(await provider.invoke(next, now)).toMatchObject({
      operationId: "split-two",
      allocations: [60, 40],
      state: "applied",
    });
    expect(
      await provider.invoke(
        {
          operation: "observe",
          experiment: "checkout",
          operationId: "split-one",
        },
        now,
      ),
    ).toEqual(configured);
    const retryEnd = await provider.invoke(end, now);
    expect(
      retryEnd === null || (retryEnd as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke(
        {
          operation: "assignSplit",
          experiment: "checkout",
          subject: "subject",
        },
        now,
      ),
    ).toMatchObject({ operationId: "split-two" });
    const retrySplit = await provider.invoke(configure, now);
    expect(
      retrySplit === null ||
        (retrySplit as { state: string }).state === "unknown",
    ).toBe(true);
    expect(
      await provider.invoke(
        {
          operation: "assignSplit",
          experiment: "checkout",
          subject: "subject",
        },
        now,
      ),
    ).toMatchObject({ operationId: "split-two" });
  });
}
