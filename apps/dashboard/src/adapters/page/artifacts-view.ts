import {
  allArtifacts,
  type ArtifactFilter,
  type ArtifactRead,
  type ArtifactsRead,
  type CommentRow,
  type MockupView,
  artifactMatches,
  flowRunsView,
  libraryView,
  mockupsOf,
  previewDocument,
} from "../../domain/artifacts.ts";
import type { ContentView } from "../../domain/content.ts";
import type { Read } from "../../domain/rows.ts";
import { artifactDetailLimit } from "../../domain/artifacts.ts";
import { esc, kb, when } from "./format.ts";
import { readableHtml } from "./readable-view.ts";

const title = (value: string | null) => value ?? "Untitled artifact";
const short = (id: string) => id.slice(0, 8);
const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`;
const status = (label: string, tone = "info") =>
  `<span class="evb evb-${tone}">${esc(label)}</span>`;
const fileLink = (hash: string, path: string) =>
  `<button type="button" class="btn-s" data-view="${esc(hash)}" data-path="${esc(path)}">View source</button>
   <a class="btn-s" href="/api/download?${new URLSearchParams({ hash, name: path })}">Download</a>`;
const commentText = (comment: CommentRow) =>
  `<b>${esc(comment.person)}</b> <span class="muted">${esc(when(comment.createdAt))}</span><p>${esc(comment.text)}</p>`;
const empty = (text: string) => `<p class="fempty">${esc(text)}</p>`;

function drawLibrary(read: ArtifactRead) {
  const library = libraryView(read.library, read.actions);
  const nameOf = new Map(read.library.map((file) => [file.id, file.name]));
  return `<section class="ar-section card">
    <div class="sec-h"><h2 class="sec-t">Library</h2><span class="sec-n">Selection revision ${read.artifact.selectionRevision}</span></div>
    <div class="ar-body">
      <div class="ar-limits">
        <span><b>${library.considered} / ${library.consideredLimit}</b> considered <meter aria-label="Considered files" min="0" max="${library.consideredLimit}" value="${library.considered}"></meter></span>
        <span><b>${kb(library.bytes)}</b> retained of 100 MB <meter aria-label="Retained size" min="0" max="${library.bytesLimit}" value="${library.bytes}"></meter></span>
        <span><b>${library.disregarded}</b> disregarded · 10 MB per file</span>
      </div>
      ${library.files.length ? `<ul class="files">${library.files.map((file) => `<li class="file"><span class="file-p" title="${esc(file.mediaType)}">${esc(file.name)}</span>${status(file.considered ? "Considered" : "Disregarded", file.considered ? "ok" : "warn")} <span class="file-s">${kb(file.size)}</span>${fileLink(file.hash, file.name)}</li>`).join("")}</ul>` : empty("No files in the library.")}
      <details class="ar-history" ${library.history.length ? "open" : ""}><summary>File history <span class="muted">${library.history.length}${library.history.length >= artifactDetailLimit ? ` · newest ${artifactDetailLimit}` : ""}</span></summary>
        ${library.history.length ? `<div class="tbl-wrap"><table><thead><tr><th>When</th><th>File</th><th>Action</th><th>Source</th></tr></thead><tbody>${library.history.map((action) => `<tr><td class="c-time">${esc(when(action.createdAt))}</td><td>${esc(nameOf.get(action.file) ?? short(action.file))}</td><td>${status(action.action, action.action === "disregarded" ? "warn" : "info")}</td><td>${esc(action.person ?? (action.round ? `Round ${short(action.round)}` : "–"))}${action.version === null ? "" : ` · v${action.version}`}</td></tr>`).join("")}</tbody></table></div>` : empty("No file history.")}
      </details>
    </div>
  </section>`;
}

function drawFlows(read: ArtifactRead) {
  const runs = flowRunsView(read);
  return `<section class="ar-section card">
    <div class="sec-h"><h2 class="sec-t">Flow runs</h2><span class="sec-n">${runs.length} recorded</span></div>
    <div class="ar-body">
      ${
        runs
          .map(
            (
              run,
              index,
            ) => `<details class="ar-history" ${index === 0 ? "open" : ""}>
        <summary>${esc(run.flowName)} · Run ${run.ordinal} ${status(run.state)} <span class="muted">${esc(when(run.startedAt))}</span></summary>
        ${run.steps
          .map(
            (
              step,
            ) => `<div class="ar-step"><b>${esc(step.name)}</b> ${step.state ? status(step.state, step.state === "failed" ? "bad" : "info") : ""}
          ${step.versions
            .map(
              (
                version,
              ) => `<details class="ar-version"><summary>Version ${version.number} · ${esc(when(version.recordedAt))} <span class="muted">${plural(version.files.length, "file")} · ${version.commentsAtLeast ? "at least " : ""}${plural(version.comments, "comment")}</span></summary>
            <p class="muted">${esc(version.model ?? (version.byRound ? "No model recorded" : "Recorded without a round"))}${version.fallback ? ` · ${esc(version.fallback)}` : ""}</p>
            ${version.approvals.length || version.revisions.length ? `<p>${[...version.approvals, ...version.revisions].map((reaction) => status(`${reaction.person}: ${reaction.kind}${reaction.counts ? "" : " (did not count)"}`, reaction.kind === "approve" ? "ok" : "warn")).join(" ")}</p>` : ""}
            ${version.fields.length ? readableHtml(Object.fromEntries(version.fields.map((field) => [field.name, field.value]))) : ""}
            ${version.files.length ? `<ul class="files">${version.files.map((file) => `<li class="file"><span class="file-p">${esc(file.path)}</span><span></span><span class="file-s">${kb(file.size)}</span>${fileLink(file.hash, file.path)}</li>`).join("")}</ul>` : ""}
          </details>`,
            )
            .join("")}
        </div>`,
          )
          .join("")}
      </details>`,
          )
          .join("") || empty("No flow has run for this artifact.")
      }
    </div>
  </section>`;
}

function drawMockup(mockup: MockupView, index: number) {
  return `<article class="ar-mockup">
    <div class="ar-mockup-head">
      <b>${esc(mockup.path)}</b> ${status(`v${mockup.number}`)}
      <span class="muted" title="${esc(mockup.flowRun)}">Run ${esc(short(mockup.flowRun))} · Step ${mockup.stepIndex + 1}</span>
      ${mockup.file ? fileLink(mockup.file.hash, mockup.path) : ""}
    </div>
    ${
      mockup.file
        ? `<div class="ar-preview" data-mockup="${index}" data-hash="${esc(mockup.file.hash)}" data-path="${esc(mockup.path)}">
      <iframe sandbox tabindex="-1" title="Mockup preview: ${esc(mockup.path)}"></iframe>
      ${mockup.pins.map(({ x, y }, pin) => (x === null || y === null ? "" : `<a class="ar-pin" style="left:${x * 100}%;top:${y * 100}%" href="#ar-comment-${index}-${pin}" data-pin="ar-comment-${index}-${pin}" aria-label="Go to comment ${pin + 1}">${pin + 1}</a>`)).join("")}
      <span class="muted ar-preview-message" role="status">Loading preview…</span>
    </div>`
        : empty("This version has no file at that path.")
    }
    <ol class="ar-comments">${mockup.pins.map(({ comment, x, y }, pin) => `<li id="ar-comment-${index}-${pin}" tabindex="-1">${commentText(comment)}<span class="muted">${x === null || y === null ? "Anchor has no viewport position" : `Anchor · ${Math.round(x * 100)}%, ${Math.round(y * 100)}%`}</span></li>`).join("")}</ol>
    ${mockup.loose.length ? `<ul class="ar-comments">${mockup.loose.map((comment) => `<li>${commentText(comment)}<span class="muted">Unpinned</span></li>`).join("")}</ul>` : ""}
    ${mockup.pins.length + mockup.loose.length === 0 ? empty("No comments on this mockup.") : ""}
  </article>`;
}

function drawDetail(read: ArtifactRead) {
  const mockups = mockupsOf(read);
  return `<div class="ar-detail-head"><div>
    <a class="ar-back" href="#/artifacts">← All artifacts</a>
    <h2>${esc(title(read.artifact.title))}</h2>
    <span class="muted">${esc(short(read.artifact.id))} · Created by ${esc(read.artifact.createdBy)} · ${esc(when(read.artifact.createdAt))}</span>
    ${read.artifact.archivedAt ? status("Archived", "warn") : ""}
  </div><a class="btn-s" href="#/tables/artifacts">Browse table</a></div>
  ${drawLibrary(read)}
  <section class="ar-section card">
    <div class="sec-h"><h2 class="sec-t">Mockups</h2><span class="sec-n">${mockups.length} in recorded versions${read.comments.length >= artifactDetailLimit ? ` · comments: newest ${artifactDetailLimit} only` : ""}</span></div>
    <div class="ar-body">${mockups.map(drawMockup).join("") || empty("No mockup fields in the recorded versions.")}</div>
  </section>
  ${drawFlows(read)}`;
}

async function get<T>(path: string, signal: AbortSignal): Promise<Read<T>> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw new Error("The dashboard request failed.");
  return response.json();
}

async function loadPreviews(root: HTMLElement, signal: AbortSignal) {
  await Promise.all(
    Array.from(
      root.querySelectorAll<HTMLElement>("[data-mockup]"),
      async (preview) => {
        const frame = preview.querySelector("iframe");
        const message = preview.querySelector<HTMLElement>(
          ".ar-preview-message",
        );
        if (!frame || !message) return;
        try {
          const content = await get<ContentView>(
            `/api/content?${new URLSearchParams({ hash: preview.dataset.hash ?? "", path: preview.dataset.path ?? "mockup.html" })}`,
            signal,
          );
          if (
            !content.ok ||
            content.data.kind !== "text" ||
            content.data.truncated
          )
            throw new Error("No complete text preview.");
          frame.srcdoc = previewDocument(content.data.text);
          message.hidden = true;
        } catch {
          if (signal.aborted) return;
          preview.classList.add("ar-preview-unavailable");
          message.textContent =
            "Preview unavailable. The source and recorded comments are still available.";
        }
      },
    ),
  );
}

export function artifactsView(root: HTMLElement) {
  const filters = document.createElement("div");
  filters.className = "ar-list-head";
  filters.innerHTML = `<h2>Artifacts</h2><div>
    <label class="search"><span class="search-ic" aria-hidden="true"></span><input type="search" aria-label="Search artifacts" placeholder="Search artifacts" autocomplete="off"></label>
    <select class="sel" aria-label="Archive status"><option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option></select>
  </div>`;
  const content = document.createElement("div");
  root.append(filters, content);
  const input = filters.querySelector("input");
  const select = filters.querySelector("select");
  let filter: ArtifactFilter = allArtifacts;
  let listing: ArtifactsRead | null = null;
  let request: AbortController | undefined;

  function drawList() {
    if (!listing) return;
    const visible = listing.rows.filter((row) => artifactMatches(row, filter));
    content.innerHTML = `<section class="card ar-section">
      <div class="sec-h"><h3 class="sec-t">Records</h3><span class="sec-n">${visible.length} shown · ${listing.total} total · ${listing.archived} archived${listing.total > listing.rows.length ? ` · search and filters cover the newest ${listing.rows.length}` : ""}</span></div>
      <div class="tbl-wrap"><table><thead><tr><th>Artifact</th><th>Latest flow</th><th>Library</th><th>Comments</th><th>Updated</th></tr></thead>
      <tbody>${
        visible
          .map(
            (
              row,
            ) => `<tr><td><a class="ar-link" href="#/artifacts/${esc(row.id)}">${esc(title(row.title))}</a> <span class="muted mono">${esc(short(row.id))}</span>${row.archivedAt ? ` ${status("Archived", "warn")}` : ""}</td>
      <td>${esc(row.flowName ?? "–")}${row.stepName ? ` · ${esc(row.stepName)}` : ""}${row.stepState ? ` ${status(row.stepState)}` : ""}</td>
      <td>${row.files ? `${row.considered}/${row.files} considered · ${kb(row.libraryBytes)}` : "–"}</td><td>${row.comments}</td><td class="c-time">${esc(when(row.updatedAt ?? row.createdAt))}</td></tr>`,
          )
          .join("") ||
        '<tr><td colspan="5" class="muted">No matching artifacts.</td></tr>'
      }</tbody></table></div>
    </section>`;
  }

  input?.addEventListener("input", () => {
    filter = { ...filter, query: input.value };
    drawList();
  });
  select?.addEventListener("change", () => {
    const value = select.value;
    filter = {
      ...filter,
      show: value === "all" || value === "archived" ? value : "active",
    };
    drawList();
  });
  content.addEventListener("click", (event) => {
    const pin = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-pin]",
    );
    if (!pin) return;
    event.preventDefault();
    const comment = document.getElementById(pin.dataset.pin ?? "");
    comment?.scrollIntoView({ block: "nearest" });
    comment?.focus({ preventScroll: true });
  });

  return {
    focusSearch: () => {
      if (!filters.hidden) input?.focus();
    },
    cancel: () => request?.abort(),
    async show(id: string | null) {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      listing = null;
      filters.hidden = id !== null;
      content.innerHTML = empty("Loading artifacts…");
      try {
        if (id) {
          const read = await get<ArtifactRead>(
            `/api/artifact?${new URLSearchParams({ id })}`,
            signal,
          );
          if (signal.aborted) return;
          if (!read.ok) throw new Error(read.problem.message);
          content.innerHTML = drawDetail(read.data);
          await loadPreviews(content, signal);
        } else {
          const read = await get<ArtifactsRead>("/api/artifacts", signal);
          if (signal.aborted) return;
          if (!read.ok) throw new Error(read.problem.message);
          listing = read.data;
          drawList();
        }
      } catch (error) {
        if (!signal.aborted)
          content.innerHTML = `<div class="problem">${esc(typeof error === "object" && error !== null && "message" in error ? String(error.message) : "Could not read artifacts.")}</div>`;
      }
    },
  };
}
