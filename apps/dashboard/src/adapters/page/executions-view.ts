// The Executions view: the Orchestrator's executions, those waiting for a
// person first, each with its steps, pull requests and the facts about it,
// and the resolution a person asked for. Read when the view opens.
import {
  allExecutions,
  type ExecutionFilter,
  type ExecutionKind,
  type ExecutionsRead,
  type ExecutionView,
  executionCounts,
  executionMatches,
  executionView,
} from "../../domain/launches.ts";
import type { Read } from "../../domain/rows.ts";
import { esc, when } from "./format.ts";

const kindLabel: Record<ExecutionKind, string> = {
  "needs-person": "Waiting for a person",
  "rollout-hold": "Rollout hold",
  going: "Going",
  resolved: "Resolved",
  cancelled: "Cancelled",
  finished: "Finished",
};
const kindTone: Record<ExecutionKind, string> = {
  "needs-person": "bad",
  "rollout-hold": "warn",
  going: "info",
  resolved: "ok",
  cancelled: "end",
  finished: "ok",
};
const short = (id: string) => id.slice(0, 8);
const chip = (label: string, tone: string) =>
  `<span class="evb evb-${tone}">${esc(label)}</span>`;

function resolutionHtml(view: ExecutionView) {
  const r = view.resolution;
  if (!r) return "";
  const state =
    r.state === "pending"
      ? chip("Resolution requested, waiting for the Orchestrator", "warn")
      : r.state === "rejected"
        ? chip("Resolution refused", "bad")
        : chip("Resolution accepted", "ok");
  return `<p class="ex-res">${state} ${esc(r.person ?? "someone")} · ${esc(when(r.requestedAt))}${r.note ? ` · “${esc(r.note)}”` : ""}${r.reason ? ` · ${esc(r.reason)}` : ""}</p>`;
}

function detailHtml(view: ExecutionView) {
  return `<div class="ex-detail">
    ${resolutionHtml(view)}
    <div class="ex-cols">
      <div><h4>Steps</h4><ol class="ex-steps">${view.steps.map((step) => `<li class="${step.current ? "cur" : ""}"><b>${esc(step.id)}</b> <span class="muted">${esc(step.kind)}</span> ${step.outcome ? chip(step.outcome, step.outcome === "done" ? "ok" : "warn") : step.current ? chip("current", "info") : ""}${step.starts > 1 ? ` <span class="muted">${step.starts} starts</span>` : ""}</li>`).join("") || '<li class="muted">No steps recorded</li>'}</ol></div>
      <div><h4>Pull requests</h4><ul class="ex-steps">${view.pulls.map((pull) => `<li><b>${esc(pull.service)}</b> ${pull.number === null ? "" : pull.url ? `<a href="${esc(pull.url)}" target="_blank" rel="noreferrer">#${pull.number}</a>` : `#${pull.number}`} ${pull.state ? chip(pull.state, pull.state === "merged" ? "ok" : pull.state === "refused" ? "bad" : "info") : ""}</li>`).join("") || '<li class="muted">None</li>'}</ul></div>
    </div>
    <h4>Facts</h4>
    <ol class="ex-facts">${view.facts.map((fact) => `<li><span class="c-time">${esc(when(fact.time))}</span> <span class="evb">${esc(fact.type)}</span> <span class="muted">${esc(fact.actorKind === "person" ? fact.actorId : "Orchestrator")}</span></li>`).join("") || '<li class="muted">No facts read for this execution</li>'}</ol>
  </div>`;
}

export function executionsView(root: HTMLElement) {
  root.innerHTML = `<div class="ar-list-head"><h2>Executions</h2><div>
      <div class="chips" id="ex-kinds"></div>
      <label class="search"><span class="search-ic" aria-hidden="true"></span><input id="ex-q" type="search" aria-label="Search executions" placeholder="Search name, artifact or id" autocomplete="off"></label>
    </div></div><div id="ex-body"></div>`;
  const body = root.querySelector<HTMLElement>("#ex-body") as HTMLElement;
  const kinds = root.querySelector<HTMLElement>("#ex-kinds") as HTMLElement;
  const input = root.querySelector<HTMLInputElement>("#ex-q");
  let views: readonly ExecutionView[] = [];
  let total = 0;
  let filter: ExecutionFilter = allExecutions;
  const open = new Set<string>();
  let request: AbortController | undefined;

  function draw() {
    kinds.innerHTML = executionCounts(views)
      .filter(({ count }) => count > 0)
      .map(
        ({ kind, count }) =>
          `<button type="button" class="chip" data-kind="${kind}" aria-pressed="${filter.kinds.includes(kind)}">${esc(kindLabel[kind])}<span class="chip-n">${count}</span></button>`,
      )
      .join("");
    const shown = views.filter((view) => executionMatches(view, filter));
    body.innerHTML = `<section class="card ar-section">
      <div class="sec-h"><h3 class="sec-t">Executions</h3><span class="sec-n">${shown.length} shown · newest ${views.length} of ${total}</span></div>
      <div class="tbl-wrap"><table><thead><tr><th>Execution</th><th>Artifact</th><th>State</th><th>Why</th><th>Started</th></tr></thead><tbody>
      ${
        shown
          .map(
            (
              view,
            ) => `<tr class="ev${open.has(view.row.id) ? " open" : ""}" data-ex="${esc(view.row.id)}">
          <td><b>${esc(view.name)}</b> <span class="muted mono">${esc(short(view.row.id))}</span></td>
          <td>${view.row.artifactTitle ? `<a class="ar-link" href="#/artifacts/${esc(view.row.artifact)}">${esc(view.row.artifactTitle)}</a>` : `<span class="mono">${esc(short(view.row.artifact))}</span>`}</td>
          <td>${chip(kindLabel[view.kind], kindTone[view.kind])}${view.resolution?.state === "pending" ? ` ${chip("resolution pending", "warn")}` : ""}</td>
          <td class="c-d">${esc([view.endedKind, view.reason].filter(Boolean).join(": ") || "–")}</td>
          <td class="c-time">${esc(when(view.row.startedAt))}</td></tr>${open.has(view.row.id) ? `<tr class="ev-payload"><td colspan="5">${detailHtml(view)}</td></tr>` : ""}`,
          )
          .join("") ||
        '<tr><td colspan="5" class="muted">No execution matches.</td></tr>'
      }</tbody></table></div></section>`;
  }

  kinds.addEventListener("click", (e) => {
    const chipEl = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-kind]",
    );
    if (!chipEl) return;
    const kind = chipEl.dataset.kind as ExecutionKind;
    filter = {
      ...filter,
      kinds: filter.kinds.includes(kind)
        ? filter.kinds.filter((each) => each !== kind)
        : [...filter.kinds, kind],
    };
    draw();
  });
  input?.addEventListener("input", () => {
    filter = { ...filter, query: input.value };
    draw();
  });
  body.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest("a")) return;
    const row = target.closest<HTMLElement>("tr[data-ex]");
    if (!row) return;
    const id = row.dataset.ex ?? "";
    open.has(id) ? open.delete(id) : open.add(id);
    draw();
  });

  return {
    focusSearch: () => input?.focus(),
    cancel: () => request?.abort(),
    async show() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      body.innerHTML = '<p class="fempty">Loading executions…</p>';
      try {
        const response = await fetch("/api/executions", { signal });
        const read = (await response.json()) as Read<ExecutionsRead>;
        if (signal.aborted) return;
        if (!read.ok) {
          body.innerHTML = `<div class="problem">${esc(read.problem.kind)}: ${esc(read.problem.message)}</div>`;
          return;
        }
        total = read.data.total;
        const order: readonly ExecutionKind[] = executionCounts([]).map(
          ({ kind }) => kind,
        );
        views = read.data.rows
          .map((row) => executionView(row, read.data.facts))
          .toSorted((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
        draw();
      } catch {
        if (!signal.aborted)
          body.innerHTML =
            '<div class="problem">Could not read executions.</div>';
      }
    },
  };
}
