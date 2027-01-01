import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [user, out] = process.argv.slice(2);
if (!user || !out) throw Error("Informe o perfil e a pasta de saída");
const response = await fetch(
  "https://github.com/users/" + encodeURIComponent(user) + "/contributions",
  {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(20000),
  },
);
if (!response.ok) throw Error("GitHub HTTP " + response.status);
const html = await response.text();
const days = Array.from(
  html.matchAll(/<td\b[^>]*\bdata-date="[^"]+"[^>]*>/g),
  ([cell]) => ({
    date: cell.match(/data-date="(\d{4}-\d{2}-\d{2})"/)?.[1],
    level: cell.match(/data-level="([0-4])"/)?.[1],
  }),
).sort((a, b) => a.date.localeCompare(b.date));
const start = days[0]?.date;
if (
  days.length < 365 ||
  days.length > 372 ||
  new Date(start).getUTCDay() !== 0 ||
  days.some(
    ({ date, level }, i) =>
      !level || Date.parse(date) !== Date.parse(start) + 86400000 * i,
  )
) {
  throw Error("Calendário incompleto. A publicação anterior foi mantida.");
}
const levels = days.map((d) => d.level).join("");
const width = Math.ceil(days.length / 7) * 20;
const points = days.map((d, i) => ({
  ...d,
  x: 10 + 20 * Math.floor(i / 7),
  y: 10 + 20 * (i % 7),
}));
const active = new Set(points.filter((p) => +p.level));
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const robots = [
  { x: 10, y: 30, color: "#39dace" },
  { x: width - 10, y: 110, color: "#ffad43" },
];
const events = [];
let end = 0;
for (const [i, r] of robots.entries()) {
  r.frames = [];
  r.time = 0;
  const edge = i ? [...active].at(-1) : [...active][0];
  if (edge) r.x = Math.max(16, Math.min(width - 16, edge.x + (i ? 40 : -40)));
  r.frames.push([0, r.x, r.y]);
}
// Plan the route before drawing so the SVG needs no JavaScript.
while (active.size) {
  const r = robots[0].time <= robots[1].time ? robots[0] : robots[1];
  const target = [...active].reduce((a, b) =>
    dist(r, a) < dist(r, b) ? a : b,
  );
  function move(x, y) {
    for (const [axis, value] of [
      ["x", x],
      ["y", y],
    ]) {
      if (value === r[axis]) continue;
      r.time += Math.abs(r[axis] - value) * 7;
      r[axis] = value;
      r.frames.push([r.time, r.x, r.y]);
    }
  }
  move(target.x, target.y);
  const time = r.time + 900;
  events.push({ ...target, time });
  for (const p of active) {
    if ((p.x === target.x || p.y === target.y) && dist(p, target) <= 60) {
      p.hit = time + dist(p, target) * 2;
      active.delete(p);
    }
  }
  move(
    target.x + (target.x < width / 2 ? 40 : -40),
    target.y + (target.y < 70 ? 40 : -40),
  );
  r.time = time + 500;
  r.frames.push([r.time, r.x, r.y]);
  end = Math.max(end, r.time);
}
const duration = end + 1800;
function anim(attr, times, values, linear = false) {
  return (
    '<animate attributeName="' +
    attr +
    '" dur="' +
    duration +
    'ms" repeatCount="indefinite" calcMode="' +
    (linear ? "linear" : "discrete") +
    '" keyTimes="' +
    times.map((t) => (t / duration).toFixed(7)).join(";") +
    '" values="' +
    values.join(";") +
    '"/>'
  );
}
function show(a, b) {
  return a === 0
    ? anim("opacity", [0, b, duration], [1, 0, 0])
    : anim("opacity", [0, a, b, duration], [0, 1, 0, 0]);
}
let svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
  width +
  ' 140" width="' +
  width +
  '" height="140" role="img"><title>Robôs e contribuições no GitHub</title>';
svg +=
  "<style>.empty{fill:#e6ebf3}@media(prefers-color-scheme:dark){.empty{fill:#1c2533}}</style>";
const palette = ["", "#30589f", "#407ef1", "#69a5ff", "#84d9ff"];
for (const { x, y, level, hit } of points) {
  const rect =
    '<rect x="' +
    (x - 8) +
    '" y="' +
    (y - 8) +
    '" width="16" height="16" rx="3" ';
  svg += rect + 'class="empty"/>';
  if (hit)
    svg += rect + 'fill="' + palette[level] + '">' + show(0, hit) + "</rect>";
}
svg +=
  '<defs><g id="mine"><circle cy="1" r="8" fill="#16192e" stroke="#ffb440" stroke-width="2"/><circle cx="-3" cy="-2" r="2" fill="#fff"/><path d="M0-7v-4h5v-3h4" stroke="#ffad43" stroke-width="3" fill="none"/></g><g id="burst"><path d="M-65 0H65M0-65V65" stroke="#ff8029" stroke-width="14"/><path d="M-61 0H61M0-61V61" stroke="#ffe569" stroke-width="8"/><path d="M-49 0H49M0-49V49" stroke="#fff7d4" stroke-width="4"/></g></defs>';
for (const { x, y, time } of events) {
  svg +=
    '<g transform="translate(' +
    x +
    " " +
    y +
    ')"><g opacity="0">' +
    show(time - 900, time) +
    '<use href="#mine"/></g><g opacity="0">' +
    anim(
      "opacity",
      [0, time, time + 130, time + 460, duration],
      [0, 0, 1, 0, 0],
      true,
    ) +
    '<use href="#burst"/></g></g>';
}
for (const { frames, color } of robots) {
  frames.push([duration, ...frames.at(-1).slice(1)]);
  const times = frames.map((f) => f[0]);
  svg +=
    '<svg width="30" height="28" x="' +
    (frames[0][1] - 15) +
    '" y="' +
    (frames[0][2] - 14) +
    '">' +
    anim(
      "x",
      times,
      frames.map((f) => f[1] - 15),
      true,
    ) +
    anim(
      "y",
      times,
      frames.map((f) => f[2] - 14),
      true,
    );
  svg +=
    '<path fill="' +
    color +
    '" stroke="#091226" stroke-width="2" d="M3 20V6h4V2h4v4h8V2h4v4h4v14Z"/><path fill="#0a1429" d="M6 10h18v7H6zM5 20h20v5H5z"/><path fill="white" d="M10 11h3v4h-3zm7 0h3v4h-3z"/><path stroke="#91a4b8" stroke-width="2" stroke-dasharray="3 2" d="M7 22h16"/></svg>';
}
svg += "</svg>";
await mkdir(out, { recursive: true });
await writeFile(
  join(out, "calendar.json"),
  JSON.stringify({ start, levels }) + "\n",
);
await writeFile(join(out, "robots.svg"), svg + "\n");
console.log(days.length + " dias, " + events.length + " explosões");
