# Data model: distribution and upgrade

- **Release index:** Commit, UTC timestamp, archives for both platforms, file
  digests and the baseline SQL fingerprint.
- **Installation:** Private data folder with owned services, persistent version
  directories, pointer to the current version and local database identity. The
  workspace, run data, credentials and PostgreSQL volume are outside the package.
- **Upgrade journal:** Previous and candidate identities, stop mode, fence token
  and phase. A new invocation verifies or recovers an interrupted operation.
- **Database history and dump:** Spec 040 stores the checked migration order and
  digests. The installer never replaces an existing database. Each upgrade dump
  is private and retained outside the version folders.
