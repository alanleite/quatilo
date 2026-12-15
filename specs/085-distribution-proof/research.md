# Research: Distribution proof

- Failed run `49489049491` produced `refused` after GitHub created an empty
  draft pointing to the right commit. Run `49489810915` did the same on attempt 1
  and succeeded on attempt 2. The code returns `refused` after a successful
  creation if the next collection read cannot see the draft. Asset upload errors
  return `failed`; no assets were present. The historical job did not log the
  collection body, so the regression exercises the stale-read path inferred
  from the transitions rather than claiming a captured response.
- GitHub `/releases/latest` returned `release-f97c1bfa…`, while the release
  listing shows published successors including `release-7faa5e04…`. Publication
  sets `make_latest=false`. Git history and the list of published releases
  together identify the predecessor without trusting the `latest` marker.
- [GitHub's concurrency documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
  documents job concurrency `queue: max` to queue up to 100 waiting jobs
  rather than replace the previous pending job.
- Incident cleanup: release IDs `482748030`, `482827824`, `482684509`,
  `482779436`, `482832815`, `482709447`, `482688646` and `482778148` were
  checked by ID immediately before removal. All were unpublished drafts and
  both release metadata and the asset endpoint showed no assets. The GitHub
  release list showed zero drafts afterward; no tag deletion was requested.
