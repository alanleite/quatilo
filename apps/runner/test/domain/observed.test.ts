// Following the pages of OpenCode's lists: the run's child sessions and a
// session's messages are read to the last page, never only the first.
import { describe, expect, test } from "bun:test";
import { allPages, type ListPage } from "../../src/domain/observed.ts";

/** A server list of `items` in pages of `size`, as OpenCode returns them. */
const pagedList = (items: readonly string[], size: number) => {
  const asked: (string | null)[] = [];
  const page = async (
    cursor: string | null,
  ): Promise<ListPage<string> | "failed"> => {
    asked.push(cursor);
    const from = cursor === null ? 0 : Number(cursor.slice("after-".length));
    const data = items.slice(from, from + size);
    // Like OpenCode, a next cursor comes with every page that is not empty.
    return {
      data,
      cursor: { next: data.length > 0 ? `after-${from + size}` : null },
    };
  };
  return { page, asked };
};

describe("allPages", () => {
  test("follows each next cursor until an empty page", async () => {
    const items = Array.from({ length: 450 }, (_, i) => `ses_${i}`);
    const list = pagedList(items, 200);
    expect(await allPages(list.page)).toEqual(items);
    expect(list.asked).toEqual([null, "after-200", "after-400", "after-600"]);
  });

  test("a page without a next cursor ends the list", async () => {
    expect(
      await allPages(async () => ({ data: ["ses_a", "ses_b"], cursor: null })),
    ).toEqual(["ses_a", "ses_b"]);
    expect(await allPages(async () => ({ data: ["ses_a"] }))).toEqual([
      "ses_a",
    ]);
  });

  test("an empty first page gives an empty list", async () => {
    expect(await pagedList([], 200).page(null)).toEqual({
      data: [],
      cursor: { next: null },
    });
    expect(await allPages(pagedList([], 200).page)).toEqual([]);
  });

  test("a page that cannot be read fails the whole list", async () => {
    const list = pagedList(["ses_a", "ses_b", "ses_c"], 2);
    expect(
      await allPages(async (cursor) =>
        cursor === null ? list.page(cursor) : "failed",
      ),
    ).toBe("failed");
  });
});
