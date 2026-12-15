// The page's screens as hash routes (specs/008-studio-web/contracts/web.md,
// with Home, stages and How it works from
// specs/014-app-cycle-view/contracts/navigation.md, and the artifacts list's
// filters from specs/070-studio-web-parity/contracts/web.md).
import {
  allActive,
  filtersFromSearch,
  filtersSearch,
  type ListFilters,
} from "./artifact-list.ts";

export type Route =
  | Readonly<{ screen: "sign-in" }>
  | Readonly<{ screen: "home" }>
  | Readonly<{ screen: "artifacts"; filters?: ListFilters }>
  | Readonly<{ screen: "how-it-works" }>
  | Readonly<{ screen: "stage"; stage: string; section: string | null }>
  | Readonly<{ screen: "artifact"; id: string }>
  | Readonly<{ screen: "execution"; id: string }>
  | Readonly<{ screen: "launch"; id: string; launch: string }>
  | Readonly<{ screen: "step"; flowRun: string; step: string }>
  | Readonly<{
      screen: "version";
      flowRun: string;
      step: string;
      number: number;
    }>;

const segment = (text: string): string | undefined => {
  try {
    const decoded = decodeURIComponent(text);
    return decoded === "" ? undefined : decoded;
  } catch {
    return undefined;
  }
};

/** The route of a hash such as `#/flow-runs/r1/steps/shape`; anything unknown is Home. */
export function parseRoute(hash: string): Route {
  const [path = "", search = ""] = hash.replace(/^#/, "").split("?", 2);
  const parts = path
    .split("/")
    .filter((p) => p !== "")
    .map(segment);
  if (parts.some((p) => p === undefined)) return { screen: "home" };
  const [a, b, c, d, e, f] = parts as string[];
  if (parts.length === 1 && a === "sign-in") return { screen: "sign-in" };
  if (parts.length === 1 && a === "artifacts")
    return { screen: "artifacts", filters: filtersFromSearch(search) };
  if (parts.length === 1 && a === "archived")
    return {
      screen: "artifacts",
      filters: { ...allActive, archive: "archived" },
    };
  if (parts.length === 1 && a === "how-it-works")
    return { screen: "how-it-works" };
  if (a === "stages" && b !== undefined && parts.length <= 3)
    return { screen: "stage", stage: b, section: c ?? null };
  if (parts.length === 2 && a === "artifacts" && b !== undefined)
    return { screen: "artifact", id: b };
  if (
    parts.length === 3 &&
    a === "artifacts" &&
    b !== undefined &&
    c === "execution"
  )
    return { screen: "execution", id: b };
  if (
    parts.length === 4 &&
    a === "artifacts" &&
    b !== undefined &&
    c === "launches" &&
    d !== undefined
  )
    return { screen: "launch", id: b, launch: d };
  if (
    a === "flow-runs" &&
    b !== undefined &&
    c === "steps" &&
    d !== undefined
  ) {
    if (parts.length === 4) return { screen: "step", flowRun: b, step: d };
    const number = Number(f);
    if (
      parts.length === 6 &&
      e === "versions" &&
      Number.isInteger(number) &&
      number > 0
    )
      return { screen: "version", flowRun: b, step: d, number };
  }
  return { screen: "home" };
}

const enc = encodeURIComponent;

export function formatRoute(route: Route): string {
  switch (route.screen) {
    case "sign-in":
      return "#/sign-in";
    case "home":
      return "#/";
    case "artifacts":
      return `#/artifacts${filtersSearch(route.filters ?? allActive)}`;
    case "how-it-works":
      return "#/how-it-works";
    case "stage":
      return route.section === null
        ? `#/stages/${enc(route.stage)}`
        : `#/stages/${enc(route.stage)}/${enc(route.section)}`;
    case "artifact":
      return `#/artifacts/${enc(route.id)}`;
    case "execution":
      return `#/artifacts/${enc(route.id)}/execution`;
    case "launch":
      return `#/artifacts/${enc(route.id)}/launches/${enc(route.launch)}`;
    case "step":
      return `#/flow-runs/${enc(route.flowRun)}/steps/${enc(route.step)}`;
    case "version":
      return `#/flow-runs/${enc(route.flowRun)}/steps/${enc(route.step)}/versions/${route.number}`;
  }
}
