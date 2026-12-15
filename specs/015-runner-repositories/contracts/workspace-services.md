# Contract: `services/` in the workspace, and the Runner's configuration

## A service file

One YAML file per service, any name ending in `.yaml` or `.yml`, directly in the workspace's `services/` folder. The schema and the validation of the whole folder live in `packages/contracts` (`src/domain/workspace/services.ts`), so the Runner and, later, the Orchestrator read services the same way (spec FR-003). Reading the files and parsing YAML stay in each component's adapters.

```yaml
version: 1
id: checkout-web
repository: https://github.com/example/checkout-web.git
branch: main
dependsOn: [payments-api]
```

| Key | Required | Rule |
| --- | -------- | ---- |
| `version` | yes | `1` |
| `id` | yes | A safe name: lowercase letters, digits and hyphens, at most 64 characters, starting with a letter or digit; it names the working tree, `/run/repos/<id>` |
| `repository` | yes | Where Git reaches it, used as Git takes it: an HTTPS URL, an SSH address, or a local path, as in the tests; 1 to 2048 characters, no whitespace or control character, not starting with `-`, and no credentials in a URL, such as `https://user:token@host/...`, since the Runner sends the token itself |
| `branch` | yes | The base branch, with the branch rule of the request's `code.branch` |
| `dependsOn` | no | Ids of other services, no repeats; default `[]` |
| `merge` | no | `{ method: merge \| squash \| rebase }` when the Orchestrator should use an explicit method; omitted uses the code host's default |
| `signedCommits` | no | Boolean. `true` requires [GitHub App signing](../../099-github-signed-commits/contracts/signing.md) on code publication; omission and `false` use ordinary publication |

Any other key refuses the file: `metrics` and `environments`, which [Workspace](../../../docs/product/workspace.md) illustrates, come with the deploy in a later delivery.

The folder is refused as a whole, with every problem listed, when a file is not valid YAML or breaks the table, two files have the same `id` or the same `repository`, a `dependsOn` names an id no service has, or the dependencies form a cycle. A folder with no service file, or no folder, declares no service: a code request is then refused.

The Runner reads `services/` each time it validates a code request, never for an artifact session.

## The Runner's configuration

The configuration's optional `code` object enables code sessions. Without it, every code request is refused with `request-invalid`.

```json
{
  "code": {
    "tokenFile": "/Users/me/.quatilo/github-token",
    "cacheFolder": "/Users/me/quatilo/repositories",
    "apiUrl": "https://api.github.com"
  }
}
```

| Key | Rule |
| --- | ---- |
| `tokenFile` | Absolute path of a readable file holding the fine-grained token on its first line. It must not lie inside the runs folder, the credentials folder or the workspace |
| `cacheFolder` | Absolute path of an existing folder for the cached clones, one per repository. It must not lie inside the runs folder, the credentials folder or the workspace |

With `code` configured, the runs folder must not lie inside the credentials folder or the workspace either: a container mounts those whole, and the run folders hold each repository's Git data.
| `apiUrl` | The code host's API, `https://api.github.com` by default; another URL serves GitHub Enterprise or a local stand-in in tests |

An invalid `code` object, a missing token file or cache folder, either inside a mounted folder once links are resolved (real paths compared), or a machine Git older than 2.32 refuses the configuration with exit code 2, before anything starts.
