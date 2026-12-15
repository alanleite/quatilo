export type ArtifactFile = Readonly<{
  id: string;
  artifact: string;
  hash: string;
  name: string;
  mediaType: string;
  size: number;
  considered: boolean;
}>;

type LibraryActionBase = Readonly<{
  artifact: string;
  file: string;
  at: string;
}>;

export type PersonLibraryAction = LibraryActionBase &
  Readonly<{
    person: string;
    action: "attached" | "considered" | "disregarded";
    flowRun: string | null;
    stepIndex: number | null;
    version: number | null;
  }>;

export type GeneratedLibraryAction = LibraryActionBase &
  Readonly<{
    person: null;
    action: "added";
    round: string;
    flowRun: string;
    stepIndex: number;
    version: number;
  }>;

export type LibraryAction = PersonLibraryAction | GeneratedLibraryAction;

export type LibraryOperation = Readonly<{
  artifact: string;
  person: string;
  id: string;
  fingerprint: string;
  result: unknown;
}>;

export type Library = Readonly<{
  files: readonly ArtifactFile[];
  revision: number;
}>;

export const libraryFact = (
  id: string,
  action: PersonLibraryAction,
  name: string,
) => ({
  id,
  type: "artifact.file-changed",
  version: 1,
  time: action.at,
  producer: "studio",
  actor: { kind: "person", id: action.person },
  artifact: action.artifact,
  payload: { file: action.file, name, action: action.action },
});

export const generatedLibraryFact = (
  id: string,
  action: GeneratedLibraryAction,
  name: string,
  step: string,
) => ({
  id,
  type: "artifact-file.added",
  version: 1,
  time: action.at,
  producer: "studio",
  actor: { kind: "component", id: "studio" },
  artifact: action.artifact,
  artifactVersion: `${action.flowRun}/${step}/${action.version}`,
  flowRun: action.flowRun,
  payload: { file: action.file, name, step, round: action.round },
});

type LibraryDecision =
  | Readonly<{ kind: "changed"; library: Library; file: ArtifactFile }>
  | Readonly<{ kind: "unchanged"; library: Library; file: ArtifactFile }>
  | Readonly<{ kind: "refused"; reason: string }>;

export function changeLibraryFile(
  library: Library,
  id: string,
  considered: boolean,
): LibraryDecision {
  const file = library.files.find((item) => item.id === id);
  if (file === undefined) return { kind: "refused", reason: "file not found" };
  if (file.considered === considered)
    return { kind: "unchanged", library, file };
  if (
    considered &&
    library.files.filter((item) => item.considered).length >= 20
  )
    return { kind: "refused", reason: "too many considered files" };
  const updated = { ...file, considered };
  return {
    kind: "changed",
    library: {
      files: library.files.map((item) => (item.id === id ? updated : item)),
      revision: library.revision + 1,
    },
    file: updated,
  };
}

export function attachLibraryFile(
  library: Library,
  file: ArtifactFile,
): LibraryDecision {
  const existing = library.files.find((item) => item.hash === file.hash);
  if (existing !== undefined)
    return changeLibraryFile(library, existing.id, true);
  if (library.files.filter((item) => item.considered).length >= 20)
    return { kind: "refused", reason: "too many considered files" };
  if (
    library.files.reduce((sum, item) => sum + item.size, 0) + file.size >
    100_000_000
  )
    return { kind: "refused", reason: "library too large" };
  const added = { ...file, considered: true };
  return {
    kind: "changed",
    library: {
      files: [...library.files, added],
      revision: library.revision + 1,
    },
    file: added,
  };
}

export function admitGeneratedLibraryFiles(
  library: Library,
  files: readonly ArtifactFile[],
):
  | Readonly<{
      kind: "changed" | "unchanged";
      library: Library;
      admitted: readonly ArtifactFile[];
    }>
  | Readonly<{ kind: "refused"; reason: string }> {
  let admitted: readonly ArtifactFile[] = [];
  for (const file of files) {
    if (file.size > 10_000_000)
      return { kind: "refused", reason: "file too large" };
    const retained = [...library.files, ...admitted];
    if (retained.some((item) => item.hash === file.hash)) continue;
    admitted = [...admitted, { ...file, considered: true }];
  }
  if (admitted.length === 0) return { kind: "unchanged", library, admitted };
  if (
    library.files.filter((file) => file.considered).length + admitted.length >
    20
  )
    return { kind: "refused", reason: "too many considered files" };
  if (
    [...library.files, ...admitted].reduce((sum, file) => sum + file.size, 0) >
    100_000_000
  )
    return { kind: "refused", reason: "library too large" };
  return {
    kind: "changed",
    library: {
      files: [...library.files, ...admitted],
      revision: library.revision + 1,
    },
    admitted,
  };
}
