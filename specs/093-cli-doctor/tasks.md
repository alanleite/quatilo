# Tasks: `quatilo doctor` and the session image at install

- [x] T001 Add the port operations (`Docker.version`, `Docker.pull`,
  `Processes.capture`, `Files.entries`) and the `Machine` port with adapters,
  fakes and contract suites run on both; cover a missing Docker command, a
  failed pull, a failing captured command, links and missing folders.
- [x] T002 Add the doctor domain and the `doctor` command arguments; test every
  status, fix and refusal (one of `--workspace` and `--credentials` alone
  exits 2), the explicit and provider-named credential files, and that no
  credential content reaches a line.
- [x] T003 Add the session image use case and the doctor use case; test with
  fakes the installation's ports and workspace, a busy port not recorded by
  the installation, an installation whose settings record no Studio web app,
  `--pull`, absent validators and the exit code.
- [x] T004 Make `install` call the session image use case after its argument
  checks and before creating its folder, returning 2 when it fails; T003's
  tests cover the present, downloaded and failed cases, and
  `apps/cli/test/integration/installed-release.test.ts` runs the real `install`
  with a silent Docker and a failing download, checking exit 2 and no folder,
  and with an existing folder, refused before Docker is asked.
- [x] T005 Wire doctor in `main.ts`; run it for real on this machine and keep
  the output for the pull request.
- [x] T006 Update distribution.md, Build status, `apps/cli/AGENTS.md` and the
  README; run the checks and the focused integration files; capture and review
  the changed site pages.

## Follow-ups from review

- [ ] T007 [follow-up] needs decision: a time or size limit on the session
  image download of `doctor --pull` and `install` at `specs/093-cli-doctor/spec.md`,
  raised by `claude-agent/sonnet` (artifact review, round 1); the download
  runs as long as Docker takes, and a limit is a new mechanism the spec does not have.
