import {
  artifactIdOf,
  type ArtifactRead,
  type ArtifactsRead,
  maskedArtifact,
  maskedSummary,
} from "../domain/artifacts.ts";
import { failed, ok, type Read } from "../domain/rows.ts";
import type { DevDatabase } from "../ports.ts";

export const readArtifacts =
  (db: DevDatabase) => async (): Promise<Read<ArtifactsRead>> => {
    const read = await db.artifacts();
    return read.ok
      ? ok({ ...read.data, rows: read.data.rows.map(maskedSummary) })
      : read;
  };

export const readArtifact =
  (db: DevDatabase) =>
  async (id: string | null): Promise<Read<ArtifactRead>> => {
    const parsed = artifactIdOf(id);
    if (!parsed.ok) return parsed;
    const read = await db.artifact(parsed.data);
    if (!read.ok) return read;
    return read.data
      ? ok(maskedArtifact(read.data))
      : failed({
          kind: "error",
          code: null,
          message: "No artifact has that id.",
        });
  };
