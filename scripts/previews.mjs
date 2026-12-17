// In-depth betting previews (user request, 11 Dec 2026; RUNBOOK step 6).
// Usage: node scripts/previews.mjs <date> [notes.json] [--dry]
// notes.json: { "<match id>": { "stakes": "...", "expect": "..." } }, written by the morning run:
//   stakes = table and points, form, key absences, referee, one telling stat; expect = how the game should go.
// The notes are stored on the match as previewNotes, so a later run can refresh the numbers after new prices
// or lineups with `node scripts/previews.mjs <date>`. The numbers come from the engine with the track-record
// calibration loaded, as the page and scripts/check.mjs run it.
import fs from "node:fs"; import vm from "node:vm";

const args = process.argv.slice(2), dry = args.includes("--dry");
const date = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
const notesFile = args.find((a) => /\.json$/.test(a));
if (!date) { console.error("usage: node scripts/previews.mjs <date> [notes.json] [--dry]"); process.exit(1); }
const F = `public/data/${date}.json`, day = JSON.parse(fs.readFileSync(F, "utf8"));
const notes = notesFile ? JSON.parse(fs.readFileSync(notesFile, "utf8")) : {};
const ctx = { self: {} }; vm.runInNewContext(fs.readFileSync("public/engine.js", "utf8"), ctx);
const E = ctx.self.BetEngine;
E.setCalibration(E.trackStats(JSON.parse(fs.readFileSync("public/data/results.json", "utf8")).legs));

const pc = (p) => Math.round(p * 100) + "%", fo = (p) => (1 / p).toFixed(2), r1 = (x) => x.toFixed(1);
const pois = (l, k) => { let f = 1; for (let i = 2; i <= k; i++) f *= i; return Math.exp(-l) * l ** k / f; };

export function previewFor(match, n) {
  const t = [n.stakes.trim()];
  const o = match.odds;
  if (!o || !o.h) {
    t.push("Not priced yet: the numbers and what to aim for follow once the evening odds run prices this game.");
    t.push("What to expect: " + n.expect.trim());
    return { text: t.join("\n"), leans: [] };
  }
  const r = E.analyse(match), k = r.markets, P = r.picks;
  const A = (l) => { const x = (P.all || []).find((y) => y.label === l); return x ? x.p : null; };
  const hn = match.home.short || match.home.name, an = match.away.short || match.away.name;
  const inv = [1 / o.h, 1 / o.d, 1 / o.a], s = inv[0] + inv[1] + inv[2], imp = inv.map((x) => x / s);
  const mod = [A(hn + " to win") ?? k.home, A("Draw") ?? k.draw, A(an + " to win") ?? k.away];
  const book = /pinnacle/i.test(o.book || "") ? "Pinnacle" : "The bookmaker";
  const sc = []; for (let h = 0; h < 7; h++) for (let a = 0; a < 7; a++) sc.push([h + "-" + a, pois(r.xg.home, h) * pois(r.xg.away, a)]);
  sc.sort((a, b) => b[1] - a[1]);
  t.push(`The numbers: ${book} has ${hn} ${pc(imp[0])}, draw ${pc(imp[1])}, ${an} ${pc(imp[2])} (${o.h}/${o.d}/${o.a}). ` +
    `The model's own view (the bar above) is ${pc(k.home)}/${pc(k.draw)}/${pc(k.away)}; anchored to the price, which is what the picks use, ${pc(mod[0])}/${pc(mod[1])}/${pc(mod[2])}. ` +
    `Expected goals ${r.xg.home.toFixed(2)} to ${r.xg.away.toFixed(2)}; likeliest scores ${sc.slice(0, 3).map((x) => `${x[0]} (${pc(x[1])})`).join(", ")}.`);
  const ov = A("Over 2.5 goals") ?? (k.over && k.over["2.5"]), un = A("Under 3.5 goals") ?? (k.over && 1 - k.over["3.5"]), bt = A("Both teams to score") ?? k.btts;
  const ou = o.ou && o.ou["2.5"], bp = o.btts;
  let g = `Goals: over 2.5 ${pc(ov)}${ou ? ` (price ${ou[0]}, fair ${fo(ov)})` : ""}, under 3.5 ${pc(un)}, both teams to score ${pc(bt)}${bp ? ` (price ${bp[0]})` : ""}.`;
  if (r.corners && r.corners.over) {
    const lines = Object.keys(o.corners || r.corners.over).map(Number).filter((L) => r.corners.over[String(L)] != null);
    const L = lines.sort((a, b) => Math.abs(a - r.corners.total) - Math.abs(b - r.corners.total))[0];
    if (L != null) g += ` Corners: about ${r1(r.corners.total)} expected (${hn} ${r1(r.corners.home)}, ${an} ${r1(r.corners.away)}), over ${L} ${pc(r.corners.over[String(L)])}.`;
  }
  if (r.cards && r.cards.over) {
    const L = o.cards ? Number(Object.keys(o.cards)[0]) : 4.5;
    if (r.cards.over[String(L)] != null) g += ` Cards: about ${r1(r.cards.total)} expected, over ${L} ${pc(r.cards.over[String(L)])}${o.cards && o.cards[String(L)] ? ` (price ${o.cards[String(L)][0]})` : ""}.`;
  }
  t.push(g);
  t.push("What to expect: " + n.expect.trim());
  // What to aim for: only what the engine shows (value bet, Bet/Lean rows, likeliest single pick, bet builder)
  const aim = [], leans = [];
  if (P.top) aim.push(`value bet ${P.top.label} ${pc(P.top.p)} (price ${P.top.odds}; worth backing from ${P.top.takeAt})`);
  for (const row of (P.slip || []).filter((x) => x.grade === "Lean" || x.grade === "Bet")) {
    const lab = row.market === "Both teams to score" ? (row.pick === "Yes" ? "both teams to score" : "both teams to score: no")
      : row.market === "Most corners" ? "most corners: " + row.pick : row.market === "Anytime scorer" ? row.pick + " to score" : row.pick; // the bare team name read like a win pick (17 Dec)
    aim.push(`${row.grade.toLowerCase()} ${lab} ${pc(row.p)} (${row.odds ? `price ${row.odds}; worth backing from ${row.takeAt}` : `no price yet, fair ${fo(row.p)}`})`);
    leans.push(`${hn}-${an}: ${lab} (${row.grade}, ${pc(row.p)}${row.takeAt ? `, ${row.takeAt}+` : ""})`);
  }
  if (P.safe) aim.push(`likeliest single pick for accumulators ${P.safe.label} ${pc(P.safe.p)} (price ${P.safe.odds}; worth backing from ${P.safe.takeAt})`);
  if (P.builder) aim.push(`${P.builder.p < 0.4 ? "long-shot bet builder" : "bet builder"} ${P.builder.legs.join(" + ")} ${pc(P.builder.p)} (fair ${fo(P.builder.p)})`);
  if (aim.length) t.push(`What to aim for: ${aim.join("; ")}.`);
  t.push(P.top ? `Value bet: ${P.top.label}.` : "No value bet: no price beats the model by the 1% the site requires, so keep stakes small.");
  return { text: t.join("\n"), leans };
}

const allLeans = []; let done = 0;
for (const m of day.matches) {
  if (notes[m.id]) m.previewNotes = { stakes: notes[m.id].stakes, expect: notes[m.id].expect };
  const n = m.previewNotes;
  if (!n || !n.stakes || !n.expect) { console.log(`${m.id}: no previewNotes, preview left as it is`); continue; }
  const { text, leans } = previewFor(m, n);
  m.preview = text; allLeans.push(...leans); done++;
  if (dry) console.log(`\n${m.id} (${text.split(/\s+/).length} words)\n${text}`);
}
console.log(`\n${done} previews ${dry ? "built (dry run, nothing written)" : "written"}. Leans: ${allLeans.join("; ") || "none"}`);
if (!dry) fs.writeFileSync(F, JSON.stringify(day, null, 2) + "\n");
