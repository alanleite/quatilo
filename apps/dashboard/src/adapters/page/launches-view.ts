// The Launches view: each managed launch with its stage, its place in its
// area's queue, its A/B comparison, its protection checks, its effects, the
// decisions people asked for and the rollout its execution approved. Read
// when the view opens.
import {
  type LaunchesRead,
  type LaunchView,
  launchesView,
  orderedLaunches,
} from "../../domain/launches.ts";
import type { Read } from "../../domain/rows.ts";
import { esc, when } from "./format.ts";
import { readableHtml } from "./readable-view.ts";

const short = (id: string) => id.slice(0, 8);
const chip = (label: string, tone: string) =>
  `<span class="evb evb-${tone}">${esc(label)}</span>`;
const pct = (value: number | null) =>
  value === null ? "–" : `${(value * 100).toFixed(value < 0.1 ? 2 : 1)}%`;
const path = [
  "queued",
  "starting",
  "observing",
  "awaiting-comparison",
  "promoting",
  "promoted",
];
const stageTone = (stage: string) =>
  stage === "promoted"
    ? "ok"
    : stage === "protected" || stage === "protecting"
      ? "bad"
      : stage === "held" || stage === "queued"
        ? "warn"
        : "info";

function stagesHtml(view: LaunchView) {
  const protectedPath =
    view.stage === "protecting" || view.stage === "protected";
  const steps = protectedPath
    ? ["queued", "starting", "observing", "protecting", "protected"]
    : view.stage === "held"
      ? ["queued", "starting", "observing", "held"]
      : path;
  const at = steps.indexOf(view.stage);
  return `<ol class="la-stages">${steps.map((stage, index) => `<li class="${index < at ? "done" : index === at ? `cur la-${stageTone(stage)}` : ""}">${esc(stage)}</li>`).join("")}</ol>`;
}

function comparisonHtml(view: LaunchView) {
  const c = view.comparison;
  if (!c) return '<p class="fempty">No comparison yet.</p>';
  if (c.status !== "ready")
    return `<p>${chip(c.status, "warn")} ${esc(c.reason ?? "")}</p>`;
  const top = Math.max(...c.groups.map((g) => g.value ?? 0), 0) || 1;
  return `<p class="muted">${esc(c.experiment ?? "")} · ${esc(c.metric ?? "")}${c.observedAt ? ` · ${esc(when(c.observedAt))}` : ""}</p>
    <div class="la-ab">${c.groups.map((g) => `<div class="la-ab-row"><span class="la-ab-n">${esc(g.variant)}</span><span class="la-ab-bar"><i style="width:${((g.value ?? 0) / top) * 100}%"></i></span><b class="num">${pct(g.value)}</b><span class="muted num">n=${g.sampleCount ?? "–"}</span></div>`).join("")}</div>
    <p>Difference <b class="num">${c.difference === null ? "–" : `${c.difference > 0 ? "+" : ""}${(c.difference * 100).toFixed(1)} pp`}</b>${c.criteria ? ` · <span class="muted">${esc(c.criteria)}</span>` : ""}</p>`;
}

function checksHtml(view: LaunchView) {
  if (view.checks.length === 0)
    return '<p class="fempty">No protection check yet.</p>';
  return `<div class="tbl-wrap"><table><thead><tr><th>Checked</th><th>Metric</th><th>Group</th><th class="num">Value</th><th class="num">Limit</th><th class="num">Sample</th><th></th></tr></thead><tbody>${view.checks
    .slice(0, 6)
    .flatMap((check) =>
      check.readings.map(
        (r, index) =>
          `<tr><td class="c-time">${index === 0 ? esc(when(check.time)) : ""}</td><td>${esc(r.metric)}</td><td>${esc(r.variant ?? "service")}</td><td class="num">${r.value === null ? "–" : esc(r.value)}</td><td class="num">${r.limit === null ? "–" : `${r.worseWhen === "lower" ? "≥ " : "≤ "}${esc(r.limit)}`}</td><td class="num">${r.sampleCount ?? "–"}${r.minimumSample ? `/${r.minimumSample}` : ""}</td><td>${r.problem ? chip(r.problem, "warn") : r.breached ? chip("breach", "bad") : chip("ok", "ok")}</td></tr>`,
      ),
    )
    .join(
      "",
    )}</tbody></table></div>${view.checks.length > 6 ? `<p class="muted">Newest 6 of ${view.checks.length} checks.</p>` : ""}`;
}

function cardHtml(view: LaunchView) {
  const policy = view.policy;
  return `<article class="card ar-section la-card" id="la-${esc(view.row.id)}">
    <div class="sec-h"><h3 class="sec-t">${esc(view.area ?? "launch")}</h3>
      ${chip(view.stage, stageTone(view.stage))}
      <span class="sec-n">${view.row.artifactTitle ? esc(view.row.artifactTitle) : esc(short(view.row.id))} · ${esc(view.service ?? "")} ${esc(view.environment ?? "")} · admission #${esc(view.row.admissionOrder)}</span></div>
    <div class="ar-body">
      ${stagesHtml(view)}
      ${view.reason ? `<p class="la-reason">${esc(view.reason)}</p>` : ""}
      ${view.queue ? `<p>${chip(`${view.queue.position} of ${view.queue.waiting} waiting in ${view.area}`, "warn")}${view.queue.holder ? ` behind <button type="button" class="link-btn" data-goto="la-${esc(view.queue.holder)}">${esc(short(view.queue.holder))}</button>` : ""}</p>` : ""}
      ${view.pending ? `<p>${chip(`waiting: ${view.pending.kind ?? "person"}`, "warn")} ${esc(view.pending.reason ?? "")} <span class="muted">${view.pending.actions.map(esc).join(" · ")}</span></p>` : ""}
      <p class="muted">${view.exposedAt ? `Exposed ${esc(when(view.exposedAt))}` : "Not exposed"}${view.windowEnd ? ` · window ends ${esc(when(view.windowEnd))}` : ""}${view.nextCheckAt ? ` · next check ${esc(when(view.nextCheckAt))}` : ""}${view.breached ? ` · ${chip("protection breached", "bad")}` : ""}</p>
      <div class="la-cols">
        <div><h4>A/B comparison</h4>${comparisonHtml(view)}</div>
        <div><h4>Effects</h4>${view.effects.length ? `<ul class="ex-steps">${view.effects.map((e) => `<li><b>${esc(e.effect)}</b> ${chip(e.outcome, e.outcome === "confirmed" ? "ok" : e.outcome === "failed" ? "bad" : "info")}${e.reason ? ` <span class="muted">${esc(e.reason)}</span>` : ""}</li>`).join("")}</ul>` : '<p class="fempty">None yet.</p>'}
          <h4>Decisions</h4>${view.decisions.length ? `<ul class="ex-steps">${view.decisions.map((d) => `<li><b>${esc(d.row.person)}</b> asked ${esc(d.action ?? "?")}${d.roles.length ? ` as ${esc(d.roles.join(", "))}` : ""} · ${esc(when(d.row.time))} ${d.accepted === null ? chip("unanswered", "warn") : d.accepted ? chip("accepted", "ok") : chip("refused", "bad")}${d.reason ? ` <span class="muted">${esc(d.reason)}</span>` : ""}${d.note ? `<br><span class="muted">“${esc(d.note)}”</span>` : ""}</li>`).join("")}</ul>` : '<p class="fempty">None.</p>'}
        </div>
      </div>
      <h4>Protection checks</h4>${checksHtml(view)}
      <details class="ar-history"><summary>Approved rollout</summary>
        ${view.rolloutHash ? `<p><button type="button" class="btn-s" data-view="${esc(view.rolloutHash)}" data-path="rollout.json">View rollout.json</button>${view.specHash ? ` <button type="button" class="btn-s" data-view="${esc(view.specHash)}" data-path="spec.md">View spec.md</button>` : ""}</p>` : ""}
        ${policy ? readableHtml(policy) : '<p class="fempty">Not read yet.</p>'}
      </details>
    </div>
  </article>`;
}

export function launchesViewOf(root: HTMLElement) {
  root.innerHTML =
    '<div class="ar-list-head"><h2>Launches</h2></div><div id="la-body"></div>';
  const body = root.querySelector<HTMLElement>("#la-body") as HTMLElement;
  let request: AbortController | undefined;
  body.addEventListener("click", (e) => {
    const go = (e.target as HTMLElement).closest<HTMLElement>("[data-goto]");
    if (go)
      document
        .getElementById(go.dataset.goto ?? "")
        ?.scrollIntoView({ block: "start" });
  });
  return {
    cancel: () => request?.abort(),
    async show() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      body.innerHTML = '<p class="fempty">Loading launches…</p>';
      try {
        const response = await fetch("/api/launches", { signal });
        const read = (await response.json()) as Read<LaunchesRead>;
        if (signal.aborted) return;
        if (!read.ok) {
          body.innerHTML = `<div class="problem">${esc(read.problem.kind)}: ${esc(read.problem.message)}</div>`;
          return;
        }
        const views = orderedLaunches(launchesView(read.data));
        const going = views.filter((view) => !view.final);
        const ended = views.filter((view) => view.final);
        body.innerHTML = `${going.map(cardHtml).join("") || '<p class="fempty">No launch is going.</p>'}
          ${ended.length ? `<h3 class="sec-t la-ended">Ended</h3>${ended.map(cardHtml).join("")}` : ""}`;
      } catch {
        if (!signal.aborted)
          body.innerHTML =
            '<div class="problem">Could not read launches.</div>';
      }
    },
  };
}
