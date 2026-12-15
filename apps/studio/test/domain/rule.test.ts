// The rule, with values (User Story 2, SC-002, CI-003).
import { describe, expect, test } from "bun:test";
import { type Counted, counts, progress } from "../../src/domain/rule.ts";

const rule = { minPeople: 2, roles: ["product", "engineering"] };
const r = (
  person: string,
  kind: Counted["kind"],
  roles: string[],
): Counted => ({
  person,
  kind,
  roles,
  counts: counts(rule, roles),
});

describe("the rule", () => {
  test("one person with both roles does not meet a minimum of two", () => {
    expect(
      progress(rule, [r("caio", "approve", ["engineering", "product"])]),
    ).toEqual({
      counted: ["caio"],
      missingRoles: [],
      met: false,
      outcome: null,
    });
  });

  test("one person per role meets it; all approvals finish", () => {
    expect(
      progress(rule, [
        r("ana", "approve", ["product"]),
        r("bea", "approve", ["engineering"]),
      ]),
    ).toMatchObject({
      met: true,
      outcome: "finished",
    });
  });

  test("two people, one holding both roles, meet it", () => {
    expect(
      progress(rule, [
        r("caio", "approve", ["engineering", "product"]),
        r("ana", "approve", ["product"]),
      ]).met,
    ).toBe(true);
  });

  test("two people of one role leave the other role missing", () => {
    expect(
      progress(rule, [
        r("ana", "approve", ["product"]),
        r("dan", "approve", ["product"]),
      ]),
    ).toMatchObject({
      met: false,
      missingRoles: ["engineering"],
    });
  });

  test("a reaction without a required role is not counted and does not hold the step", () => {
    const outsider = r("zoe", "request-revision", ["design"]);
    expect(outsider.counts).toBe(false);
    expect(
      progress(rule, [
        outsider,
        r("ana", "approve", ["product"]),
        r("bea", "approve", ["engineering"]),
      ]),
    ).toMatchObject({
      counted: ["ana", "bea"],
      met: true,
      outcome: "finished",
    });
  });

  test("once met, one counted revision request asks for a revision", () => {
    expect(
      progress(rule, [
        r("ana", "request-revision", ["product"]),
        r("bea", "approve", ["engineering"]),
      ]).outcome,
    ).toBe("revision");
  });

  test("only a person's last reaction counts", () => {
    expect(
      progress(rule, [
        r("ana", "request-revision", ["product"]),
        r("ana", "approve", ["product"]),
        r("bea", "approve", ["engineering"]),
      ]),
    ).toMatchObject({ counted: ["ana", "bea"], outcome: "finished" });
  });

  test("a rule with no roles counts anyone", () => {
    const open = { minPeople: 1, roles: [] };
    expect(counts(open, [])).toBe(true);
    expect(
      progress(open, [
        { person: "dan", kind: "approve", roles: [], counts: true },
      ]).outcome,
    ).toBe("finished");
  });
});
