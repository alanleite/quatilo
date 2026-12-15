// The Installation view: the installed version and the versions beside it,
// the services and their health, the migrations the database applied, the
// upgrades the data folder remembers, and the workspace's capability
// plugins. Read when the view opens.
import {
  type InstallationRead,
  upgradeHistoryOf,
} from "../../domain/installation.ts";
import type { Read } from "../../domain/rows.ts";
import type { TablePage } from "../../domain/tables.ts";
import { esc, kb, when } from "./format.ts";

const chip = (label: string, tone: string) =>
  `<span class="evb evb-${tone}">${esc(label)}</span>`;
const shortCommit = (commit: string | null) => (commit ?? "?").slice(0, 7);
const section = (title: string, note: string, body: string) =>
  `<section class="card ar-section"><div class="sec-h"><h3 class="sec-t">${esc(title)}</h3><span class="sec-n">${esc(note)}</span></div><div class="ar-body">${body}</div></section>`;

function migrationsHtml(read: Read<TablePage | null> | null) {
  if (read === null) return '<p class="fempty">Loading…</p>';
  if (!read.ok)
    return `<div class="problem">${esc(read.problem.kind)}: ${esc(read.problem.message)}</div>`;
  const rows = (read.data?.rows ?? []).toSorted(
    (a, b) => Number(a.position) - Number(b.position),
  );
  return `<div class="tbl-wrap"><table><thead><tr><th class="num">#</th><th>Migration</th><th>Checksum</th></tr></thead><tbody>${rows.map((row) => `<tr><td class="num">${esc(row.position)}</td><td class="mono">${esc(row.name)}</td><td class="mono muted" title="${esc(row.checksum)}">${esc(String(row.checksum ?? "").slice(0, 19))}…</td></tr>`).join("") || '<tr><td colspan="3" class="muted">No history: the schema was not prepared by db-prepare.</td></tr>'}</tbody></table></div>`;
}

function installationHtml(info: InstallationRead) {
  const current = info.versions.find((v) => v.current) ?? null;
  const settings = info.settings;
  const healthy = info.health.every((h) => h.ok);
  const history = upgradeHistoryOf(info);
  return `<div class="tiles in-tiles">
      <div class="tile"><div class="tile-l">Installed version</div><div class="tile-v mono in-v">${esc(shortCommit(current?.commit ?? null))}</div><div class="tile-sub">${current?.timestamp ? esc(when(current.timestamp)) : "unknown release time"}</div></div>
      <div class="tile"><div class="tile-l">Services</div><div class="tile-v">${info.health.length === 0 ? "–" : healthy ? "Healthy" : "Unhealthy"}</div><div class="tile-sub">${info.health.filter((h) => h.ok).length} of ${info.health.length} checks answer as expected</div></div>
      <div class="tile"><div class="tile-l">Last upgrade</div><div class="tile-v in-v">${info.journal ? esc(info.journal.phase) : "–"}</div><div class="tile-sub">${info.journal ? `${esc(shortCommit(info.journal.previous))} → ${esc(shortCommit(info.journal.candidate))} · ${esc(when(info.journal.changedAt))}` : "no upgrade in the journal"}</div></div>
      <div class="tile"><div class="tile-l">Plugins</div><div class="tile-v">${info.plugins.length}</div><div class="tile-sub">${info.plugins.filter((p) => p.problem).length} with a problem</div></div>
    </div>
    ${info.settingsProblem ? `<div class="problem">${esc(info.settingsProblem)}</div>` : ""}
    ${section(
      "Services",
      settings
        ? `${settings.manager ?? "?"} · ${settings.repository ?? ""}`
        : "",
      `
      <div class="tbl-wrap"><table><thead><tr><th>Program</th><th>Unit</th></tr></thead><tbody>${(settings?.services ?? []).map((s) => `<tr><td><b>${esc(s.program)}</b></td><td class="mono">${esc(s.unit)}</td></tr>`).join("") || '<tr><td colspan="2" class="muted">None</td></tr>'}</tbody></table></div>
      <h4 class="in-h">Health</h4>
      <ul class="ex-steps">${info.health.map((h) => `<li>${h.ok ? chip("ok", "ok") : chip("failing", "bad")} <span class="mono">${esc(h.address)}</span> <span class="muted">expects ${esc(h.expect)}, answered ${h.status ?? esc(h.error ?? "nothing")}</span></li>`).join("") || '<li class="muted">No health address in installation.json.</li>'}</ul>
      <p class="muted">The Orchestrator and the Runner have no address to probe; their units are listed above.</p>`,
    )}
    ${section(
      "Upgrades",
      "what the data folder remembers",
      `
      <ol class="ex-facts">${history.map((e) => `<li><span class="c-time">${esc(when(e.time))}</span> ${chip(e.kind, e.tone)} <b>${esc(e.title)}</b>${e.detail ? ` <span class="muted">${esc(e.detail)}</span>` : ""}</li>`).join("") || '<li class="muted">No version, journal or backup found.</li>'}</ol>
      <p class="muted">The journal keeps no times and a successful upgrade is replaced by the next one; times are when each file last changed.</p>
      <h4 class="in-h">Versions</h4>
      <ul class="ex-steps">${info.versions.map((v) => `<li><span class="mono">${esc(shortCommit(v.commit))}</span> ${v.current ? chip("current", "ok") : ""} <span class="muted">${v.timestamp ? esc(when(v.timestamp)) : ""} · ${esc(v.name)}</span></li>`).join("") || '<li class="muted">None</li>'}</ul>
      ${info.backups.length ? `<h4 class="in-h">Backups</h4><ul class="ex-steps">${info.backups.map((b) => `<li><span class="mono">${esc(b.name)}</span> <span class="muted">${esc(kb(b.bytes))} · ${esc(when(b.createdAt))}</span></li>`).join("")}</ul>` : ""}`,
    )}
    ${section(
      "Plugins and capabilities",
      settings?.workspace
        ? `from ${settings.workspace}/plugins/plugins.yaml`
        : "",
      `
      ${info.pluginsProblem ? `<div class="problem">${esc(info.pluginsProblem)}</div>` : ""}
      <div class="tbl-wrap"><table><thead><tr><th>Capability</th><th>Package</th><th>Installed</th><th>Variables</th><th class="num">Timeout</th><th></th></tr></thead><tbody>${info.plugins.map((p) => `<tr><td><b>${esc(p.capability)}</b></td><td class="mono">${esc(p.package)}</td><td class="mono">${esc(p.installed ?? "–")}</td><td class="mono muted">${esc(p.variables.join(", ") || "–")}</td><td class="num">${p.timeoutMs === null ? "–" : `${p.timeoutMs} ms`}</td><td>${p.problem ? chip(p.problem, "bad") : chip("declared as installed", "ok")}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">The workspace declares no plugin.</td></tr>'}</tbody></table></div>
      <p class="muted">Whether a plugin answers is seen in the Launches view's checks and effects; the Orchestrator keeps its loaded plugins in memory only.</p>`,
    )}`;
}

export function installationView(root: HTMLElement) {
  root.innerHTML =
    '<div class="ar-list-head"><h2>Installation</h2></div><div id="in-body"></div><div id="in-migrations"></div>';
  const body = root.querySelector<HTMLElement>("#in-body") as HTMLElement;
  const migrations = root.querySelector<HTMLElement>(
    "#in-migrations",
  ) as HTMLElement;
  let request: AbortController | undefined;
  return {
    cancel: () => request?.abort(),
    async show() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      body.innerHTML = '<p class="fempty">Loading the installation…</p>';
      migrations.innerHTML = section(
        "Migrations",
        "quatilo.schema_history",
        migrationsHtml(null),
      );
      const get = async <T>(path: string): Promise<Read<T>> =>
        (await fetch(path, { signal })).json() as Promise<Read<T>>;
      try {
        const [installation, history] = await Promise.all([
          get<InstallationRead | null>("/api/installation"),
          get<TablePage | null>("/api/table?name=schema_history"),
        ]);
        if (signal.aborted) return;
        body.innerHTML = !installation.ok
          ? `<div class="problem">${esc(installation.problem.message)}</div>`
          : installation.data === null
            ? '<div class="card ar-section"><div class="ar-body"><p>This dashboard was started without an installation folder. Start it with <span class="mono">DASHBOARD_DATA=&lt;data folder&gt;</span> to see the installed version, upgrades, service health and plugins; the migrations below come from the database.</p></div></div>'
            : installationHtml(installation.data);
        migrations.innerHTML = section(
          "Migrations",
          history.ok && history.data
            ? `${history.data.total} applied · quatilo.schema_history`
            : "quatilo.schema_history",
          migrationsHtml(history),
        );
      } catch {
        if (!signal.aborted)
          body.innerHTML =
            '<div class="problem">Could not read the installation.</div>';
      }
    },
  };
}
