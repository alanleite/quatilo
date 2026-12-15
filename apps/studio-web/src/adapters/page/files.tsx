// A version's files, each a download through the API when the screen offers
// one, and saving a downloaded file in the browser.
import type { FileEntry } from "../../domain/api.ts";
import { fileSize } from "../../domain/library.ts";

/** Saves bytes the API answered as a file named `name`. */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function VersionFiles({
  files,
  onDownload,
}: {
  files: readonly FileEntry[];
  onDownload?: ((path: string) => void) | undefined;
}) {
  if (files.length === 0) return null;
  return (
    <div className="cz-caption app-version-files">
      <span>Files of this version:</span>
      <ul>
        {files.map((file) => (
          <li key={file.path}>
            {onDownload ? (
              <button
                type="button"
                className="app-link"
                onClick={() => onDownload(file.path)}
              >
                {file.path}
              </button>
            ) : (
              file.path
            )}{" "}
            <small>({fileSize(file.size)})</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
