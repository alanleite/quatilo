export { schemaFiles } from "@quatilo/release-schema";

export const migrationFiles = [
  "apps/studio/sql/migrations/001-artifact-archive.sql",
  "apps/studio/sql/migrations/002-artifact-library.sql",
  "packages/content-store/sql/migrations/001-studio-write.sql",
  "apps/studio/sql/migrations/003-round-library.sql",
  "apps/studio/sql/migrations/004-studio-comment-anchors.sql",
  "apps/orchestrator/migrations/003-launch-facts.sql",
  "apps/orchestrator/migrations/004-managed-launches.sql",
  "packages/fact-log/sql/migrations/001-launch-decision.sql",
  "apps/dashboard/sql/migrations/001-dashboard-reader.sql",
  "apps/studio/sql/migrations/005-artifact-tags.sql",
  "apps/studio/sql/migrations/006-reopen-step.sql",
  "apps/orchestrator/migrations/005-followed-pull-requests.sql",
] as const;
