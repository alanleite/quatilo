import { expect, test } from "bun:test";
import { parseInput, valueDraft } from "../../src/domain/fields.ts";
import {
  approveGate,
  isPlanRefused,
  leavingSaves,
  reactionPlan,
  runningFor,
  stepPage,
  versionPage,
  writtenBy,
} from "../../src/domain/step-page.ts";
import {
  failedStep,
  finishedStep,
  formStep,
  ideaArtifact,
  knownComponents,
  openStep,
  pendingRevisionStep,
  readOnlyOpenStep,
  uncountedStep,
  waitingStep,
  writingStep,
} from "../../src/testing/fixtures.ts";

const run = ideaArtifact.flowRuns[0] ?? null;
const page = (step = openStep(), drafts = {}, me = "ana") =>
  stepPage(step, run, me, knownComponents, drafts);

test("versions with inputs offer sending for review, not approval", () => {
  const p = page(openStep({ anaReacted: false, which: "Two" }));
  expect(p.approve).toBeNull();
  expect(p.requestRevision?.label).toBe("Send for review");
});

test("the header names the step, its place, its version and state", () => {
  const p = page();
  expect([p.title, p.flowName, p.position, p.tag]).toEqual([
    "Shape the idea",
    "Idea",
    { index: 2, total: 2 },
    { label: "v2 · Open", tone: "purple" },
  ]);
  expect(
    stepPage(openStep(), null, "ana", knownComponents, {}).position,
  ).toBeNull();
});

test("read-only fields come first, then inputs; added and unknown fields are marked", () => {
  const p = page(openStep({ which: "Two" }));
  expect(p.fields.map((f) => [f.name, f.readOnly, f.added, f.known])).toEqual([
    ["problem", true, false, true],
    ["audience", true, false, true],
    ["confidence", true, true, false],
    ["which-partner", false, true, true],
    ["estimate", false, true, true],
  ]);
  expect(p.fields.find((f) => f.name === "which-partner")?.value).toBe("Two");
  expect(p.comments.problem?.map((c) => c.text)).toEqual(["Is this web only?"]);
  expect(p.files).toEqual([{ path: "fields.json", size: 812 }]);
  expect([p.canComment, p.canEdit]).toEqual([true, true]);
});

test("an empty required input disables sending; typing a first value enables it", () => {
  const first = { anaReacted: false };
  const empty = page(openStep({ ...first, which: null }));
  expect(empty.approve).toBeNull();
  expect(empty.requestRevision).toEqual({
    enabled: false,
    label: "Send for review",
    note: "Fill Which partner did you talk to? before you react.",
  });
  const typed = page(openStep({ ...first, which: null }), {
    "which-partner": parseInput("text", "Two", 2),
  });
  expect(typed.requestRevision).toEqual({
    enabled: true,
    label: "Send for review",
    note: null,
  });
  const stale = page(openStep({ ...first, which: null }), {
    "which-partner": parseInput("text", "Two", 1),
  });
  expect(stale.requestRevision?.enabled).toBe(false);
  const invalid = page(openStep({ ...first, which: "x" }), {
    estimate: parseInput("number", "four", 2),
  });
  expect(invalid.requestRevision).toEqual({
    enabled: false,
    label: "Send for review",
    note: "Not a number: Installments.",
  });
});

test("after a revision request the rule waits for: the person's reaction, what is missing, done and changing buttons (specs/011-reaction-feedback)", () => {
  const p = page(pendingRevisionStep());
  expect(p.feedback).toEqual({
    mine: "You sent answers for review on version 2. It is recorded and counts toward the rule.",
    status: "Still missing: 1 more person.",
  });
  expect(p.requestRevision).toEqual({
    enabled: false,
    label: "Sent for review",
    note: null,
  });
  expect(p.approve).toBeNull();
  expect(p.reactions.map((r) => [r.person, r.label, r.mine])).toEqual([
    ["ana", "Sent for review", true],
  ]);
});

test("an approval on a read-only version is done and the other button changes it", () => {
  const p = page(readOnlyOpenStep(openStep({ which: "Two, no contract yet" })));
  expect(p.feedback?.mine).toBe(
    "You approved version 2. It is recorded and counts toward the rule.",
  );
  expect([p.approve?.label, p.approve?.enabled]).toEqual(["Approved", false]);
  expect([p.requestRevision?.label, p.requestRevision?.enabled]).toEqual([
    "Request a revision instead",
    true,
  ]);
});

test("inputs changed since the reaction, saved or typed, let the person react again with them", () => {
  const saved = page(pendingRevisionStep(), {
    "which-partner": parseInput("text", "Three", 2),
  });
  expect([
    saved.requestRevision?.label,
    saved.requestRevision?.enabled,
  ]).toEqual(["Send updated answers", true]);
  const typed = page(pendingRevisionStep(), {
    estimate: parseInput("number", "4", 2),
  });
  expect(typed.requestRevision?.label).toBe("Send updated answers");
  const revision = page(pendingRevisionStep(), {
    "which-partner": parseInput("text", "", 2),
  });
  expect(revision.requestRevision?.label).toBe("Send updated answers");
  expect(revision.requestRevision?.enabled).toBe(false);
});

test("what the rule waits for names the people and the roles still missing", () => {
  const missing = page({
    ...openStep({ anaReacted: false }),
    rule: {
      ...openStep().rule,
      counted: ["ana"],
      missingRoles: ["engineering"],
    },
  });
  expect(missing.feedback).toEqual({
    mine: null,
    status:
      "Still missing: 1 more person and the role engineering. Fill Which partner did you talk to? before sending for review.",
  });
  const nobody = page({
    ...openStep({ anaReacted: false }),
    rule: {
      ...openStep().rule,
      minPeople: 3,
      counted: [],
      missingRoles: ["product", "engineering", "analyst"],
    },
  });
  expect(nobody.feedback?.status).toBe(
    "Still missing: 3 more people and the roles product, engineering and analyst. Fill Which partner did you talk to? before sending for review.",
  );
  const uncounted = page(uncountedStep());
  expect(uncounted.feedback).toEqual({
    mine: "You approved version 2. It is recorded but does not count toward the rule: you hold none of its roles.",
    status:
      "Still missing: 2 more people and the roles product and engineering.",
  });
});

test("required inputs remain visible when the reaction rule is met", () => {
  const step = openStep({ anaReacted: false });
  const result = page({
    ...step,
    rule: {
      ...step.rule,
      counted: ["ana", "bea"],
      missingRoles: [],
      met: true,
    },
  });
  expect(result.feedback?.status).toBe(
    "Fill Which partner did you talk to? before sending for review.",
  );
  expect(result.requestRevision?.enabled).toBe(false);
});

test("a writing step says the rule is met and AI writes the next version; other states say nothing", () => {
  expect(page(writingStep()).feedback).toEqual({
    mine: "You approved version 2. It is recorded and counts toward the rule.",
    status: "The rule is met with a revision request: AI is writing version 3.",
  });
  for (const s of [failedStep(), finishedStep(), waitingStep()])
    expect(page(s).feedback).toBeNull();
});

test("a skill-free form step offers Approve exactly when Studio lists it, never a revision", () => {
  const form = (input: string | null, drafts = {}) =>
    stepPage(formStep(input), run, "ana", knownComponents, drafts);
  expect([form(null).approve, form(null).requestRevision]).toEqual([
    null,
    null,
  ]);
  expect(
    form(null, { idea: parseInput("textarea", "An idea", 1) }).approve,
  ).toBeNull();
  const saved = form("An idea");
  expect(saved.approve).toEqual({
    enabled: true,
    label: "Approve",
    note: null,
  });
  expect([saved.requestRevision, saved.approveNote]).toEqual([null, null]);
  expect(
    form("An idea", { idea: parseInput("textarea", "", 1) }).approve,
  ).toEqual({
    enabled: false,
    label: "Approve",
    note: "Fill What is the idea? before you react.",
  });
});

test("approving a skill-free form step saves the changed input first", () => {
  const drafts = { idea: parseInput("textarea", "A better idea", 1) };
  const p = stepPage(formStep("An idea"), run, "ana", knownComponents, drafts);
  expect(p.approve?.enabled).toBe(true);
  expect(reactionPlan(p, drafts, "approve")).toEqual({
    saves: [{ field: "idea", value: "A better idea" }],
    react: "approve",
    version: 1,
  });
});

test("leaving the page saves each valid input typed on the shown version that Studio does not hold yet", () => {
  const step = openStep({ which: "Two", estimate: null });
  const drafts = {
    "which-partner": parseInput("text", "Three", 2),
    estimate: parseInput("number", "4", 2),
    idea: parseInput("textarea", "Typed on another version", 1),
  };
  expect(leavingSaves(page(step, drafts), drafts)).toEqual([
    { field: "which-partner", value: "Three" },
    { field: "estimate", value: 4 },
  ]);
  const invalidOrSaved = {
    "which-partner": parseInput("text", "Two", 2),
    estimate: parseInput("number", "four", 2),
  };
  expect(leavingSaves(page(step, invalidOrSaved), invalidOrSaved)).toEqual([]);
  const cleared = { "which-partner": parseInput("text", "", 2) };
  expect(leavingSaves(page(step, cleared), cleared)).toEqual([
    { field: "which-partner", value: null },
  ]);
  const closed = { ...step, actions: ["comment" as const] };
  expect(leavingSaves(page(closed, drafts), drafts)).toEqual([]);
});

test("a skill-free form step keeps the role gate: without a rule role Approve gives way to the reason", () => {
  const data = formStep("An idea");
  const p = stepPage(
    { ...data, callerRoles: [], rule: { ...data.rule, roles: ["product"] } },
    run,
    "dan",
    knownComponents,
    {},
  );
  expect(p.approve).toBeNull();
  expect(p.approveNote).toBe(
    "You cannot approve this step: it needs one of the roles product.",
  );
});

test("the rule's progress and each person's last reaction, the caller's marked", () => {
  const p = page();
  expect(p.rule).toEqual({
    counted: 2,
    minPeople: 2,
    roles: [
      { role: "product", met: true },
      { role: "engineering", met: true },
    ],
    met: false,
  });
  expect(p.reactions.map((r) => [r.person, r.label, r.counts, r.mine])).toEqual(
    [
      ["bea", "Sent for review", true, false],
      ["ana", "Approved", true, true],
    ],
  );
  const half = page({
    ...openStep(),
    rule: {
      ...openStep().rule,
      counted: ["ana"],
      missingRoles: ["engineering"],
    },
  });
  expect(half.rule.roles).toEqual([
    { role: "product", met: true },
    { role: "engineering", met: false },
  ]);
});

test("a banner for each state that is not open", () => {
  expect(page().banner).toBeNull();
  expect(page(writingStep()).banner).toEqual({
    kind: "writing",
    text: "AI is writing version 3. The page shows it when it arrives.",
    startedAt: "2026-12-08T12:00:00.000Z",
    runner: "Runner runner-b took it.",
    retry: "Trying again: attempt 2 of 3.",
  });
  const writing = page(writingStep());
  expect([
    writing.approve,
    writing.requestRevision,
    writing.canComment,
  ]).toEqual([null, null, false]);
  expect(page(failedStep()).banner).toEqual({
    kind: "failed",
    text: "AI could not write version 3 in 3 attempts.",
    problems: ["fields.json: the field problem has no value"],
    retry: true,
  });
  expect(page(waitingStep()).banner?.kind).toBe("waiting");
  expect(page(waitingStep()).fields).toEqual([]);
  const done = page(finishedStep());
  expect(done.banner).toEqual({
    kind: "finished",
    text: "Finished with version 1.",
  });
  expect(done.version).toBe(1);
  expect(done.fields.map((f) => f.name)).toEqual(["idea"]);
  expect(done.approvals.map((a) => [a.person, a.counts])).toEqual([
    ["ana", true],
  ]);
  expect(done.comments.idea?.map((c) => c.text)).toEqual([
    "Clear enough to shape.",
  ]);
  expect(done.approvedInputs).toEqual({
    idea: [{ person: "ana", value: "Installments by Pix" }],
  });
  expect(done.history).toEqual([
    { number: 1, writtenBy: null, comments: 1, reactions: 1, approved: true },
  ]);
});

test("the history lists earlier versions with their counts and the model that wrote each", () => {
  expect(page().history).toEqual([
    {
      number: 1,
      writtenBy:
        "Written by openrouter/anthropic/claude-haiku-5.5 · thinking low",
      comments: 1,
      reactions: 1,
      approved: false,
    },
  ]);
});

test("the shown version says which model wrote it and, on the fallback, why", () => {
  expect(page().writtenBy).toBe(
    "Written by opencode-go/claude-haiku-5-5 · thinking low · on the fallback model: usage limit",
  );
  expect(
    stepPage(finishedStep(), run, "ana", knownComponents, {}).writtenBy,
  ).toBeNull();
});

test("what ran reads as words: no thinking, each fallback reason, and an unknown one", () => {
  const ran = { model: "openai/gpt-5.5", thinking: null, fallback: null };
  expect(writtenBy(ran)).toBe("Written by openai/gpt-5.5");
  expect(writtenBy(null)).toBeNull();
  expect(writtenBy(undefined)).toBeNull();
  expect(
    [
      "credential-refused",
      "usage-limit",
      "rate-limit",
      "provider-unavailable",
      "brand-new-reason",
    ].map((fallback) => writtenBy({ ...ran, fallback })),
  ).toEqual([
    "Written by openai/gpt-5.5 · on the fallback model: credential refused",
    "Written by openai/gpt-5.5 · on the fallback model: usage limit",
    "Written by openai/gpt-5.5 · on the fallback model: rate limit",
    "Written by openai/gpt-5.5 · on the fallback model: provider unavailable",
    "Written by openai/gpt-5.5 · on the fallback model: brand new reason",
  ]);
});

test("a reaction first saves every changed input of the shown version, then reacts (CI-002)", () => {
  const step = openStep({ which: "Two", estimate: 4 });
  const drafts = {
    "which-partner": parseInput("text", "Three", 2),
    estimate: parseInput("number", "4", 2),
    old: parseInput("text", "from version 1", 1),
  };
  const p = page(step, drafts);
  expect(reactionPlan(p, drafts, "approve")).toEqual({
    saves: [{ field: "which-partner", value: "Three" }],
    react: "approve",
    version: 2,
  });
  const cleared = { estimate: parseInput("number", "", 2) };
  expect(
    reactionPlan(page(step, cleared), cleared, "request-revision"),
  ).toEqual({
    saves: [{ field: "estimate", value: null }],
    react: "request-revision",
    version: 2,
  });
  const fromOther = { "which-partner": parseInput("text", "Typed on v1", 1) };
  expect(reactionPlan(page(step, fromOther), fromOther, "approve")).toEqual({
    saves: [],
    react: "approve",
    version: 2,
  });
});

test("a reaction with an invalid input, or no version, is refused before anything is sent", () => {
  const drafts = { estimate: parseInput("number", "four", 2) };
  const refused = reactionPlan(page(openStep(), drafts), drafts, "approve");
  expect(isPlanRefused(refused)).toBe(true);
  expect(isPlanRefused(reactionPlan(page(waitingStep()), {}, "approve"))).toBe(
    true,
  );
});

test("a reaction saves a custom component's JSON draft without converting it", () => {
  const original = openStep();
  if (!original.current) throw new Error("missing current version");
  const step = {
    ...original,
    current: {
      ...original.current,
      fields: [
        {
          name: "position",
          component: "position-picker",
          props: {},
          required: false,
          readOnly: false,
          input: null,
        },
      ],
    },
  };
  const value = { coordinates: [0, 1], confirmed: false };
  const drafts = { position: valueDraft(value, original.current.number) };
  expect(reactionPlan(page(step, drafts), drafts, "request-revision")).toEqual({
    saves: [{ field: "position", value }],
    react: "request-revision",
    version: original.current.number,
  });
});

test("an earlier version shows everyone's inputs, comments, reactions and files", () => {
  const v = versionPage(openStep(), 1, knownComponents, "ana");
  expect(v?.fields.map((f) => [f.view.name, f.inputs])).toEqual([
    ["problem", []],
    ["audience", []],
    [
      "which-partner",
      [
        { person: "ana", value: "None yet" },
        { person: "bea", value: "Ask finance" },
      ],
    ],
  ]);
  expect(v?.comments.audience?.map((c) => c.person)).toEqual(["ana"]);
  expect(v?.reactions.map((r) => [r.person, r.label, r.mine])).toEqual([
    ["ana", "Requested a revision", true],
  ]);
  expect(v?.files.map((f) => f.path)).toEqual(["fields.json", "idea.md"]);
  expect(versionPage(openStep(), 9, knownComponents, "ana")).toBeNull();
});

test("a writing round with no Runner yet, on its first attempt, says it waits and does not mention a retry (spec 012)", () => {
  const step = writingStep();
  const banner = page({
    ...step,
    round: {
      ...(step.round as NonNullable<typeof step.round>),
      attempt: 1,
      runner: null,
    },
  }).banner;
  expect(banner).toMatchObject({
    kind: "writing",
    runner: "Waiting for a Runner to take it.",
    retry: null,
  });
});

test("the running time counts from the round's start and never goes below zero (spec 012, FR-007)", () => {
  const start = "2026-12-08T12:00:00.000Z";
  const at = (s: number) => Date.parse(start) + s * 1000;
  expect(runningFor(start, at(0))).toBe("Running for 0 s.");
  expect(runningFor(start, at(42.9))).toBe("Running for 42 s.");
  expect(runningFor(start, at(125))).toBe("Running for 2 min 5 s.");
  expect(runningFor(start, at(-3))).toBe("Running for 0 s.");
  expect(runningFor(null, at(10))).toBe("Running.");
});

test("the approve gate: no caller roles keeps today's button", () => {
  expect(approveGate(openStep(), "ana")).toEqual({ shown: true, note: null });
});

test("the approve gate: the caller's own approval on the current version hides the button", () => {
  expect(
    approveGate({ ...openStep(), callerRoles: ["product"] }, "ana"),
  ).toEqual({ shown: false, note: "You approved version 2" });
});

test("the approve gate: a caller without one of the rule's roles cannot approve", () => {
  const step = { ...openStep({ anaReacted: false }), callerRoles: [] };
  expect(approveGate(step, "dan")).toEqual({
    shown: false,
    note: "You cannot approve this step: it needs one of the roles product, engineering.",
  });
});

test("the approve gate: a caller with a rule role, or a rule without roles, sees the button", () => {
  const step = {
    ...openStep({ anaReacted: false }),
    callerRoles: ["engineering"],
  };
  expect(approveGate(step, "caio")).toEqual({ shown: true, note: null });
  const free = {
    ...step,
    callerRoles: [],
    rule: { ...step.rule, roles: [] },
  };
  expect(approveGate(free, "dan")).toEqual({ shown: true, note: null });
});

test("the step page hides Approve and gives the note when the gate closes", () => {
  const step = { ...readOnlyOpenStep(), callerRoles: ["product"] };
  const p = page(step);
  expect(p.approve).toBeNull();
  expect(p.approveNote).toBe("You approved version 2");
  const without = page({ ...step, callerRoles: undefined });
  expect(without.approve?.label).toBe("Approved");
  expect(without.approveNote).toBeNull();
});
