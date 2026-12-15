import { isRefusal, refusal } from "../domain/errors.ts";
import {
  attachLibraryFile,
  changeLibraryFile,
  libraryFact,
} from "../domain/library.ts";
import { validateLibraryFile } from "../domain/library-file.ts";
import type { StudioPorts } from "./context.ts";

type Request = Readonly<{
  artifact: string;
  person: string;
  operationId: string;
}>;
type Attach = Request &
  Readonly<{ name: string; declaredType: string; bytes: Uint8Array }>;
type Consider = Request & Readonly<{ file: string; considered: boolean }>;
type Outcome =
  | Readonly<{ id: string; considered: boolean; selectionRevision: number }>
  | ReturnType<typeof refusal>;

async function change<Tx>(
  ports: StudioPorts<Tx>,
  input: Attach | Consider,
): Promise<Outcome> {
  const uploading = "bytes" in input;
  const hash = uploading ? ports.content.hash(input.bytes) : null;
  const fingerprint = JSON.stringify(
    uploading
      ? ["attach", input.name, input.declaredType, hash]
      : ["consider", input.file, input.considered],
  );
  return ports.store.transaction(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, input.artifact, true);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", "artifact not found"),
      };
    const previous = await ports.store.libraryOperation(
      tx,
      input.artifact,
      input.person,
      input.operationId,
    );
    if (previous !== null)
      return {
        commit: false,
        result:
          previous.fingerprint === fingerprint
            ? (previous.result as Outcome)
            : refusal("operation-conflict", "operation ID already used"),
      };
    if (artifact.archivedAt !== null) {
      const result = refusal("artifact-archived", "artifact is archived");
      await ports.store.addLibraryOperation(tx, {
        artifact: input.artifact,
        person: input.person,
        id: input.operationId,
        fingerprint,
        result,
      });
      return { commit: true, result };
    }
    const validation = uploading
      ? validateLibraryFile(input.name, input.bytes)
      : null;
    const decision =
      uploading && validation?.kind === "valid" && hash !== null
        ? attachLibraryFile(artifact.library, {
            id: ports.ids.next(),
            artifact: artifact.id,
            hash,
            name: input.name,
            mediaType: validation.mediaType,
            size: input.bytes.byteLength,
            considered: true,
          })
        : !uploading
          ? changeLibraryFile(artifact.library, input.file, input.considered)
          : null;
    let result: Outcome;
    if (decision === null)
      result = refusal(
        validation?.kind === "invalid" && validation.reason === "file too large"
          ? "file-too-large"
          : validation?.kind === "invalid" &&
              validation.reason === "invalid name"
            ? "invalid-file-name"
            : "unsupported-file",
        validation?.kind === "invalid" ? validation.reason : "invalid file",
      );
    else if (decision.kind === "refused")
      result = refusal(
        decision.reason === "file not found" ? "not-found" : "library-full",
        decision.reason,
      );
    else {
      if (decision.kind === "changed" || uploading) {
        if (uploading && decision.kind === "changed")
          await ports.store.storeContent(tx, input.bytes);
        await ports.store.apply(tx, artifact.id, [
          {
            kind: "put-library-file",
            artifact: artifact.id,
            file: decision.file,
            revision: decision.library.revision,
          },
        ]);
      }
      if (uploading || decision.kind === "changed") {
        const run = artifact.runs.find(
          (item) => item.id === artifact.currentFlowRun,
        );
        const step = run?.steps.find((item) => item.index === run.currentStep);
        const action = {
          artifact: artifact.id,
          file: decision.file.id,
          person: input.person,
          action: uploading
            ? ("attached" as const)
            : input.considered
              ? ("considered" as const)
              : ("disregarded" as const),
          at: ports.clock.now(),
          flowRun: run?.id ?? null,
          stepIndex: step?.index ?? null,
          version: step?.currentVersion ?? null,
        };
        await ports.store.addLibraryAction(tx, action);
        await ports.facts.write(tx, [
          libraryFact(ports.ids.next(), action, decision.file.name),
        ]);
      }
      result = {
        id: decision.file.id,
        considered: decision.file.considered,
        selectionRevision: decision.library.revision,
      };
    }
    if (isRefusal(result) && result.code === "not-found")
      return { commit: false, result };
    await ports.store.addLibraryOperation(tx, {
      artifact: input.artifact,
      person: input.person,
      id: input.operationId,
      fingerprint,
      result,
    });
    return { commit: true, result };
  });
}

export const attachFile = <Tx>(ports: StudioPorts<Tx>, input: Attach) =>
  change(ports, input);

export const setFileConsidered = <Tx>(
  ports: StudioPorts<Tx>,
  input: Consider,
) => change(ports, input);

export const readLibrary = <Tx>(ports: StudioPorts<Tx>, id: string) =>
  ports.store.transaction<unknown>(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, id, false);
    if (artifact === null)
      return {
        commit: false,
        result: refusal("not-found", "artifact not found"),
      };
    const history = await ports.store.libraryActions(tx, id);
    return {
      commit: false,
      result: {
        selectionRevision: artifact.library.revision,
        files: artifact.library.files.map(
          ({ id, name, mediaType, size, considered }) => ({
            id,
            name,
            mediaType,
            size,
            considered,
          }),
        ),
        history: history.map((action) => ({
          ...action,
          round: action.action === "added" ? action.round : null,
        })),
      },
    };
  });

export async function downloadLibraryFile<Tx>(
  ports: StudioPorts<Tx>,
  artifactId: string,
  fileId: string,
) {
  const file = await ports.store.transaction(async (tx) => {
    const artifact = await ports.store.loadArtifact(tx, artifactId, false);
    return {
      commit: false,
      result:
        artifact?.library.files.find((item) => item.id === fileId) ?? null,
    };
  });
  if (file === null) return refusal("not-found", "file not found");
  const content = await ports.content.read(file.hash);
  if (content.kind !== "found")
    return refusal("not-found", "file content unavailable");
  return { bytes: content.bytes, name: file.name, mediaType: file.mediaType };
}
