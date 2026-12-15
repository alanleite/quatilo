import type { GenerationFile } from "../../../domain/api.ts";

export function GenerationFiles({
  files,
}: {
  files: readonly GenerationFile[] | null | undefined;
}) {
  return (
    <section className="cz-card app-step-side">
      <h2>Files selected for this version</h2>
      {files == null ? (
        <p>Selection unknown for this version.</p>
      ) : files.length === 0 ? (
        <p>No files selected for this version.</p>
      ) : (
        <ul>
          {files.map((file) => (
            <li key={file.id}>{file.name}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
