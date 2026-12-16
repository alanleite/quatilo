import { isTag } from "@quatilo/contracts";
import { safeNamePattern } from "./catalog.ts";
import {
  type ListFilters,
  type ListPosition,
  parseCursor,
} from "./list-cursor.ts";

export type ListQuery = Readonly<{
  filters: ListFilters;
  limit: number;
  position: ListPosition | null;
}>;

export function parseListQuery(
  query: Readonly<Record<string, readonly string[]>>,
): ListQuery | null {
  const allowed = [
    "archive",
    "flow",
    "step",
    "needsMe",
    "executionStopped",
    "updatedSince",
    "tag",
    "finishedFlow",
    "limit",
    "cursor",
  ];
  if (
    Object.entries(query).some(
      ([key, values]) => !allowed.includes(key) || values.length !== 1,
    )
  )
    return null;
  const get = (name: string) => query[name]?.[0] ?? null;
  const archive = get("archive") ?? "active";
  if (archive !== "active" && archive !== "archived" && archive !== "all")
    return null;
  const flow = get("flow");
  const step = get("step");
  if (
    (flow !== null && (flow.length > 48 || !safeNamePattern.test(flow))) ||
    (step !== null &&
      (flow === null || step.length > 48 || !safeNamePattern.test(step)))
  )
    return null;
  const tag = get("tag");
  if (tag !== null && !isTag(tag)) return null;
  const finishedFlow = get("finishedFlow");
  if (
    finishedFlow !== null &&
    (finishedFlow.length > 48 || !safeNamePattern.test(finishedFlow))
  )
    return null;
  const needsMe = get("needsMe") ?? "false";
  if (needsMe !== "true" && needsMe !== "false") return null;
  const executionStopped = get("executionStopped") ?? "false";
  if (executionStopped !== "true" && executionStopped !== "false") return null;
  const updatedSince = get("updatedSince");
  if (
    updatedSince !== null &&
    (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(updatedSince) ||
      updatedSince.startsWith("0000-") ||
      !Number.isFinite(Date.parse(updatedSince)) ||
      new Date(updatedSince).toISOString().slice(0, 19) !==
        updatedSince.slice(0, 19))
  )
    return null;
  const limitText = get("limit") ?? "50";
  if (!/^[1-9]\d*$/.test(limitText)) return null;
  const limit = Number(limitText);
  if (limit > 100) return null;
  const filters: ListFilters = {
    archive,
    flow,
    step,
    needsMe: needsMe === "true",
    executionStopped: executionStopped === "true",
    updatedSince,
    tag,
    finishedFlow,
  };
  const cursor = get("cursor");
  const position = cursor === null ? null : parseCursor(cursor, filters);
  if (cursor !== null && position === null) return null;
  return { filters, limit, position };
}
