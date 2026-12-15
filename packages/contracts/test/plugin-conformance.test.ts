import { expect, test } from "bun:test";
import { effectValuesMatch } from "../src/testing/index";

test("conformance rejects mismatched exposure and experiment variants", () => {
  expect(effectValuesMatch({ percentage: 100 }, { percentage: 0 })).toBe(false);
  expect(
    effectValuesMatch({ variants: ["a", "b"] }, { variants: ["a", "c"] }),
  ).toBe(false);
  expect(effectValuesMatch({ percentage: 100 }, { percentage: 100 })).toBe(
    true,
  );
});
