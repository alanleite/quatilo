// The CodeHost contract (specs/015-runner-repositories, research R11): run on
// the in-memory fake and, in test/integration, on the GitHub adapter against
// a local stand-in of GitHub's API, since no test reaches GitHub.
import { describe, expect, test } from "bun:test";
import type { CodeHost } from "../ports.ts";

export type CodeHostHarness = Readonly<{
  host: CodeHost;
  /** A repository address the host knows, as a service declares it. */
  repository: (owner: string, name: string) => string;
  /** A host that answers every request with a server error. */
  failing: () => CodeHost;
  /** The open pull requests of a repository the host holds. */
  pulls: (
    repository: string,
  ) => Promise<
    readonly Readonly<{ number: number; head: string; base: string }>[]
  >;
}>;

const text = { title: "Quatilo: quatilo/art-1", body: "Opened by the Runner." };

export function codeHostSuite(
  name: string,
  setup: () => Promise<CodeHostHarness>,
) {
  describe(`code host contract: ${name}`, () => {
    test("opens a pull request when none exists, and finds the same one after", async () => {
      const h = await setup();
      const repository = h.repository("acme", "shop");
      const first = await h.host.ensurePullRequest({
        repository,
        branch: "quatilo/art-1",
        base: "main",
        ...text,
      });
      if (first.kind === "failed") throw new Error(first.reason);
      expect(first.kind).toBe("opened");
      const again = await h.host.ensurePullRequest({
        repository,
        branch: "quatilo/art-1",
        base: "main",
        ...text,
      });
      expect(again).toEqual({
        kind: "found",
        number: first.number,
        url: first.url,
      });
      expect(await h.pulls(repository)).toEqual([
        { number: first.number, head: "quatilo/art-1", base: "main" },
      ]);
    });

    test("each repository and each base has its own pull request", async () => {
      const h = await setup();
      const shop = h.repository("acme", "shop");
      const api = h.repository("acme", "api");
      const a = await h.host.ensurePullRequest({
        repository: shop,
        branch: "quatilo/art-1",
        base: "main",
        ...text,
      });
      const b = await h.host.ensurePullRequest({
        repository: api,
        branch: "quatilo/art-1",
        base: "main",
        ...text,
      });
      const c = await h.host.ensurePullRequest({
        repository: shop,
        branch: "quatilo/art-1",
        base: "develop",
        ...text,
      });
      expect([a.kind, b.kind, c.kind]).toEqual(["opened", "opened", "opened"]);
      expect((await h.pulls(shop)).length).toBe(2);
      expect((await h.pulls(api)).length).toBe(1);
    });

    test("a host that fails answers failed, never a pull request", async () => {
      const h = await setup();
      const result = await h.failing().ensurePullRequest({
        repository: h.repository("acme", "shop"),
        branch: "quatilo/art-1",
        base: "main",
        ...text,
      });
      expect(result.kind).toBe("failed");
    });
  });
}
