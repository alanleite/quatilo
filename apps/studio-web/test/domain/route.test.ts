import { expect, test } from "bun:test";
import { allActive } from "../../src/domain/artifact-list.ts";
import { formatRoute, parseRoute, type Route } from "../../src/domain/route.ts";

const routes: Route[] = [
  { screen: "sign-in" },
  { screen: "home" },
  { screen: "artifacts", filters: allActive },
  {
    screen: "artifacts",
    filters: {
      archive: "all",
      flow: "idea flow",
      step: "frame",
      needsMe: true,
      stopped: false,
      changed: "7d",
    },
  },
  { screen: "how-it-works" },
  { screen: "stage", stage: "upstream", section: null },
  { screen: "stage", stage: "upstream", section: "specs" },
  { screen: "artifact", id: "a1" },
  { screen: "execution", id: "a 1" },
  { screen: "launch", id: "a 1", launch: "launch/1" },
  { screen: "step", flowRun: "r 1", step: "shape" },
  { screen: "version", flowRun: "r1", step: "shape", number: 2 },
];

test("every route formats to a hash that parses back to it", () => {
  for (const route of routes)
    expect(parseRoute(formatRoute(route))).toEqual(route);
  expect(formatRoute({ screen: "step", flowRun: "r 1", step: "shape" })).toBe(
    "#/flow-runs/r%201/steps/shape",
  );
  expect(formatRoute({ screen: "home" })).toBe("#/");
  expect(formatRoute({ screen: "artifacts" })).toBe("#/artifacts");
  expect(
    formatRoute({
      screen: "artifacts",
      filters: { ...allActive, archive: "archived", needsMe: true },
    }),
  ).toBe("#/artifacts?archive=archived&needsMe=true");
});

test("the archived address opens the list with Archived chosen, and odd filters read as their default", () => {
  expect(parseRoute("#/archived")).toEqual({
    screen: "artifacts",
    filters: { ...allActive, archive: "archived" },
  });
  expect(
    parseRoute("#/artifacts?archive=old&step=s&needsMe=yes&changed=1y"),
  ).toEqual({ screen: "artifacts", filters: allActive });
});

test("an unknown, partial or malformed hash is Home", () => {
  for (const hash of [
    "",
    "#",
    "#/nothing",
    "#/stages",
    "#/stages/a/b/c",
    "#/flow-runs/r1",
    "#/flow-runs/r1/steps/s/versions/0",
    "#/flow-runs/r1/steps/s/versions/x",
    "#/flow-runs/r1/steps/s/extra",
    "#/artifacts/%E0%A4%A",
  ])
    expect(parseRoute(hash)).toEqual({ screen: "home" });
});
