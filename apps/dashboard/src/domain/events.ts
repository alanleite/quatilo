// The events table's own filter: by who wrote a fact and by its type, over
// the facts the board holds. It combines with the timeline's filter.
import type { FactRow } from "./rows.ts";

export type EventFilter = Readonly<{
  producer: string | null;
  type: string | null;
}>;

export const noEventFilter: EventFilter = { producer: null, type: null };

export type EventFacet = Readonly<{ id: string; count: number }>;

export type EventFacets = Readonly<{
  producers: readonly EventFacet[];
  /** The types of the chosen producer's facts, or of all when none is chosen. */
  types: readonly EventFacet[];
}>;

const counted = (values: readonly string[]): readonly EventFacet[] =>
  [...Map.groupBy(values, (value) => value)]
    .map(([id, group]) => ({ id, count: group.length }))
    .toSorted((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));

/** The producers and types of `facts`, most frequent first. */
export function eventFacetsOf(
  facts: readonly FactRow[],
  filter: EventFilter,
): EventFacets {
  return {
    producers: counted(facts.map((fact) => fact.producer)),
    types: counted(
      facts
        .filter(
          (fact) =>
            filter.producer === null || fact.producer === filter.producer,
        )
        .map((fact) => fact.type),
    ),
  };
}

export const eventKeeps = (fact: FactRow, filter: EventFilter): boolean =>
  (filter.producer === null || fact.producer === filter.producer) &&
  (filter.type === null || fact.type === filter.type);

export const isEventFiltering = (filter: EventFilter): boolean =>
  filter.producer !== null || filter.type !== null;
