# Contract: the CodeHost port

```ts
type Check = { name: string; state: "passed" | "failed" | "pending" };
type PullRequest = {
  number: number;
  url: string;
  head: string;            // the head commit
  state: "open" | "closed" | "merged";
  mergeCommit: string | null; // the commit a merge made, when merged
  mergeable: boolean | null; // null: the code host has not computed it
  behind: boolean;         // only behind its base, with no conflict
  blocked: boolean;        // the code host's own rules hold it, such as a required check missing
  review: "required" | "changes-requested" | "approved" | null;
  checks: readonly Check[];
};
type Unreachable = { unreachable: string };
type MergePolicy = { method: "merge" | "squash" | "rebase"; base: string };
// Who ended a pull request, by login, and when, each null when the code host does not say (spec 112).
type PullState =
  | { state: "open" }
  | { state: "merged"; commit: string; by: string | null; at: string | null }
  | { state: "closed"; by: string | null; at: string | null };

type CodeHost = {
  problems: (repositories: readonly string[]) => Promise<readonly string[]>; // token missing, repository not on this host
  findOpen: (repository: string, branch: string, base: string) => Promise<PullRequest | null | Unreachable>;
  discover: (repository: string, branch: string, base: string) => Promise<PullRequest | null | Unreachable>;
  read: (repository: string, number: number) => Promise<PullRequest | Unreachable>;
  readState: (repository: string, number: number) => Promise<PullState | Unreachable>;
  updateBranch: (repository: string, number: number, head: string) => Promise<"updated" | { refused: string } | Unreachable>;
  merge: (repository: string, number: number, head: string, policy?: MergePolicy) => Promise<{ merged: string } | { refused: string } | { unknown: string }>;
};
```

- `merge` merges only at `head`; a head that moved is a refusal.
- `discover` also finds an already merged matching pull request and refuses ambiguous or possibly incomplete results, so the rollout gate cannot mistake an external merge for no pull request.
- `unknown`: the answer was lost or the code host failed; the caller reads before trying again.
- No value of the port, and no error it returns, holds the token.

## GitHub mapping

| Port function | GitHub call |
| ------------- | ----------- |
| `findOpen` | `GET /repos/{o}/{r}/pulls?state=open&head={o}:{branch}&base={base}`, then `read` |
| `discover` | `GET /repos/{o}/{r}/pulls?state=all&head={o}:{branch}&base={base}`, then `read` for an open pull request |
| `read` | `GET /repos/{o}/{r}/pulls/{n}`; GraphQL `reviewDecision` and `headRefOid`; `GET /repos/{o}/{r}/commits/{head}/status?per_page=100` |
| `readState` (added by [spec 112](../../112-merged-outside/spec.md)) | `GET /repos/{o}/{r}/pulls/{n}`: open; merged with `merge_commit_sha` (unreachable without it, read again at the next pass), `merged_by.login` and `merged_at`; closed with `closed_at`, then `GET /repos/{o}/{r}/issues/{n}` for `closed_by.login`, null when that read fails |
| `updateBranch` | `PUT /repos/{o}/{r}/pulls/{n}/update-branch` `{ expected_head_sha }`; 202 updated (the update may still be queued), 422 refused |
| `merge` | `PUT /repos/{o}/{r}/pulls/{n}/merge` `{ sha }` with `merge_method` only for explicit policy, and `commit_title` `<title> (#<n>)` for `squash` (spec 110); 200 merged with its `sha`, 405 refused, 409, rate limit, network failure or 5xx unknown |
| `closePullRequest` (added by [spec 110](../../110-reopen-step/spec.md)) | `POST /repos/{o}/{r}/issues/{n}/comments` `{ body }`, then `PATCH /repos/{o}/{r}/pulls/{n}` `{ state: "closed" }`; a failed comment does not stop the close |
| `deleteBranch` (added by spec 110) | `DELETE /repos/{o}/{r}/git/refs/heads/{branch}`; 204 deleted, 404 or 422 already gone |

`behind` is `mergeable_state == "behind"`; `blocked` is any state other than `clean` or `behind`, or `draft: true`; `mergeCommit` is `merge_commit_sha` when `merged`; `mergeable` is false when `mergeable_state == "dirty"`. Thus unstable, unknown, null and unrecognized states wait; behind is updated before waiting and dirty follows the existing conflict path. A status is passed on `success`, failed on `failure` or `error`, pending on `pending`. When `total_count` is above the entries read, one pending check named `more checks than were read` is added.

The GraphQL review decision is read for the same head as the REST response; an error, unknown decision or different head is unreachable. Required review and requested changes are distinct from the aggregate block; null means no review decision, not an override of the aggregate merge state.

With an explicit method the adapter first reads `GET /repos/{o}/{r}` and
`GET /repos/{o}/{r}/rules/branches/{base}` and then confirms the current pull's
base and head. A failed or incomplete preflight is a definite refusal because
the merge endpoint is never called.
