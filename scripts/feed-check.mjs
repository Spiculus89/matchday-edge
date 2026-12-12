// Which games of a day the page's live mode can find on ESPN's free scoreboard.
// Runs the page's own league list and team matching (taken from public/index.html), so it tests what visitors get.
// Usage: node scripts/feed-check.mjs [YYYY-MM-DD]   (run by the "Live" workflow; the sandbox can't reach ESPN)
import fs from "node:fs"; import vm from "node:vm";

const date = process.argv[2] || new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Warsaw" });
const day = JSON.parse(fs.readFileSync(`public/data/${date}.json`, "utf8"));
const html = fs.readFileSync("public/index.html", "utf8");
const code = html.slice(html.indexOf("  var SLUGS = ["), html.indexOf("  function stat(comp, names)"));
const ctx = {}; vm.runInNewContext(code + "\nthis.slugFor = slugFor; this.sameSide = sameSide;", ctx);
const boards = {};
const get = async (u) => { try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); return r.ok ? r.json() : null; } catch (e) { return null; } };
let found = 0;
for (const m of day.matches) {
  const slug = ctx.slugFor(m);
  if (!slug) { console.log(`--  ${m.id}: no ESPN league for "${m.competition}"`); continue; }
  const d = new Date(m.kickoff), ymd = d.toISOString().slice(0, 10).replace(/-/g, "");
  const k = slug + ymd;
  if (!(k in boards)) boards[k] = ((await get(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${ymd}`)) || {}).events || null;
  const evs = boards[k];
  if (!evs) { console.log(`--  ${m.id}: ${slug} scoreboard unavailable`); continue; }
  const ev = evs.find((e) => { const t = ((e.competitions || [])[0] || {}).competitors || [], h = t.find((x) => x.homeAway === "home"), a = t.find((x) => x.homeAway === "away"); return h && a && ctx.sameSide(h.team.displayName, m.home) && ctx.sameSide(a.team.displayName, m.away); });
  if (ev) { found++; console.log(`ok  ${m.id}: ${slug} ${ev.name}`); continue; }
  console.log(`--  ${m.id}: not matched on ${slug} (${m.home.name} v ${m.away.name}); ESPN has: ${evs.map((e) => e.shortName || e.name).join(" | ") || "no games"}`);
}
console.log(`${found} of ${day.matches.length} games found by the page's live feed (${date})`);
