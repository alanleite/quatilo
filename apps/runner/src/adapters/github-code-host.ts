// The CodeHost port on GitHub's REST API (specs/015-runner-repositories,
// research R11): lists the open pull request from the branch to the base and
// opens one when there is none; asked to, it sets the title and body of one it
// found (specs/110-reopen-step). The token is read from its file at each
// call. `apiUrl` is https://api.github.com by default; GitHub Enterprise, or
// a local stand-in in tests, names another.
import { readFileSync } from "node:fs";
import type { TokenProvider } from "@quatilo/github-auth";
import { ownerAndName, type PullRequestResult } from "../domain/code.ts";
import type { CodeHost } from "../ports.ts";

const requestLimitMs = 30_000;

type Pull = { number?: unknown; html_url?: unknown };

const asPull = (
  value: unknown,
): Readonly<{ number: number; url: string }> | null => {
  const pull = value as Pull | null;
  return typeof pull?.number === "number" &&
    Number.isInteger(pull.number) &&
    pull.number > 0 &&
    typeof pull.html_url === "string" &&
    pull.html_url !== ""
    ? { number: pull.number, url: pull.html_url }
    : null;
};

export function createGitHubCodeHost(
  input: Readonly<
    { apiUrl: string } & (
      | { tokenFile: string; credential?: never }
      | { credential: TokenProvider; tokenFile?: never }
    )
  >,
): CodeHost {
  const api = input.apiUrl.replace(/\/+$/, "");
  return {
    ensurePullRequest: async ({
      repository,
      branch,
      base,
      title,
      body,
      update,
    }): Promise<PullRequestResult> => {
      const failed = (reason: string): PullRequestResult => ({
        kind: "failed",
        reason,
      });
      const named = ownerAndName(repository);
      if (named === null)
        return failed(`no owner and name in the repository ${repository}`);
      const headers = async (): Promise<Record<string, string> | string> => {
        let token: string;
        if (input.credential !== undefined) {
          const answer = await input.credential.get();
          if ("failed" in answer)
            return "the code host credential is unavailable";
          token = answer.token;
        } else {
          try {
            token = (
              readFileSync(input.tokenFile, "utf8").split("\n")[0] ?? ""
            ).trim();
          } catch {
            return "the code host token's file cannot be read";
          }
        }
        return token === ""
          ? input.credential
            ? "the code host credential is unavailable"
            : "the code host token's file is empty"
          : {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "quatilo-runner",
            };
      };
      const pulls = `${api}/repos/${encodeURIComponent(named.owner)}/${encodeURIComponent(named.name)}/pulls`;
      const list = async (): Promise<
        Readonly<{ number: number; url: string }> | null | string
      > => {
        const query = new URLSearchParams({
          state: "open",
          head: `${named.owner}:${branch}`,
          base,
        });
        try {
          const current = await headers();
          if (typeof current === "string") return current;
          const answer = await fetch(`${pulls}?${query}`, {
            headers: current,
            redirect: "error",
            signal: AbortSignal.timeout(requestLimitMs),
          });
          if (answer.status === 401) input.credential?.invalidate();
          if (!answer.ok)
            return `listing pull requests answered ${answer.status}`;
          const found = (await answer.json()) as unknown;
          if (!Array.isArray(found))
            return "listing pull requests answered no list";
          return found.length === 0
            ? null
            : (asPull(found[0]) ??
                "a listed pull request has no number or address");
        } catch {
          return "listing pull requests failed";
        }
      };
      // Sets the title and body of a pull request found open, when asked
      // (spec 110). A refused or failed update keeps the pull request as it
      // was: the step's code is pushed and its pull request is open, so the
      // text alone never fails it.
      const found = async (
        pull: Readonly<{ number: number; url: string }>,
      ): Promise<PullRequestResult> => {
        if (update === true)
          try {
            const current = await headers();
            if (typeof current !== "string") {
              const answer = await fetch(`${pulls}/${pull.number}`, {
                method: "PATCH",
                headers: { ...current, "Content-Type": "application/json" },
                body: JSON.stringify({ title, body }),
                redirect: "error",
                signal: AbortSignal.timeout(requestLimitMs),
              });
              if (answer.status === 401) input.credential?.invalidate();
              await answer.body?.cancel();
            }
          } catch {
            // The update failed; the pull request stays as it was.
          }
        return { kind: "found", ...pull };
      };
      const listed = await list();
      if (typeof listed === "string") return failed(listed);
      if (listed !== null) return found(listed);
      try {
        const current = await headers();
        if (typeof current === "string") return failed(current);
        const answer = await fetch(pulls, {
          method: "POST",
          headers: { ...current, "Content-Type": "application/json" },
          body: JSON.stringify({ title, head: branch, base, body }),
          redirect: "error",
          signal: AbortSignal.timeout(requestLimitMs),
        });
        if (answer.status === 401) input.credential?.invalidate();
        if (answer.status === 201) {
          const opened = asPull(await answer.json());
          return opened === null
            ? failed("the opened pull request has no number or address")
            : { kind: "opened", ...opened };
        }
        // 422: someone opened it meanwhile, or GitHub refuses it; list again.
        if (answer.status === 422) {
          const again = await list();
          if (typeof again === "string") return failed(again);
          if (again !== null) return found(again);
        }
        return failed(`opening the pull request answered ${answer.status}`);
      } catch {
        return failed("opening the pull request failed");
      }
    },
  };
}
