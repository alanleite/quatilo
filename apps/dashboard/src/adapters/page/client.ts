// The page in the browser: follows the board over Server-Sent Events (or a
// frozen snapshot) and draws the header, the tiles, the runs timeline, the
// events, the queue and loose contents. Decisions come from the domain, which
// the server bundles with this file; this file only draws and listens.
import type { Board } from "../../domain/board.ts";
import {
  type EventFilter,
  eventFacetsOf,
  eventKeeps,
  isEventFiltering,
  noEventFilter,
} from "../../domain/events.ts";
import {
  knownUntil,
  type Live,
  type LiveEvent,
  liveLabel,
  liveStart,
  liveStep,
} from "../../domain/live.ts";
import type { FactRow, Problem, WorkItemRow } from "../../domain/rows.ts";
import {
  type StudioKind,
  type StudioNames,
  type StudioStory,
  shortId,
  studioNamesOf,
  studioStoryOf,
} from "../../domain/studio-facts.ts";
import type {
  FileRef,
  RunState,
  Timeline,
  TimelineRun,
} from "../../domain/timeline.ts";
import {
  factMatches,
  filterOptions,
  isFiltering,
  matches,
  noFilter,
  type TimelineFilter,
  ticksOf,
  tilesOf,
} from "../../domain/view.ts";
import { dur, esc, fDay, hm, hms, kb, ms3, tok } from "./format.ts";
import { artifactsView } from "./artifacts-view.ts";
import { executionsView } from "./executions-view.ts";
import { installationView } from "./installation-view.ts";
import { launchesViewOf } from "./launches-view.ts";
import { readableBlock, readableClick } from "./readable-view.ts";
import { tablesView } from "./tables-view.ts";

type Snapshot = Readonly<{ board: Board }>;
declare global {
  interface Window {
    __QUATILO_SNAPSHOT__?: Snapshot;
    __dashboard?: unknown;
  }
}

/* ---------- helpers ---------- */
const $ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
) => root.querySelector(selector) as T;
const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document,
) => [...root.querySelectorAll(selector)] as T[];
const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const STATES: readonly { id: RunState; name: string }[] = [
  { id: "completed", name: "Completed" },
  { id: "running", name: "Running" },
  { id: "retried", name: "Retried" },
  { id: "failed", name: "Failed" },
];
const SNAME: Record<RunState, string> = {
  completed: "Completed",
  running: "Running",
  retried: "Retried",
  failed: "Failed",
};
const ITEM_STATE: Record<string, string> = {
  waiting: "waiting",
  claimed: "running",
  completed: "completed",
  "given-up": "given up",
};

/* ---------- state ---------- */
type Run = TimelineRun &
  Readonly<{ t0: number; t1: number | null; row: number }>;
type Model = Readonly<{
  timeline: Timeline;
  runs: readonly Run[];
  byKey: ReadonlyMap<string, Run>;
  byItem: ReadonlyMap<string, readonly Run[]>;
  rowsBefore: ReadonlyMap<string, number>;
  names: StudioNames;
  stories: ReadonlyMap<string, StudioStory>;
}>;

const snapshot = window.__QUATILO_SNAPSHOT__;
let board: Board | null = null;
let model: Model = buildModel(null);
let offsetMs = 0;
let frozenAt: number | null = null;
const now = () => frozenAt ?? Date.now() + offsetMs;
const view = { t0: 0, t1: 1, follow: true, win: 3_600_000 };
let filter: TimelineFilter = noFilter;
const collapsed = new Set<string>();
let selKey: string | null = null;
let drawerKey: string | null = null;
let hoverKey: string | null = null;
let eventsShown = 60;
let eventFilter: EventFilter = noEventFilter;
const openPayload = new Set<string>();
const seenFacts = new Set<string>();
const freshFacts = new Map<string, number>();
const seenRuns = new Set<string>();
const freshRuns = new Map<string, number>();
let live: Live = liveStart(Date.now());
let source: EventSource | null = null;
let firstBoard = true;

function buildModel(next: Board | null): Model {
  const timeline: Timeline =
    next?.timeline.ok === true
      ? next.timeline.data
      : {
          runs: [],
          groups: [{ id: "runner", name: "Runner", lanes: 1 }],
          links: [],
          byRunner: false,
        };
  const rowsBefore = new Map<string, number>();
  let rows = 0;
  for (const group of timeline.groups) {
    rowsBefore.set(group.id, rows);
    rows += group.lanes;
  }
  const runs = timeline.runs.map(
    (run): Run => ({
      ...run,
      t0: Date.parse(run.start),
      t1: run.end === null ? null : Date.parse(run.end),
      row: (rowsBefore.get(run.group) ?? 0) + run.lane,
    }),
  );
  const facts = next?.facts.ok ? next.facts.data.rows : [];
  const names = studioNamesOf(
    next?.queue.ok ? next.queue.data.items : [],
    facts,
  );
  return {
    timeline,
    runs,
    byKey: new Map(runs.map((run) => [run.key, run])),
    byItem: Map.groupBy(runs, (run) => run.itemId),
    rowsBefore,
    names,
    stories: new Map(
      facts.flatMap((fact) => {
        const story = studioStoryOf(fact, names);
        return story === null ? [] : [[fact.order, story] as const];
      }),
    ),
  };
}

/** The board is known up to here: now while live, else the last time the server was heard. */
const knownAt = () =>
  snapshot ? now() : Math.min(now(), knownUntil(live, Date.now()) + offsetMs);
const endOf = (run: Run) => run.t1 ?? knownAt();
const groupName = (id: string) =>
  model.timeline.groups.find((group) => group.id === id)?.name ?? id;
const filtering = () => isFiltering(filter);
const keeps = (run: Run) => matches(run, filter);
const items = (): readonly WorkItemRow[] =>
  board?.queue.ok ? board.queue.data.items : [];

/* ---------- DOM refs ---------- */
const body = $("#tl-body");
const axis = $("#tl-axis");
const groupsEl = $("#tl-groups");
const grid = $("#tl-grid");
const linkSvg = $<SVGSVGElement>("#tl-links");
const nowLine = $("#tl-now");
const brush = $("#tl-brush");
const brushCanvas = $<HTMLCanvasElement>("canvas", brush);
const brushWin = $(".brush-win", brush);
const tip = $("#tip");
const drawer = $("#drawer");
const viewer = $("#viewer");
const measure = document
  .createElement("canvas")
  .getContext("2d") as CanvasRenderingContext2D;
let barFont = "600 12px sans-serif";
let laneH = 26;
let laneGap = 6;
let labelPad = 9;
let tickMin = 6;
const widths = new Map<string, number>();
const textW = (text: string) => {
  const key = barFont + text;
  let w = widths.get(key);
  if (w === undefined) {
    measure.font = barFont;
    w = measure.measureText(text).width;
    widths.set(key, w);
  }
  return w;
};
function readMetrics() {
  laneH = Number.parseFloat(css("--lane-h")) || 26;
  laneGap = Number.parseFloat(css("--lane-gap")) || 6;
  labelPad = Number.parseFloat(css("--label-pad")) || 9;
  tickMin = Number.parseFloat(css("--tick-min")) || 6;
  const probe = document.createElement("div");
  probe.className = "bar";
  probe.innerHTML = '<span class="bl">x</span>';
  probe.style.cssText = "position:absolute;visibility:hidden;left:-999px";
  groupsEl.appendChild(probe);
  const style = getComputedStyle($(".bl", probe));
  barFont = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  probe.remove();
  widths.clear();
}

/* ---------- groups ---------- */
type GroupEls = {
  g: HTMLElement;
  lanes: HTMLElement;
  meta: HTMLElement;
  slots: HTMLElement;
  bars: Map<string, HTMLElement & { _label?: string }>;
  bgKey: string;
};
const groupEls = new Map<string, GroupEls>();
function syncGroups() {
  const ids = model.timeline.groups.map((group) => group.id);
  if (ids.join("|") === [...groupEls.keys()].join("|")) return;
  groupsEl.innerHTML = "";
  groupEls.clear();
  for (const group of model.timeline.groups) {
    const g = document.createElement("div");
    g.className = "grp";
    g.innerHTML = `<button class="grp-h" type="button" aria-expanded="true"><span class="grp-caret" aria-hidden="true"></span><span class="grp-name"></span><span class="grp-meta"></span><span class="grp-slots"></span></button><div class="lanes"></div>`;
    $(".grp-h", g).addEventListener("click", () => {
      collapsed.has(group.id)
        ? collapsed.delete(group.id)
        : collapsed.add(group.id);
      render();
    });
    groupsEl.appendChild(g);
    groupEls.set(group.id, {
      g,
      lanes: $(".lanes", g),
      meta: $(".grp-meta", g),
      slots: $(".grp-slots", g),
      bars: new Map(),
      bgKey: "",
    });
  }
}

/* ---------- view math ---------- */
const W = () => groupsEl.clientWidth || 1;
const X = (t: number) => ((t - view.t0) / (view.t1 - view.t0)) * W();
const T = (x: number) => view.t0 + (x / W()) * (view.t1 - view.t0);
const MIN_SPAN = 4000;
const MAX_SPAN = 26 * 3_600_000;
function setSpan(t0: number, t1: number) {
  const span = Math.min(MAX_SPAN, Math.max(MIN_SPAN, t1 - t0));
  const mid = (t0 + t1) / 2;
  view.t0 = mid - span / 2;
  view.t1 = mid + span / 2;
}
function followFrame() {
  if (!view.follow) return;
  const span = view.t1 - view.t0;
  view.t1 = now() + span * 0.06;
  view.t0 = view.t1 - span;
}
function syncFollow() {
  $("#follow").setAttribute("aria-pressed", String(view.follow));
}
function setWindow(ms: number) {
  view.win = ms;
  view.follow = true;
  view.t1 = now() + ms * 0.06;
  view.t0 = view.t1 - ms;
  for (const button of $$("#win button"))
    button.setAttribute(
      "aria-pressed",
      String(Number(button.dataset.ms) === ms),
    );
  syncFollow();
  render();
  renderTiles();
}
function zoomAt(factor: number, t: number) {
  const span = view.t1 - view.t0;
  const next = Math.min(MAX_SPAN, Math.max(MIN_SPAN, span * factor));
  if (view.follow) {
    view.t1 = now() + next * 0.06;
    view.t0 = view.t1 - next;
  } else {
    const r = (t - view.t0) / span;
    view.t0 = t - r * next;
    view.t1 = view.t0 + next;
  }
  render();
}
function panBy(px: number) {
  const dt = (px / W()) * (view.t1 - view.t0);
  view.t0 += dt;
  view.t1 += dt;
  if (dt < 0 || view.t1 < now()) {
    view.follow = false;
    syncFollow();
  }
  const span = view.t1 - view.t0;
  if (view.t1 > now() + span * 0.5) {
    view.t1 = now() + span * 0.5;
    view.t0 = view.t1 - span;
  }
  render();
}
function fit(runs: readonly Run[]) {
  if (runs.length === 0) return;
  const a = Math.min(...runs.map((run) => run.t0));
  const b = Math.max(...runs.map(endOf));
  const margin = Math.max(4000, (b - a) * 0.08);
  view.follow = false;
  syncFollow();
  setSpan(a - margin, b + margin);
  render();
}
function reveal(run: Run) {
  const span = view.t1 - view.t0;
  const e = endOf(run);
  if (run.t0 >= view.t0 + span * 0.05 && e <= view.t1 - span * 0.05) return;
  if (e - run.t0 > span * 0.8)
    setSpan(run.t0 - (e - run.t0) * 0.15, e + (e - run.t0) * 0.15);
  else {
    const mid = (run.t0 + e) / 2;
    view.t0 = mid - span / 2;
    view.t1 = mid + span / 2;
  }
  if (view.t1 < now()) {
    view.follow = false;
    syncFollow();
  }
}

/* ---------- axis ---------- */
function renderAxis() {
  const local = -new Date(now()).getTimezoneOffset() * 60_000;
  const { step, ticks } = ticksOf(view.t0, view.t1, W(), 110, local);
  const left = groupsEl.offsetLeft;
  let a = "";
  let g = "";
  for (const tick of ticks) {
    const x = (X(tick.time) + left).toFixed(1);
    a += `<span class="tick${tick.major ? " major" : ""}" style="left:${x}px">${step < 60_000 ? hms(tick.time) : step >= 21_600_000 ? `${fDay.format(new Date(tick.time))} ${hm(tick.time)}` : hm(tick.time)}</span>`;
    g += `<i class="${tick.major ? "major" : ""}" style="left:${x}px"></i>`;
  }
  const nx = X(now());
  if (nx >= -2 && nx <= W() + 2)
    a += `<span class="tick now-tick" style="left:${(nx + left).toFixed(1)}px">${snapshot ? "snapshot" : "now"} ${hms(now())}</span>`;
  axis.innerHTML = a;
  grid.innerHTML = g;
}

/* ---------- bars ---------- */
const laneTop = (run: Run) =>
  collapsed.has(run.group) ? 0 : run.lane * (laneH + laneGap);
function render() {
  if (groupEls.size === 0) return;
  followFrame();
  const n = now();
  const w = W();
  const active = filtering();
  for (const group of model.timeline.groups) {
    const G = groupEls.get(group.id);
    if (!G) continue;
    const isC = collapsed.has(group.id);
    G.g.classList.toggle("collapsed", isC);
    $(".grp-h", G.g).setAttribute("aria-expanded", String(!isC));
    $(".grp-name", G.g).textContent = group.name;
    const lanes = isC ? 1 : group.lanes;
    G.lanes.style.height = `${lanes * laneH + (lanes - 1) * laneGap}px`;
    const mine = model.runs.filter((run) => run.group === group.id);
    const running = mine.filter((run) => run.t1 === null);
    G.meta.textContent = `${group.lanes} ${model.timeline.byRunner ? (group.lanes === 1 ? "place" : "places") : group.lanes === 1 ? "lane" : "lanes"} · ${running.length ? `${running.length} running` : "idle"}`;
    G.slots.innerHTML = Array.from(
      { length: Math.min(group.lanes, 24) },
      (_, i) =>
        `<i class="${running.some((run) => run.lane === i) ? "on" : ""}"></i>`,
    ).join("");
    const bgKey = `${lanes}/${laneH}/${laneGap}`;
    if (G.bgKey !== bgKey) {
      for (const bg of $$(".lane-bg", G.lanes)) bg.remove();
      for (let i = 0; i < lanes; i++) {
        const bg = document.createElement("div");
        bg.className = "lane-bg";
        bg.style.top = `${i * (laneH + laneGap)}px`;
        bg.style.height = `${laneH}px`;
        G.lanes.prepend(bg);
      }
      G.bgKey = bgKey;
    }
    const seen = new Set<string>();
    for (const run of mine) {
      let x0 = X(run.t0);
      const x1 = X(endOf(run));
      if (x1 < -40 || x0 > w + 40) continue;
      seen.add(run.key);
      let el = G.bars.get(run.key);
      if (!el) {
        el = document.createElement("div") as HTMLElement & { _label?: string };
        el.dataset.key = run.key;
        el.setAttribute("role", "button");
        el.innerHTML = '<span class="bl"></span><i class="fb"></i>';
        G.lanes.appendChild(el);
        G.bars.set(run.key, el);
      }
      let bw = x1 - x0;
      const tick = bw < tickMin;
      if (tick) {
        x0 = x0 + bw / 2 - tickMin / 2;
        bw = tickMin;
      }
      const ok = keeps(run);
      const fresh = (freshRuns.get(run.key) ?? 0) > performance.now() - 1200;
      el.className = `bar s-${run.state}${run.leaseExpired ? " expired" : ""}${run.fallback ? " fallback" : ""}${tick ? " tick" : ""}${active && !ok ? " dim" : ""}${active && ok ? " match" : ""}${filter.flowRun && ok ? " flow" : ""}${run.key === selKey ? " sel" : ""}${run.key === drawerKey ? " open" : ""}${fresh ? " fresh" : ""}${isC ? " stacked" : ""}`;
      el.style.transform = `translate(${x0.toFixed(1)}px, ${laneTop(run)}px)`;
      el.style.width = `${bw.toFixed(1)}px`;
      el.style.height = `${laneH}px`;
      const short = String(run.ordinal);
      const label =
        tick || isC
          ? ""
          : bw >= textW(run.name) + labelPad * 2
            ? run.name
            : bw >= textW(short) + labelPad * 2
              ? short
              : "";
      if (label !== el._label) {
        (el.firstChild as HTMLElement).textContent = label;
        el._label = label;
      }
      el.setAttribute(
        "aria-label",
        `${run.name}, attempt ${run.attempt}, ${SNAME[run.state]}${run.fallback ? `, on the fallback model: ${run.fallback.text}` : ""}, ${run.flowRun ?? "no flow run"}`,
      );
    }
    for (const [key, el] of G.bars)
      if (!seen.has(key)) {
        el.remove();
        G.bars.delete(key);
      }
  }
  renderLinks();
  const nx = X(n);
  nowLine.style.transform = `translateX(${(nx + groupsEl.offsetLeft).toFixed(1)}px)`;
  nowLine.style.display = nx < -2 || nx > w + 2 ? "none" : "";
  renderAxis();
  renderBrushWindow();
  const count = $("#tl-count");
  const kept = model.runs.filter(keeps).length;
  count.textContent = active
    ? `${kept} of ${model.runs.length} attempts`
    : `${model.runs.length} attempts`;
}
function barBox(run: Run) {
  const G = groupEls.get(run.group);
  const y = (G?.lanes.offsetTop ?? 0) + laneTop(run) + laneH / 2;
  return { x0: X(run.t0), x1: X(endOf(run)), y };
}
function renderLinks() {
  const w = body.clientWidth;
  const h = body.clientHeight;
  linkSvg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const off = groupsEl.offsetLeft;
  const hotKeys = new Set([hoverKey, selKey, drawerKey]);
  let html = "";
  for (const link of model.timeline.links) {
    const a = model.byKey.get(link.from);
    const b = model.byKey.get(link.to);
    if (!a || !b) continue;
    const A = barBox(a);
    const B = barBox(b);
    if ((A.x1 < -50 && B.x0 < -50) || (A.x1 > w + 50 && B.x0 > w + 50))
      continue;
    const x1 = A.x1 + off;
    const x2 = B.x0 + off;
    const hot = hotKeys.has(a.key) || hotKeys.has(b.key);
    const instant = A.x1 - A.x0 < tickMin;
    if (!hot && Math.abs(x2 - x1) < 10 && !(link.crossGroup && !instant))
      continue;
    const dx = Math.max(24, Math.abs(x2 - x1) * 0.5);
    const dim = filtering() && !(keeps(a) || keeps(b));
    html += `<path class="link${link.crossGroup ? " cross" : ""}${dim ? " dim" : ""}${hot ? " hot" : ""}" d="M${x1.toFixed(1)},${A.y.toFixed(1)} C${(x1 + dx).toFixed(1)},${A.y.toFixed(1)} ${(x2 - dx).toFixed(1)},${B.y.toFixed(1)} ${x2.toFixed(1)},${B.y.toFixed(1)}" marker-end="url(#arrow)"/><circle class="link-dot${dim ? " dim" : ""}" cx="${x1.toFixed(1)}" cy="${A.y.toFixed(1)}" r="2.5"/>`;
  }
  linkSvg.innerHTML = `<defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" class="link-head"/></marker></defs>${html}`;
}

/* ---------- brush ---------- */
function brushDomain(): [number, number] {
  const n = now();
  const first = model.runs.length
    ? Math.min(...model.runs.map((run) => run.t0))
    : n - view.win;
  const d0 = Math.min(view.t0, first);
  const d1 = Math.max(view.t1, n);
  const margin = (d1 - d0) * 0.03;
  return [d0 - margin, d1 + margin];
}
let lastBrush = 0;
function drawBrush(force: boolean) {
  const p = performance.now();
  if (!force && p - lastBrush < 500) return;
  lastBrush = p;
  const dpr = devicePixelRatio || 1;
  const w = brush.clientWidth;
  const h = brush.clientHeight;
  brushCanvas.width = w * dpr;
  brushCanvas.height = h * dpr;
  brushCanvas.style.width = `${w}px`;
  brushCanvas.style.height = `${h}px`;
  const ctx = brushCanvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  const [d0, d1] = brushDomain();
  const colors: Record<RunState, string> = {
    completed: css("--c-completed-brush"),
    running: css("--c-running"),
    retried: css("--c-retried"),
    failed: css("--c-failed"),
  };
  const rows = Math.max(
    1,
    model.timeline.groups.reduce((sum, group) => sum + group.lanes, 0) +
      model.timeline.groups.length -
      1,
  );
  const rh = (h - 6) / rows;
  for (const run of model.runs) {
    const x0 = ((run.t0 - d0) / (d1 - d0)) * w;
    const x1 = ((endOf(run) - d0) / (d1 - d0)) * w;
    const groupIndex = model.timeline.groups.findIndex(
      (group) => group.id === run.group,
    );
    ctx.fillStyle = colors[run.state];
    ctx.globalAlpha = filtering() && !keeps(run) ? 0.18 : 0.9;
    ctx.fillRect(
      x0,
      3 + (run.row + groupIndex) * rh,
      Math.max(1.5, x1 - x0),
      Math.max(1, rh - 0.6),
    );
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = css("--c-now");
  ctx.fillRect(((now() - d0) / (d1 - d0)) * w - 0.5, 0, 1, h);
}
function renderBrushWindow() {
  drawBrush(false);
  const [d0, d1] = brushDomain();
  const w = brush.clientWidth;
  const a = ((view.t0 - d0) / (d1 - d0)) * w;
  const b = ((view.t1 - d0) / (d1 - d0)) * w;
  brushWin.style.transform = `translateX(${a.toFixed(1)}px)`;
  brushWin.style.width = `${Math.max(6, b - a).toFixed(1)}px`;
}
{
  let mode: "move" | "l" | "r" | null = null;
  let sx = 0;
  let s0 = 0;
  let s1 = 0;
  brush.addEventListener("pointerdown", (e) => {
    const [d0, d1] = brushDomain();
    const rect = brush.getBoundingClientRect();
    const t = d0 + ((e.clientX - rect.left) / brush.clientWidth) * (d1 - d0);
    const target = e.target as HTMLElement;
    mode = target.classList.contains("h-l")
      ? "l"
      : target.classList.contains("h-r")
        ? "r"
        : "move";
    if (!target.closest(".brush-win")) {
      const span = view.t1 - view.t0;
      view.t0 = t - span / 2;
      view.t1 = t + span / 2;
    }
    sx = e.clientX;
    s0 = view.t0;
    s1 = view.t1;
    view.follow = false;
    syncFollow();
    try {
      brush.setPointerCapture(e.pointerId);
    } catch {}
    render();
    e.preventDefault();
  });
  brush.addEventListener("pointermove", (e) => {
    if (!mode) return;
    const [d0, d1] = brushDomain();
    const dt = ((e.clientX - sx) / brush.clientWidth) * (d1 - d0);
    if (mode === "move") {
      view.t0 = s0 + dt;
      view.t1 = s1 + dt;
    }
    if (mode === "l") view.t0 = Math.min(s0 + dt, view.t1 - MIN_SPAN);
    if (mode === "r") view.t1 = Math.max(s1 + dt, view.t0 + MIN_SPAN);
    render();
  });
  const up = () => {
    if (mode && view.t1 >= now()) {
      view.follow = true;
      syncFollow();
    }
    mode = null;
  };
  brush.addEventListener("pointerup", up);
  brush.addEventListener("pointercancel", up);
}

/* ---------- pointer on the timeline ---------- */
{
  const points = new Map<number, number>();
  let drag: { x: number; last: number; bar: HTMLElement | null } | null = null;
  let pinch: { d: number; span: number; mid: number } | null = null;
  let moved = false;
  body.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = groupsEl.getBoundingClientRect();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)
        panBy((e.shiftKey ? e.deltaY : e.deltaX) || 0);
      else zoomAt(Math.exp(e.deltaY * 0.0022), T(e.clientX - rect.left));
    },
    { passive: false },
  );
  body.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement;
    if (target.closest(".grp-h")) return;
    points.set(e.pointerId, e.clientX);
    if (points.size === 2) {
      const [a, b] = [...points.values()] as [number, number];
      pinch = {
        d: Math.abs(a - b),
        span: view.t1 - view.t0,
        mid: T((a + b) / 2 - groupsEl.getBoundingClientRect().left),
      };
      drag = null;
    } else {
      drag = { x: e.clientX, last: e.clientX, bar: target.closest(".bar") };
      moved = false;
    }
    try {
      body.setPointerCapture(e.pointerId);
    } catch {}
  });
  body.addEventListener("pointermove", (e) => {
    if (points.has(e.pointerId)) points.set(e.pointerId, e.clientX);
    if (pinch && points.size === 2) {
      const [a, b] = [...points.values()] as [number, number];
      const d = Math.max(10, Math.abs(a - b));
      const span = Math.min(
        MAX_SPAN,
        Math.max(MIN_SPAN, pinch.span * (pinch.d / d)),
      );
      view.follow = false;
      syncFollow();
      view.t0 = pinch.mid - span / 2;
      view.t1 = pinch.mid + span / 2;
      render();
      return;
    }
    if (drag) {
      if (Math.abs(e.clientX - drag.x) > 4) {
        moved = true;
        body.classList.add("dragging");
        hideTip();
      }
      if (moved) {
        panBy(drag.last - e.clientX);
        drag.last = e.clientX;
      }
      return;
    }
    hover(e);
  });
  const end = (e: PointerEvent) => {
    points.delete(e.pointerId);
    if (points.size < 2) pinch = null;
    if (drag && !moved && drag.bar?.isConnected) {
      const run = model.byKey.get(drag.bar.dataset.key ?? "");
      if (run) openDrawer(run.key);
    }
    drag = null;
    body.classList.remove("dragging");
  };
  body.addEventListener("pointerup", end);
  body.addEventListener("pointercancel", end);
  body.addEventListener("pointerleave", () => hideTip());
  body.addEventListener("dblclick", (e) =>
    zoomAt(0.5, T(e.clientX - groupsEl.getBoundingClientRect().left)),
  );
}

/* ---------- tooltip ---------- */
function retryNote(run: Run) {
  const own = model.byItem.get(run.itemId) ?? [];
  const prev = own.find((other) => other.attempt === run.attempt - 1);
  const next = own.find((other) => other.attempt === run.attempt + 1);
  const named = model.timeline.byRunner;
  if (prev) {
    const how = prev.ending === "lease-expired" ? "lost its lease" : "failed";
    return named
      ? `retry of attempt ${prev.attempt} on ${groupName(prev.group)}, which ${how}`
      : `retry of attempt ${prev.attempt}, which ${how}`;
  }
  if (next)
    return named
      ? `retried on ${groupName(next.group)} (attempt ${next.attempt})`
      : `retried in attempt ${next.attempt}`;
  return "";
}
const placeText = (run: Run) =>
  `${groupName(run.group)} · place ${run.place ?? run.lane}`;
function tipHtml(run: Run) {
  const note = retryNote(run);
  return `<div class="tip-h"><span class="tip-name">${esc(run.name)}</span><span class="badge b-${run.state}">${SNAME[run.state]}</span></div>
  <dl class="kv">
    <dt>Machine</dt><dd>${esc(placeText(run))}</dd>
    <dt>Start</dt><dd class="num">${hms(run.t0)}</dd>
    <dt>Duration</dt><dd class="num">${dur(endOf(run) - run.t0)}${run.t1 === null ? (run.leaseExpired ? " · lease expired" : " · running") : ""}</dd>
    <dt>Attempt</dt><dd>${run.attempt} of ${run.attempts}</dd>
    <dt>Model</dt><dd class="mono">${esc(run.model ?? "–")}</dd>${
      run.fallback
        ? `
    <dt>Fallback</dt><dd>${esc(run.fallback.text)}</dd>`
        : ""
    }
    <dt>Skill</dt><dd class="mono">${esc(run.skill ?? "–")}</dd>
  </dl>${note ? `<div class="tip-note">${esc(note)}</div>` : ""}${run.diagnostic ? `<div class="tip-note bad">${esc(run.diagnostic)}</div>` : ""}<div class="tip-foot">click to open · ${esc(run.flowRun ?? "no flow run")}</div>`;
}
function hover(e: PointerEvent) {
  const bar = (e.target as HTMLElement).closest?.(".bar") as HTMLElement | null;
  if (!bar || e.pointerType === "touch") {
    hideTip();
    return;
  }
  const run = model.byKey.get(bar.dataset.key ?? "");
  if (!run) return;
  if (hoverKey !== run.key) {
    hoverKey = run.key;
    tip.innerHTML = tipHtml(run);
    renderLinks();
  }
  tip.classList.add("on");
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let x = e.clientX + 14;
  let y = e.clientY + 16;
  if (x + tw > innerWidth - 8) x = e.clientX - tw - 14;
  if (y + th > innerHeight - 8) y = e.clientY - th - 12;
  tip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
}
function hideTip() {
  if (hoverKey) {
    hoverKey = null;
    renderLinks();
  }
  tip.classList.remove("on");
}

/* ---------- keyboard ---------- */
function navigate(key: string) {
  const pool = model.runs
    .filter((run) => !filtering() || keeps(run))
    .toSorted((a, b) => a.t0 - b.t0 || a.row - b.row);
  if (pool.length === 0) return;
  const current = selKey ? model.byKey.get(selKey) : undefined;
  if (!current || !pool.includes(current)) {
    const start = pool.findLast((run) => run.t0 <= view.t1) ?? (pool[0] as Run);
    selKey = start.key;
    reveal(start);
    render();
    return;
  }
  let next: Run | undefined;
  if (key === "ArrowRight" || key === "ArrowLeft") {
    const step = key === "ArrowRight" ? 1 : -1;
    const lane = pool.filter((run) => run.row === current.row);
    next =
      lane[lane.indexOf(current) + step] ?? pool[pool.indexOf(current) + step];
  } else {
    const dir = key === "ArrowDown" ? 1 : -1;
    const mid = (current.t0 + endOf(current)) / 2;
    const rows = model.timeline.groups.reduce(
      (sum, group) => sum + group.lanes,
      0,
    );
    for (let row = current.row + dir; row >= 0 && row < rows; row += dir) {
      const candidates = pool.filter((run) => run.row === row);
      if (candidates.length) {
        next = candidates.reduce((a, b) =>
          Math.abs((a.t0 + endOf(a)) / 2 - mid) <=
          Math.abs((b.t0 + endOf(b)) / 2 - mid)
            ? a
            : b,
        );
        break;
      }
    }
  }
  if (next) {
    selKey = next.key;
    reveal(next);
    if (drawerKey) openDrawer(next.key);
    render();
  }
}
document.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  const typing = target.matches("input, select, textarea");
  if (e.key === "Escape") {
    if (viewer.classList.contains("on")) return closeViewer();
    if (drawerKey) return closeDrawer();
    if (typing) return target.blur();
    if (filtering()) return clearFilters();
    selKey = null;
    render();
    return;
  }
  if (typing) {
    if (e.key === "Enter" && target.id === "q") {
      const found = model.runs.filter(keeps).toSorted((a, b) => b.t0 - a.t0)[0];
      if (found) {
        reveal(found);
        openDrawer(found.key);
      }
    }
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const numbered = viewNames[Number(e.key) - 1];
  if (/^[1-9]$/.test(e.key) && numbered) {
    location.hash = `#/${numbered}`;
    return;
  }
  if (currentView !== "runs") {
    if (e.key === "/") {
      e.preventDefault();
      if (currentView === "artifacts") artifacts.focusSearch();
      else if (currentView === "executions") executions.focusSearch();
      else if (currentView === "tables") $<HTMLInputElement>("#tb-q").focus();
    }
    return;
  }
  if (e.key === "/") {
    e.preventDefault();
    $<HTMLInputElement>("#q").focus();
  } else if (
    ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
  ) {
    e.preventDefault();
    navigate(e.key);
  } else if (e.key === "Enter" && selKey) openDrawer(selKey);
  else if (e.key === "f") {
    view.follow = !view.follow;
    syncFollow();
    render();
  } else if (e.key === "+" || e.key === "=")
    zoomAt(0.6, (view.t0 + view.t1) / 2);
  else if (e.key === "-") zoomAt(1.6, (view.t0 + view.t1) / 2);
});

/* ---------- filters ---------- */
function buildFilters() {
  const runs = model.runs;
  const skills = [
    ...new Set(
      runs
        .map((run) => run.skill)
        .filter((skill): skill is string => skill !== null),
    ),
  ].toSorted();
  const options = filterOptions(
    runs,
    board?.facts.ok ? board.facts.data.rows : [],
    model.names,
  );
  $("#f-skill").innerHTML =
    `<option value="">All skills</option>${skills.map((skill) => `<option value="${esc(skill)}"${filter.skill === skill ? " selected" : ""}>${esc(skill)}</option>`).join("")}`;
  $("#f-flow").innerHTML =
    `<option value="">All flow runs</option>${options.flowRuns.map((flow) => `<option value="${esc(flow.id)}"${filter.flowRun === flow.id ? " selected" : ""}>${esc(flow.label)}</option>`).join("")}`;
  $("#f-artifact").innerHTML =
    `<option value="">All artifacts</option>${options.artifacts.map((artifact) => `<option value="${esc(artifact.id)}"${filter.artifact === artifact.id ? " selected" : ""}>${esc(artifact.label)}</option>`).join("")}`;
  $("#f-states").innerHTML = STATES.map(
    (state) =>
      `<button type="button" class="chip" data-state="${state.id}" aria-pressed="${filter.states.includes(state.id)}"><i class="sw sw-${state.id}"></i>${state.name}<span class="chip-n">${runs.filter((run) => run.state === state.id).length}</span></button>`,
  ).join("");
  $("#f-groups").innerHTML = model.timeline.groups
    .map(
      (group) =>
        `<button type="button" class="chip" data-group="${esc(group.id)}" aria-pressed="${filter.groups.includes(group.id)}">${esc(group.name)}<span class="chip-n">${runs.filter((run) => run.group === group.id).length}</span></button>`,
    )
    .join("");
  $("#f-clear").hidden = !filtering();
}
function setFilter(next: TimelineFilter) {
  filter = next;
  buildFilters();
  render();
  drawBrush(true);
  renderEvents();
}
function clearFilters() {
  $<HTMLInputElement>("#q").value = "";
  setFilter(noFilter);
}
const toggle = <T>(list: readonly T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
function fitFlow() {
  if (filter.flowRun)
    fit(model.runs.filter((run) => run.flowRun === filter.flowRun));
}
document.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  const chip = target.closest<HTMLElement>(".chip[data-state]");
  if (chip)
    return setFilter({
      ...filter,
      states: toggle(filter.states, chip.dataset.state as RunState),
    });
  const group = target.closest<HTMLElement>(".chip[data-group]");
  if (group)
    return setFilter({
      ...filter,
      groups: toggle(filter.groups, group.dataset.group ?? ""),
    });
  const flow = target.closest<HTMLElement>("[data-flow]");
  if (flow) {
    setFilter({
      ...filter,
      flowRun:
        filter.flowRun === flow.dataset.flow
          ? null
          : (flow.dataset.flow ?? null),
    });
    fitFlow();
    if (drawerKey) openDrawer(drawerKey);
    return;
  }
  const open = target.closest<HTMLElement>("[data-open]");
  if (open) {
    e.stopPropagation();
    const run = model.byKey.get(open.dataset.open ?? "");
    if (run) {
      reveal(run);
      openDrawer(run.key);
    }
    return;
  }
  const show = target.closest<HTMLElement>("[data-view]");
  if (show) openViewer(show.dataset.view ?? "", show.dataset.path ?? "");
});
$<HTMLSelectElement>("#f-skill").addEventListener("change", (e) =>
  setFilter({
    ...filter,
    skill: (e.target as HTMLSelectElement).value || null,
  }),
);
$<HTMLSelectElement>("#f-flow").addEventListener("change", (e) => {
  setFilter({
    ...filter,
    flowRun: (e.target as HTMLSelectElement).value || null,
  });
  fitFlow();
});
$<HTMLSelectElement>("#f-artifact").addEventListener("change", (e) => {
  setFilter({
    ...filter,
    artifact: (e.target as HTMLSelectElement).value || null,
  });
  if (filter.artifact)
    fit(model.runs.filter((run) => run.artifact === filter.artifact));
});
$<HTMLInputElement>("#q").addEventListener("input", (e) =>
  setFilter({ ...filter, query: (e.target as HTMLInputElement).value }),
);
$("#f-clear").addEventListener("click", clearFilters);
$("#follow").addEventListener("click", () => {
  view.follow = !view.follow;
  syncFollow();
  render();
});
$("#zin").addEventListener("click", () => zoomAt(0.6, (view.t0 + view.t1) / 2));
$("#zout").addEventListener("click", () =>
  zoomAt(1.6, (view.t0 + view.t1) / 2),
);
$("#zfit").addEventListener("click", () =>
  fit(model.runs.filter((run) => !filtering() || keeps(run))),
);
for (const button of $$("#win button"))
  button.addEventListener("click", () => setWindow(Number(button.dataset.ms)));

/* ---------- tiles ---------- */
function renderTiles() {
  const tiles = tilesOf(
    model.runs,
    model.timeline.groups,
    items(),
    now(),
    view.win,
  );
  const set = (id: string, value: string, sub: string) => {
    const el = $(`#tile-${id}`);
    $(".tile-v", el).innerHTML = value;
    $(".tile-sub", el).innerHTML = sub;
  };
  set(
    "run",
    `${tiles.running}<span class="tile-of">/ ${tiles.lanes}</span>`,
    tiles.byGroup
      .map(
        (group) =>
          `<span class="tile-m"><span class="mini-slots">${Array.from({ length: Math.min(group.lanes, 12) }, (_, i) => `<i class="${i < group.running ? "on" : ""}"></i>`).join("")}</span>${esc(groupName(group.group))} ${group.running}</span>`,
      )
      .join(""),
  );
  set(
    "queue",
    String(tiles.waiting),
    tiles.oldestWaitingMs === null
      ? "queue empty"
      : `oldest waiting <b class="num">${dur(tiles.oldestWaitingMs)}</b>`,
  );
  set(
    "done",
    String(tiles.completed),
    tiles.averageMs === null
      ? "none in the window"
      : `average <b class="num">${dur(tiles.averageMs)}</b>`,
  );
  set(
    "fail",
    `${tiles.failed}<span class="tile-sep">·</span>${tiles.retried}`,
    `${tiles.givenUp} ${tiles.givenUp === 1 ? "item given up" : "items given up"}${model.timeline.byRunner ? ` · ${tiles.failovers} failover${tiles.failovers === 1 ? "" : "s"}` : ""}`,
  );
}

/* ---------- events ---------- */
const EV_TONE: Record<string, string> = {
  "run.finished": "ok",
  "run.refused": "bad",
  "run.place-taken": "info",
  "run.container-started": "info",
  "run.instructions-sent": "info",
  "run.output-collected": "ok",
  "run.evidence-stored": "ok",
  "run.model-fallback": "warn",
};
const field = (fact: FactRow, key: string): unknown =>
  fact.payload !== null && typeof fact.payload === "object"
    ? (fact.payload as Record<string, unknown>)[key]
    : undefined;
const attemptOf = (fact: FactRow) => {
  const value = field(fact, "attempt");
  return typeof value === "number" ||
    (typeof value === "string" && /^\d+$/.test(value))
    ? Number(value)
    : null;
};
function evDetail(fact: FactRow) {
  const p = (fact.payload ?? {}) as Record<string, unknown>;
  const result = (p.result ?? {}) as Record<string, unknown>;
  const usage = (result.usage ?? null) as Record<string, number> | null;
  switch (fact.type) {
    case "run.place-taken":
      return `place ${esc(p.place)}`;
    case "run.waiting-for-place":
      return "waiting for a place";
    case "run.validated":
      return "request valid";
    case "run.prepared":
      return `${esc(p.files)} input file(s) in the workspace`;
    case "run.container-started":
      return `<span class="mono">${esc(String(p.container ?? "").replace(/-([0-9a-f]{8})[0-9a-f-]+-(\d+)$/, "-$1…-$2"))}</span>`;
    case "run.instructions-sent":
      return `session <span class="mono">${esc(String(p.sessionId ?? "").slice(0, 14))}…</span>`;
    case "run.output-collected":
      return `${esc(p.files)} output file(s)`;
    case "run.evidence-stored":
      return `${esc(p.sessions)} session(s) · <span class="mono">${esc(String(p.evidence ?? "").slice(7, 15))}</span>`;
    case "run.container-removed":
      return "container removed";
    case "run.finished":
      return p.outcome === "succeeded"
        ? "succeeded"
        : `<span class="t-bad">${esc(p.outcome)}${p.diagnostic ? ` · ${esc(p.diagnostic)}` : ""}</span>`;
    case "run.refused":
      return `<span class="t-bad">${esc(String((p.problems as unknown[] | undefined)?.[0] ?? "").replace(/: \/.*$/, ""))}</span>`;
    case "run.attempt-ended":
      if (p.ending === "lease-expired")
        return '<span class="t-warn">lease expired · item back in the queue</span>';
      return `item ${esc(p.item)}${typeof result.durationMs === "number" ? ` · ${dur(result.durationMs)}` : ""}${usage ? ` · ${tok(usage.inputTokens ?? null)} → ${tok(usage.outputTokens ?? null)} tokens` : ""}`;
    default:
      return `<span class="muted">${esc(fact.producer)} · ${esc(fact.actorKind)}:${esc(fact.actorId)}</span>`;
  }
}
const STUDIO_TONE: Record<StudioKind, string> = {
  approval: "ok",
  revision: "warn",
  version: "info",
  lifecycle: "end",
  failure: "bad",
};
const runButton = (run: Run) =>
  `<button type="button" class="link-btn" data-open="${esc(run.key)}"><i class="sw sw-${run.state}"></i>${esc(run.name)}</button>`;
function studioCells(fact: FactRow, story: StudioStory, run: Run | undefined) {
  const artifact = fact.artifact
    ? `<span class="ev-art mono" title="artifact ${esc(fact.artifact)}">${esc(shortId(fact.artifact))}</span>`
    : "";
  return `<td>${run ? runButton(run) : `<span class="ev-subj">${esc(story.subject)}</span>`}${artifact}</td>
      <td class="c-m">${story.byPerson ? `<span class="ev-person">${esc(story.by)}</span>` : esc(story.by)}</td>
      <td><span class="evb evb-${STUDIO_TONE[story.kind]}">${esc(story.chip)}</span></td>
      <td class="num c-att" title="version">${story.number === null ? "–" : `v${story.number}`}</td>
      <td class="c-d">${esc(story.text)}</td>`;
}
function renderEvents() {
  const tbody = $("#ev-body");
  if (!board?.facts.ok) {
    tbody.innerHTML = `<tr><td colspan="7" class="muted">${board ? esc(problemText(board.facts.ok ? null : board.facts.problem)) : "loading…"}</td></tr>`;
    $("#ev-count").textContent = "";
    $("#ev-more").hidden = true;
    return;
  }
  const runOf = (fact: FactRow) =>
    fact.causedBy
      ? model.byKey.get(`${fact.causedBy}#${attemptOf(fact)}`)
      : undefined;
  const nameOf = (fact: FactRow) =>
    fact.causedBy ? model.byItem.get(fact.causedBy)?.[0]?.name : undefined;
  const roundOf = (story: StudioStory | undefined) =>
    story?.itemId ? model.byItem.get(story.itemId)?.at(-1) : undefined;
  renderEventFilters(board.facts.data.rows);
  const list = board.facts.data.rows.filter((fact) => {
    if (!eventKeeps(fact, eventFilter)) return false;
    if (!filtering()) return true;
    const story = model.stories.get(fact.order);
    const run = story
      ? roundOf(story)
      : (runOf(fact) ??
        (fact.causedBy ? model.byItem.get(fact.causedBy)?.[0] : undefined));
    return factMatches(fact, run, story ?? null, filter);
  });
  const p = performance.now();
  tbody.innerHTML = list
    .slice(0, eventsShown)
    .map((fact) => {
      const story = model.stories.get(fact.order);
      const run = story ? roundOf(story) : runOf(fact);
      const t = Date.parse(fact.time);
      const open = openPayload.has(fact.order);
      const fresh = (freshFacts.get(fact.order) ?? 0) > p - 1800;
      const tone =
        fact.type === "run.attempt-ended"
          ? field(fact, "ending") === "lease-expired"
            ? "warn"
            : field(fact, "item") === "given-up"
              ? "bad"
              : "end"
          : (EV_TONE[fact.type] ?? "n");
      const name = run?.name ?? nameOf(fact);
      return `<tr class="ev${fresh ? " fresh" : ""}${open ? " open" : ""}" data-o="${esc(fact.order)}"${fresh ? ` style="--age:-${Math.round(p - (freshFacts.get(fact.order) ?? p))}ms"` : ""}>
      <td class="c-time" title="${esc(fact.time)}">${hms(t)}<span class="ms">.${ms3(t)}</span></td>
      ${
        story
          ? studioCells(fact, story, run)
          : `<td>${run ? runButton(run) : name ? esc(name) : `<span class="muted">${esc(fact.artifact ?? fact.flowRun ?? "–")}</span>`}</td>
      <td class="c-m">${run ? esc(groupName(run.group)) : "–"}</td>
      <td><span class="evb evb-${tone}">${esc(fact.type.replace(/^run\./, ""))}</span></td>
      <td class="num c-att">${attemptOf(fact) ?? "–"}</td>
      <td class="c-d">${evDetail(fact)}</td>`
      }
      <td><span class="caret" aria-hidden="true"></span></td></tr>${open ? `<tr class="ev-payload"><td colspan="7">${factDetail(fact)}</td></tr>` : ""}`;
    })
    .join("");
  const total = board.facts.data.total;
  $("#ev-count").textContent =
    filtering() || isEventFiltering(eventFilter)
      ? `${list.length} of the newest ${board.facts.data.rows.length}`
      : `newest ${board.facts.data.rows.length} of ${total}`;
  $("#ev-more").hidden = list.length <= eventsShown;
}
/** A fact's envelope as labelled values, then its payload to read or as JSON. */
function factDetail(fact: FactRow) {
  const part = (label: string, value: string | null, mono = true) =>
    `<div><b>${label}</b>${value === null ? '<span class="rv-null">none</span>' : `<span class="${mono ? "mono" : ""}">${esc(value)}</span>`}</div>`;
  return `<div class="ev-head">${part("Order", fact.order)}${part("Time", fact.time)}${part("Type", `${fact.type} v${fact.version}`)}${part("Producer", fact.producer)}${part("Actor", `${fact.actorKind}:${fact.actorId}`)}${part("Artifact", fact.artifact)}${part("Artifact version", fact.artifactVersion)}${part("Flow run", fact.flowRun)}${part("Caused by", fact.causedBy)}${part("Fact id", fact.id)}</div>${readableBlock(fact.payload, `fact-${fact.order}`)}`;
}
/** The producer chips and the type select of the events table, from the facts held. */
function renderEventFilters(rows: readonly FactRow[]) {
  const facets = eventFacetsOf(rows, eventFilter);
  $("#ev-producers").innerHTML = facets.producers
    .map(
      (facet) =>
        `<button type="button" class="chip" data-producer="${esc(facet.id)}" aria-pressed="${eventFilter.producer === facet.id}">${esc(facet.id)}<span class="chip-n">${facet.count}</span></button>`,
    )
    .join("");
  const select = $<HTMLSelectElement>("#ev-type");
  const types = facets.types.some((facet) => facet.id === eventFilter.type)
    ? facets.types
    : eventFilter.type === null
      ? facets.types
      : [{ id: eventFilter.type, count: 0 }, ...facets.types];
  select.innerHTML = `<option value="">Every type</option>${types
    .map(
      (facet) =>
        `<option value="${esc(facet.id)}"${facet.id === eventFilter.type ? " selected" : ""}>${esc(facet.id)} (${facet.count})</option>`,
    )
    .join("")}`;
}
$("#ev-producers").addEventListener("click", (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLElement>(
    "[data-producer]",
  );
  if (!chip) return;
  const producer = chip.dataset.producer ?? null;
  eventFilter = {
    producer: eventFilter.producer === producer ? null : producer,
    type: null,
  };
  eventsShown = 60;
  renderEvents();
});
$<HTMLSelectElement>("#ev-type").addEventListener("change", (e) => {
  eventFilter = {
    ...eventFilter,
    type: (e.target as HTMLSelectElement).value || null,
  };
  eventsShown = 60;
  renderEvents();
});
$("#ev-body").addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  if (readableClick(target)) return;
  if (target.closest("[data-open]")) return;
  const row = target.closest<HTMLElement>("tr.ev");
  if (!row) return;
  const key = row.dataset.o ?? "";
  openPayload.has(key) ? openPayload.delete(key) : openPayload.add(key);
  renderEvents();
});
$("#ev-more").addEventListener("click", () => {
  eventsShown += 60;
  renderEvents();
});

/* ---------- drawer ---------- */
const downloadHref = (file: FileRef) =>
  `/api/download?hash=${encodeURIComponent(file.hash)}&name=${encodeURIComponent(file.path)}`;
function fileRow(file: FileRef, kind: string) {
  return `<li class="file"><span class="file-ic ic-${kind}" aria-hidden="true"></span><span class="file-p mono" title="${esc(file.hash)}">${esc(file.path)}</span><span class="file-s num">${kb(file.size)}</span><button type="button" class="btn-s" data-view="${esc(file.hash)}" data-path="${esc(file.path)}">View</button><a class="btn-s" href="${downloadHref(file)}" download="${esc(file.path.split("/").at(-1) ?? "file")}">Download</a></li>`;
}
function openDrawer(key: string) {
  const run = model.byKey.get(key);
  if (!run) return;
  drawerKey = key;
  selKey = key;
  hideTip();
  const own = model.byItem.get(run.itemId) ?? [];
  const groups: readonly [string, string, string, readonly FileRef[]][] = [
    ["Output", "out", "output", run.outputs],
    ["Input", "in", "input", run.inputs],
    ["Evidence", "ev", "evidence", run.evidence],
  ];
  const all = groups.flatMap(([, , folder, files]) =>
    files.map((file) => `${file.hash}:${folder}/${file.path}`),
  );
  const zip = `/api/zip?${all.map((entry) => `f=${encodeURIComponent(entry)}`).join("&")}&name=${encodeURIComponent(`${run.name} t${run.attempt}`)}`;
  drawer.innerHTML = `<div class="dr-in">
    <div class="dr-h"><div><div class="dr-kicker">${esc(run.label)} · ${esc(run.flowRun ?? "no flow run")}</div><h2 class="dr-title">${esc(run.name)}</h2></div><button type="button" class="dr-x" id="dr-close" aria-label="Close">✕</button></div>
    <div class="dr-badges"><span class="badge b-${run.state}">${SNAME[run.state]}</span>${run.leaseExpired ? '<span class="badge b-failed">lease expired</span>' : ""}${run.fallback ? `<span class="badge b-retried" title="${esc(run.fallback.text)}">fallback model</span>` : ""}${run.flowRun ? `<button type="button" class="badge b-flow" data-flow="${esc(run.flowRun)}" title="highlight this flow run on the timeline">${filter.flowRun === run.flowRun ? "◉" : "○"} ${esc(run.flowRun)}</button>` : ""}</div>
    ${run.instructions ? `<p class="dr-instr">${esc(run.instructions)}</p>` : ""}
    <dl class="kv">
      <dt>Skill</dt><dd class="mono">${esc(run.skill ?? "–")}</dd>
      <dt>Model</dt><dd class="mono">${esc(run.model ?? "–")}</dd>${
        run.fallback
          ? `
      <dt>Fallback</dt><dd>${esc(run.fallback.text)}</dd>`
          : ""
      }
      <dt>Machine · place</dt><dd>${esc(placeText(run))}${run.holder === null ? ' <span class="muted">(no Runner recorded for this attempt)</span>' : ""}</dd>
      <dt>Duration</dt><dd class="num">${dur(endOf(run) - run.t0)}${run.t1 === null ? " · running" : ""}</dd>
      <dt>Start</dt><dd class="num">${hms(run.t0)}.${ms3(run.t0)}</dd>
      <dt>Attempts</dt><dd class="num">${run.attempt} of ${run.attempts}</dd>
      <dt>Tokens</dt><dd class="num">${run.inputTokens === null && run.outputTokens === null ? "–" : `${tok(run.inputTokens)} in · ${tok(run.outputTokens)} out`}</dd>
      <dt>Item</dt><dd class="mono">${esc(run.itemId)}</dd>
    </dl>
    <div class="dr-sec"><h3>Attempts <span class="dr-n">${own.length}</span></h3><ol class="attempts">${own
      .map(
        (other) =>
          `<li class="${other.key === key ? "cur" : ""}"><button type="button" data-open="${esc(other.key)}"><i class="sw sw-${other.state}"></i><span class="a-n">#${other.attempt}</span><span>${esc(placeText(other))}</span><span class="a-d num">${dur(endOf(other) - other.t0)}</span><span class="a-e">${other.t1 === null ? "running" : other.ending === "completed" ? "completed" : other.ending === "lease-expired" ? "lease expired" : esc(other.diagnostic ?? other.ending ?? "")}</span></button></li>`,
      )
      .join("")}</ol></div>
    ${run.problems.length ? `<div class="dr-problem">${esc(run.problems.join("; "))}</div>` : ""}
    <div class="dr-sec"><h3>Files <span class="dr-n">${all.length}</span></h3>${groups
      .map(
        ([title, kind, , files]) =>
          `<div class="fgroup"><div class="fgroup-h">${title}<span>${files.length}</span></div>${files.length ? `<ul class="files">${files.map((file) => fileRow(file, kind)).join("")}</ul>` : '<div class="fempty">none</div>'}</div>`,
      )
      .join("")}
    <a class="btn-p" href="${all.length ? zip : "#"}"${all.length ? "" : ' aria-disabled="true"'}>Download all (.zip)</a></div>
    <div class="dr-sec"><h3>Events of this attempt <span class="dr-n">${run.steps.length}</span></h3><ol class="steps">${run.steps
      .map(
        (step) =>
          `<li><span class="st-t num">+${dur(Date.parse(step.time) - run.t0)}</span><span><span class="evb evb-${EV_TONE[step.type] ?? (step.type === "run.attempt-ended" ? "end" : "n")}">${esc(step.type.replace(/^run\./, ""))}</span></span></li>`,
      )
      .join("")}</ol></div>
  </div>`;
  drawer.classList.add("on");
  document.body.classList.add("drawer-open");
  $("#dr-close").addEventListener("click", closeDrawer);
  render();
}
/** The drawer with any readable content, such as a table row. */
function openPanel(kicker: string, title: string, html: string) {
  drawerKey = `panel:${title}`;
  hideTip();
  drawer.innerHTML = `<div class="dr-in"><div class="dr-h"><div><div class="dr-kicker">${esc(kicker)}</div><h2 class="dr-title mono dr-small">${esc(title)}</h2></div><button type="button" class="dr-x" id="dr-close" aria-label="Close">✕</button></div>${html}</div>`;
  drawer.classList.add("on");
  document.body.classList.add("drawer-open");
  $("#dr-close").addEventListener("click", closeDrawer);
}
function closeDrawer() {
  drawerKey = null;
  drawer.classList.remove("on");
  document.body.classList.remove("drawer-open");
  render();
  body.focus({ preventScroll: true });
}
function openViewer(hash: string, path: string) {
  viewer.innerHTML = `<div class="vw"><div class="vw-h"><span class="mono">${esc(path)}</span><span class="vw-meta" id="vw-meta">loading…</span><a class="btn-s" href="${downloadHref({ hash, path, size: null })}">Download</a><button type="button" class="dr-x" id="vw-x" aria-label="Close">✕</button></div><pre id="vw-body"></pre></div>`;
  viewer.classList.add("on");
  $("#vw-x").addEventListener("click", closeViewer);
  fetch(
    `/api/content?hash=${encodeURIComponent(hash)}&path=${encodeURIComponent(path)}`,
  )
    .then((response) => response.json())
    .then(
      (read: {
        ok: boolean;
        data?: {
          kind: string;
          size?: number;
          truncated?: boolean;
          text?: string;
        };
        problem?: Problem;
      }) => {
        const meta = $("#vw-meta");
        const pre = $("#vw-body");
        if (!read.ok || !read.data) {
          meta.textContent = "";
          pre.textContent = problemText(read.problem ?? null);
          return;
        }
        const data = read.data;
        if (data.kind === "missing")
          pre.textContent = "No content has this hash.";
        else if (data.kind === "binary") {
          meta.textContent = kb(data.size ?? null);
          pre.textContent = "Binary content: use Download.";
        } else {
          meta.textContent = `${kb(data.size ?? null)}${data.truncated ? " · start of the content; Download gets the whole file" : ""}`;
          pre.textContent = data.text ?? "";
        }
      },
    )
    .catch(() => {
      $("#vw-meta").textContent = "";
      $("#vw-body").textContent = "Could not read the content right now.";
    });
}
function closeViewer() {
  viewer.classList.remove("on");
}
viewer.addEventListener("click", (e) => {
  if (e.target === viewer) closeViewer();
});

/* ---------- queue, loose contents, problems ---------- */
const problemText = (problem: Problem | null) =>
  problem
    ? `${problem.kind}${problem.code ? ` (${problem.code})` : ""}: ${problem.message}`
    : "";
function renderQueue() {
  const tbody = $("#queue-body");
  if (!board?.queue.ok) {
    tbody.innerHTML = `<tr><td colspan="7" class="muted">${esc(board && !board.queue.ok ? problemText(board.queue.problem) : "")}</td></tr>`;
    $("#queue-count").textContent = "";
    return;
  }
  const queue = board.queue.data;
  $("#queue-count").textContent =
    `${queue.total} items · ${queue.states.map((state) => `${state.count} ${ITEM_STATE[state.state] ?? state.state}`).join(" · ")}${queue.expired ? ` · ${queue.expired} lease(s) expired` : ""}`;
  tbody.innerHTML = queue.items
    .map((item) => {
      const last = model.byItem.get(item.id)?.at(-1);
      const lease =
        item.lease.status === "none"
          ? "–"
          : item.lease.status === "expired"
            ? '<span class="t-bad">expired</span>'
            : `<span class="num" data-lease="${esc(item.leaseEndsAt)}">${item.lease.secondsLeft ?? ""} s</span>`;
      return `<tr><td class="num">${esc(item.seq)}</td><td>${last ? `<button type="button" class="link-btn" data-open="${esc(last.key)}">${esc(last.name)}</button>` : esc(item.type)}</td><td><span class="badge b-${esc(item.state)}">${esc(ITEM_STATE[item.state] ?? item.state)}</span></td><td class="num">${item.attempts.length}</td><td>${lease}</td><td class="mono">${esc(item.flowRun ?? "–")}</td><td class="mono muted" title="${esc(item.id)}">${esc(item.id.slice(0, 8))}</td></tr>`;
    })
    .join("");
}
function renderLoose() {
  const tbody = $("#loose-body");
  if (!board?.contents.ok) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">${esc(board && !board.contents.ok ? problemText(board.contents.problem) : "")}</td></tr>`;
    $("#loose-count").textContent = "";
    return;
  }
  const contents = board.contents.data;
  const used = new Set(
    model.runs.flatMap((run) =>
      [...run.outputs, ...run.inputs, ...run.evidence].map((file) => file.hash),
    ),
  );
  const loose = contents.rows.filter((row) => !used.has(row.hash));
  $("#loose-count").textContent =
    `${loose.length} without a run · ${contents.total} in all · ${kb(contents.bytes)}`;
  tbody.innerHTML = loose.length
    ? loose
        .map((row) => {
          const name = row.path ?? `${row.hash.slice(7, 19)}.bin`;
          return `<tr><td class="mono" title="${esc(row.hash)}">${esc(row.hash.slice(0, 19))}…</td><td class="num">${kb(row.size)}</td><td class="num">${row.firstSeen ? `${fDay.format(new Date(row.firstSeen))} ${hms(Date.parse(row.firstSeen))}` : "–"}</td><td class="mono">${esc(row.path ?? "–")}</td><td><button type="button" class="btn-s" data-view="${esc(row.hash)}" data-path="${esc(name)}">View</button> <a class="btn-s" href="${downloadHref({ hash: row.hash, path: name, size: row.size })}">Download</a></td></tr>`;
        })
        .join("")
    : '<tr><td colspan="5" class="muted">Every content belongs to a run.</td></tr>';
}
function renderProblems() {
  const box = $("#problems");
  if (!board) {
    box.innerHTML = "";
    return;
  }
  const parts: [string, Problem | null][] = [
    ["database", board.db.ok ? null : board.db.problem],
    ["facts", board.facts.ok ? null : board.facts.problem],
    ["queue", board.queue.ok ? null : board.queue.problem],
    [
      "facts of each attempt",
      board.queue.ok ? board.queue.data.runFacts : null,
    ],
    ["contents", board.contents.ok ? null : board.contents.problem],
    [
      "citations of contents",
      board.contents.ok ? board.contents.data.citations : null,
    ],
    ["readers", board.readers.ok ? null : board.readers.problem],
  ];
  const seen = new Set<string>();
  box.innerHTML = parts
    .filter(([, problem]) => problem !== null)
    .filter(([, problem]) => {
      const key = problemText(problem);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(
      ([part, problem]) =>
        `<div class="problem"><b>${esc(part)}</b>: ${esc(problemText(problem))}</div>`,
    )
    .join("");
  if (board.db.ok && !board.db.data.readOnly)
    box.innerHTML +=
      '<div class="problem"><b>database</b>: the session is not read only</div>';
}
function renderFoot() {
  const readers = board?.readers.ok ? board.readers.data : [];
  const db = board?.db.ok ? board.db.data : null;
  $("#foot").innerHTML =
    `${db ? `PostgreSQL ${esc(db.version)} · session ${db.readOnly ? "read only" : "can write"}` : ""}${readers.length ? ` · readers: ${readers.map((reader) => `${esc(reader.reader)} at order ${esc(reader.lastOrder)}${reader.behind && reader.behind !== "0" ? ` (${esc(reader.behind)} behind)` : ""}`).join(", ")}` : ""}${model.timeline.byRunner ? "" : " · No attempt here names its Runner, so all sit in one group, Runner."}`;
}
function renderLive() {
  const indicator = $("#live");
  const text = $("#live-text");
  if (snapshot) {
    indicator.className = "live";
    text.textContent = `snapshot of ${hms(now())}`;
    return;
  }
  const label = liveLabel(live, Date.now());
  const dbDown = label.tone === "ok" && board !== null && !board.db.ok;
  const tone = dbDown ? "bad" : label.tone;
  indicator.className = `live${tone === "ok" ? "" : ` ${tone}`}`;
  document.body.classList.toggle("not-live", label.tone !== "ok");
  text.textContent = dbDown
    ? "database unreachable"
    : label.tone === "ok"
      ? `live · ${hms(now())}`
      : label.text;
}

/* ---------- board in ---------- */
function receive(next: Board) {
  board = next;
  if (next.db.ok) offsetMs = Date.parse(next.db.data.now) - Date.now();
  if (snapshot && next.db.ok) frozenAt = Date.parse(next.db.data.now);
  model = buildModel(next);
  const p = performance.now();
  for (const run of model.runs) {
    if (!seenRuns.has(run.key)) {
      seenRuns.add(run.key);
      if (!firstBoard) freshRuns.set(run.key, p);
    }
  }
  if (next.facts.ok)
    for (const fact of next.facts.data.rows) {
      if (!seenFacts.has(fact.order)) {
        seenFacts.add(fact.order);
        if (!firstBoard) freshFacts.set(fact.order, p);
      }
    }
  if (selKey && !model.byKey.has(selKey)) selKey = null;
  syncGroups();
  $("#tl-empty").hidden = model.runs.length > 0;
  buildFilters();
  if (firstBoard) {
    firstBoard = false;
    setWindow(view.win);
  }
  render();
  drawBrush(true);
  renderTiles();
  renderEvents();
  renderQueue();
  renderLoose();
  renderProblems();
  renderFoot();
  if (drawerKey && !drawerKey.startsWith("panel:"))
    model.byKey.has(drawerKey) ? openDrawer(drawerKey) : closeDrawer();
  if (currentView === "tables") refreshTables();
}
/** Feeds the live state an event; opens a new stream when it says so. */
function heard(event: LiveEvent) {
  const step = liveStep(live, event, Date.now());
  live = step.live;
  if (step.reconnect) connect();
  renderLive();
}
/** Opens the stream, closing any earlier one; the server sends the whole board first. */
function connect() {
  source?.close();
  const own = new EventSource("/api/stream?limit=500");
  source = own;
  const mine = (fn: (event: Event) => void) => (event: Event) => {
    if (source === own) fn(event);
  };
  own.addEventListener(
    "open",
    mine(() => heard({ kind: "open" })),
  );
  own.addEventListener(
    "board",
    mine((event) => {
      heard({ kind: "message" });
      receive(JSON.parse((event as MessageEvent).data) as Board);
    }),
  );
  own.addEventListener(
    "heartbeat",
    mine(() => heard({ kind: "message" })),
  );
  own.addEventListener(
    "error",
    mine(() =>
      heard({ kind: "error", closed: own.readyState === EventSource.CLOSED }),
    ),
  );
}

/* ---------- views ---------- */
const viewNames = [
  "runs",
  "artifacts",
  "executions",
  "launches",
  "installation",
  "tables",
] as const;
type ViewName = (typeof viewNames)[number];
let currentView: ViewName = "runs";
const tables = tablesView($("#view-tables"), openPanel);
const artifacts = artifactsView($("#view-artifacts"));
const executions = executionsView($("#view-executions"));
const launches = launchesViewOf($("#view-launches"));
const installation = installationView($("#view-installation"));
let lastTables = 0;
function refreshTables() {
  const p = performance.now();
  if (p - lastTables < 2000) return;
  lastTables = p;
  tables.refresh();
}
/** Shows the view the address names: `#/tables/<name>`, `#/artifacts/<id>`, else the runs. */
function route() {
  const [, view, name] = location.hash.split("/");
  currentView = viewNames.find((each) => each === view) ?? "runs";
  for (const tab of $$("#tabs [data-tab]"))
    tab.setAttribute("aria-selected", String(tab.dataset.tab === currentView));
  $("#view-runs").hidden = currentView !== "runs";
  $("#view-tables").hidden = currentView !== "tables";
  $("#view-artifacts").hidden = currentView !== "artifacts";
  $("#view-executions").hidden = currentView !== "executions";
  $("#view-launches").hidden = currentView !== "launches";
  $("#view-installation").hidden = currentView !== "installation";
  if (drawerKey) closeDrawer();
  if (currentView !== "artifacts") artifacts.cancel();
  if (currentView !== "executions") executions.cancel();
  if (currentView !== "launches") launches.cancel();
  if (currentView !== "installation") installation.cancel();
  if (currentView === "artifacts") artifacts.show(name || null);
  else if (currentView === "executions") executions.show();
  else if (currentView === "launches") launches.show();
  else if (currentView === "installation") installation.show();
  else if (currentView === "tables") {
    lastTables = performance.now();
    let chosen: string | null = null;
    try {
      chosen = name ? decodeURIComponent(name) : null;
    } catch {
      chosen = name ?? null;
    }
    tables.show(chosen);
  } else {
    readMetrics();
    drawBrush(true);
    render();
  }
}
$("#tabs").addEventListener("click", (e) => {
  const tab = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (tab) location.hash = `#/${tab.dataset.tab}`;
});
addEventListener("hashchange", route);
document.addEventListener("click", (e) => {
  if (drawer.contains(e.target as Node)) readableClick(e.target as HTMLElement);
});

/* ---------- theme ---------- */
function setTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  const button = $("#theme");
  button.setAttribute("aria-pressed", String(dark));
  button.textContent = dark ? "Light" : "Dark";
  try {
    localStorage.setItem("quatilo-dashboard-theme", dark ? "dark" : "light");
  } catch {}
  readMetrics();
  drawBrush(true);
  render();
}
$("#theme").addEventListener("click", () =>
  setTheme(!document.documentElement.classList.contains("dark")),
);

/* ---------- loop ---------- */
let lastSlow = 0;
function loop() {
  if (currentView === "runs") render();
  const p = performance.now();
  if (p - lastSlow > 1000) {
    lastSlow = p;
    renderTiles();
    renderLive();
    if (currentView === "tables" && document.visibilityState === "visible")
      refreshTables();
    for (const el of $$("[data-lease]")) {
      const left = Math.round(
        (Date.parse(el.dataset.lease ?? "") - now()) / 1000,
      );
      el.textContent = left > 0 ? `${left} s` : "expired";
    }
  }
  requestAnimationFrame(loop);
}
addEventListener("resize", () => {
  drawBrush(true);
  render();
});
new ResizeObserver(() => {
  drawBrush(true);
  render();
}).observe(groupsEl);

async function start() {
  try {
    await document.fonts.ready;
  } catch {}
  const dark = document.documentElement.classList.contains("dark");
  $("#theme").setAttribute("aria-pressed", String(dark));
  $("#theme").textContent = dark ? "Light" : "Dark";
  readMetrics();
  syncGroups();
  if (innerWidth < 600) view.win = 900_000;
  if (snapshot) receive(snapshot.board);
  else {
    connect();
    setInterval(() => heard({ kind: "tick" }), 1000);
    document.addEventListener("visibilitychange", () =>
      heard({ kind: "tick" }),
    );
  }
  renderLive();
  route();
  requestAnimationFrame(loop);
  window.__dashboard = {
    view,
    get model() {
      return model;
    },
    openDrawer,
    closeDrawer,
    setWindow,
    setSpan: (a: number, b: number) => {
      view.follow = false;
      syncFollow();
      setSpan(a, b);
      render();
    },
    setFilter: (next: Partial<TimelineFilter>) =>
      setFilter({ ...filter, ...next }),
    fitFlow,
  };
}
start();
