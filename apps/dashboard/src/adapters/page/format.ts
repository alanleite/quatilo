// Formatting shared by the page's views: escaping for HTML and the words and
// numbers the page shows for times, durations, sizes and token counts.
export const esc = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ] ?? c,
  );
const fHMS = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const fHM = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const fDay = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
});
export const hms = (t: number) => fHMS.format(new Date(t));
export const hm = (t: number) => fHM.format(new Date(t));
export const ms3 = (t: number) =>
  String(new Date(t).getMilliseconds()).padStart(3, "0");
export const dur = (value: number | null) => {
  if (value === null || !Number.isFinite(value)) return "–";
  if (value < 1000) return `${Math.round(value)} ms`;
  const s = value / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  if (m < 60) return r ? `${m} min ${r} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
};
export const kb = (n: number | null) =>
  n === null
    ? "–"
    : n < 1024
      ? `${n} B`
      : n < 1048576
        ? `${(n / 1024).toFixed(1)} KB`
        : `${(n / 1048576).toFixed(1)} MB`;
export const tok = (n: number | null) =>
  n === null ? "–" : n >= 1000 ? `${(n / 1000).toFixed(1)} k` : String(n);
/** A stored time as the page shows it: day and time to the second. */
export const when = (iso: string | null) => {
  if (iso === null) return "–";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : `${fDay.format(new Date(t))} ${hms(t)}`;
};
