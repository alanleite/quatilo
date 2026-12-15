// The Tables view: every table of the schema with its rows and size, and the
// newest rows of the chosen one, searched and paged, each row opening as a
// readable record. It asks the server when shown and when the board changes.
import type { Problem, Read } from "../../domain/rows.ts";
import type { TableColumn, TableInfo, TablePage } from "../../domain/tables.ts";
import { esc, kb, when } from "./format.ts";
import { readableBlock, readableHtml } from "./readable-view.ts";

export type Opener = (kicker: string, title: string, html: string) => void;

const problemText = (problem: Problem) =>
  `${problem.kind}${problem.code ? ` (${problem.code})` : ""}: ${problem.message}`;

const short = (text: string, max = 80) =>
  text.length > max ? `${text.slice(0, max)}…` : text;

function cell(column: TableColumn, value: unknown): string {
  if (value === null || value === undefined)
    return '<span class="rv-null">null</span>';
  if (column.type === "bytea")
    return `<span class="num">${esc(kb(Number(value)))}</span>`;
  if (column.type.startsWith("timestamp") && typeof value === "string")
    return `<span class="num" title="${esc(value)}">${esc(when(value))}</span>`;
  if (typeof value === "object") {
    const json = JSON.stringify(value);
    return `<span class="mono muted" title="${esc(short(json, 600))}">${esc(short(json))}</span>`;
  }
  const text = String(value);
  return `<span${text.length > 80 ? ` title="${esc(short(text, 600))}"` : ""}>${esc(short(text))}</span>`;
}

export function tablesView(root: HTMLElement, open: Opener) {
  let list: Read<readonly TableInfo[]> | null = null;
  let page: Read<TablePage> | null = null;
  let chosen: string | null = null;
  let offset = 0;
  let search = "";
  let asked = 0;

  root.innerHTML = `<div class="tb-layout">
    <section class="card tb-side" aria-label="Tables"><div class="sec-h"><h2 class="sec-t">Tables <span class="sec-n" id="tb-count"></span></h2></div><div class="tb-list" id="tb-list"></div></section>
    <section class="card tb-main" aria-label="Rows">
      <div class="sec-h"><h2 class="sec-t" id="tb-title">Rows</h2><span class="sec-n" id="tb-meta"></span>
        <div class="tb-tools"><label class="search"><span class="search-ic" aria-hidden="true"></span><input id="tb-q" type="search" placeholder="Search this table" autocomplete="off" spellcheck="false"></label>
        <div class="zoom"><button type="button" id="tb-prev" title="Newer rows">‹</button><button type="button" id="tb-next" title="Older rows">›</button></div></div></div>
      <div class="tbl-wrap"><table><thead id="tb-head"></thead><tbody id="tb-body"></tbody></table></div>
    </section></div>`;
  const $ = (id: string) =>
    root.querySelector<HTMLElement>(`#${id}`) as HTMLElement;

  function drawList() {
    const box = $("tb-list");
    if (list === null) {
      box.innerHTML = '<div class="fempty tb-pad">loading…</div>';
      return;
    }
    if (!list.ok) {
      box.innerHTML = `<div class="problem">${esc(problemText(list.problem))}</div>`;
      return;
    }
    $("tb-count").textContent = `${list.data.length} in the schema`;
    box.innerHTML = list.data
      .map(
        (table) =>
          `<button type="button" data-table="${esc(table.name)}"${table.name === chosen ? ' aria-current="true"' : ""} title="${esc(table.problem ? problemText(table.problem) : `${kb(table.bytes)} on disk`)}"><span class="mono">${esc(table.name)}</span><span class="tb-n num${table.problem ? " t-bad" : ""}">${table.rows === null ? "?" : table.rows.toLocaleString("en-GB")}</span></button>`,
      )
      .join("");
  }

  function drawPage() {
    const head = $("tb-head");
    const body = $("tb-body");
    $("tb-title").textContent = chosen ?? "Rows";
    if (chosen === null) {
      head.innerHTML = "";
      body.innerHTML =
        '<tr><td class="muted">Pick a table to see its newest rows.</td></tr>';
      $("tb-meta").textContent = "";
      return;
    }
    if (page === null) {
      body.innerHTML = '<tr><td class="muted">loading…</td></tr>';
      return;
    }
    if (!page.ok) {
      head.innerHTML = "";
      body.innerHTML = `<tr><td class="muted">${esc(problemText(page.problem))}</td></tr>`;
      $("tb-meta").textContent = "";
      (root.querySelector("#tb-prev") as HTMLButtonElement).disabled =
        offset === 0;
      (root.querySelector("#tb-next") as HTMLButtonElement).disabled = true;
      return;
    }
    const data = page.data;
    const last = Math.min(data.offset + data.rows.length, data.total);
    $("tb-meta").textContent =
      `${data.total === 0 ? 0 : data.offset + 1}–${last} of ${data.total.toLocaleString("en-GB")}${search ? " matching" : ""} · ${data.order.length ? `newest first by ${data.order.join(", ")}` : "in stored order"}`;
    head.innerHTML = `<tr>${data.columns.map((column) => `<th title="${esc(column.type)}${column.key ? " · primary key" : ""}">${esc(column.name)}${column.key ? " ·" : ""}</th>`).join("")}</tr>`;
    body.innerHTML = data.rows.length
      ? data.rows
          .map(
            (row, index) =>
              `<tr class="ev" data-row="${index}">${data.columns.map((column) => `<td class="tb-c">${cell(column, row[column.name])}</td>`).join("")}</tr>`,
          )
          .join("")
      : `<tr><td colspan="${data.columns.length}" class="muted">${search ? "No row matches." : "No row yet."}</td></tr>`;
    (root.querySelector("#tb-prev") as HTMLButtonElement).disabled =
      data.offset === 0;
    (root.querySelector("#tb-next") as HTMLButtonElement).disabled =
      last >= data.total;
  }

  let listing = false;
  async function loadList() {
    listing = true;
    try {
      list = (await (await fetch("/api/tables")).json()) as Read<
        readonly TableInfo[]
      >;
    } catch {
      list = {
        ok: false,
        problem: {
          kind: "unreachable",
          code: null,
          message: "the dashboard did not answer",
        },
      };
    }
    listing = false;
    drawList();
  }

  /** The page being read for the current table, search and offset, if any. */
  let loading: string | null = null;

  async function loadPage(refresh = false) {
    if (chosen === null) return drawPage();
    const key = `${chosen}\u0000${offset}\u0000${search}`;
    if (refresh && loading === key) return;
    loading = key;
    const mine = ++asked;
    const params = new URLSearchParams({
      name: chosen,
      offset: String(offset),
      q: search,
    });
    let read: Read<TablePage>;
    try {
      read = (await (
        await fetch(`/api/table?${params}`)
      ).json()) as Read<TablePage>;
    } catch {
      read = {
        ok: false,
        problem: {
          kind: "unreachable",
          code: null,
          message: "the dashboard did not answer",
        },
      };
    }
    if (loading === key) loading = null;
    if (mine !== asked) return;
    page = read;
    drawPage();
  }

  root.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    const pick = target.closest<HTMLElement>("[data-table]");
    if (pick) {
      location.hash = `#/tables/${pick.dataset.table}`;
      return;
    }
    if (target.closest("#tb-prev") || target.closest("#tb-next")) {
      const limit = page?.ok ? page.data.limit : 100;
      offset = Math.max(
        0,
        offset + (target.closest("#tb-next") ? limit : -limit),
      );
      loadPage();
      return;
    }
    const row = target.closest<HTMLElement>("tr[data-row]");
    if (row && page?.ok) {
      const data = page.data;
      const values = data.rows[Number(row.dataset.row)];
      if (!values) return;
      const isStructured = (column: TableColumn) =>
        typeof values[column.name] === "object" && values[column.name] !== null;
      const plain = data.columns.filter((column) => !isStructured(column));
      const structured = data.columns.filter(isStructured);
      open(
        `${data.name} · row ${data.offset + Number(row.dataset.row) + 1}`,
        String(
          values[data.order[0] ?? data.columns[0]?.name ?? ""] ?? data.name,
        ),
        `<dl class="kv">${plain
          .map(
            (column) =>
              `<dt title="${esc(column.type)}">${esc(column.name)}</dt><dd>${column.type === "bytea" && values[column.name] !== null ? `<span class="num">${esc(kb(Number(values[column.name])))}</span>` : readableHtml(values[column.name])}</dd>`,
          )
          .join("")}</dl>${structured
          .map(
            (column) =>
              `<div class="dr-sec"><h3>${esc(column.name)} <span class="dr-n">${esc(column.type)}</span></h3>${readableBlock(values[column.name], `${data.name}-${column.name}`)}</div>`,
          )
          .join("")}`,
      );
    }
  });
  let typing: ReturnType<typeof setTimeout> | undefined;
  $("tb-q").addEventListener("input", (e) => {
    clearTimeout(typing);
    typing = setTimeout(() => {
      search = (e.target as HTMLInputElement).value.trim();
      offset = 0;
      loadPage();
    }, 250);
  });

  return {
    /** Shows the view on `name`, or on no table. */
    show(name: string | null) {
      if (name !== chosen) {
        chosen = name;
        offset = 0;
        search = "";
        (root.querySelector("#tb-q") as HTMLInputElement).value = "";
        page = null;
      }
      drawList();
      drawPage();
      loadList();
      loadPage();
    },
    /** Reads the list and the page again, such as after the board changed; skips a page already being read. */
    refresh() {
      if (!listing) loadList();
      loadPage(true);
    },
  };
}
