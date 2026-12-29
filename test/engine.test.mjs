import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const ctx = { self: {} };
vm.runInNewContext(fs.readFileSync(new URL("../public/engine.js", import.meta.url), "utf8"), ctx);
const E = ctx.self.BetEngine;

const base = {
  id: "t", home: { name: "Home" }, away: { name: "Away" },
  odds: { h: 1.8, d: 3.8, a: 4.6, ou: { "2.5": [1.85, 1.95] }, btts: [1.8, 1.95] },
  players: { home: [{ name: "Striker", pos: "FW", start: 1, goals: 6, shots: 30 }], away: [] }
};

test("probabilities add up and match the market closely", () => {
  const r = E.analyse(base);
  const m = r.markets;
  assert.ok(Math.abs(m.home + m.draw + m.away - 1) < 1e-9);
  const book = E.devig([1.8, 3.8, 4.6]).probs;
  assert.ok(Math.abs(m.home - book[0]) < 0.03, "home win stays within 3 points of the margin-free price");
  assert.ok(m.over[0.5] > m.over[1.5] && m.over[1.5] > m.over[2.5]);
});

test("Asian handicap 0 equals draw no bet, -0.5 equals a win", () => {
  const m = E.analyse(base).markets;
  const ah0 = m.ah.find((a) => a.line === 0), ahm = m.ah.find((a) => a.line === -0.5);
  assert.ok(Math.abs(ah0.homeWin - m.home) < 1e-9 && Math.abs(ah0.push - m.draw) < 1e-9);
  assert.ok(Math.abs(ah0.homeFair - 1 / m.dnb.home) < 1e-9);
  assert.ok(Math.abs(ahm.homeWin - m.home) < 1e-9);
});

test("corners and cards follow a bookmaker line when one is given", () => {
  const r = E.analyse({ ...base, odds: { ...base.odds, corners: { "9.5": [1.9, 1.9] }, cards: { "4.5": [1.9, 1.9] } } });
  assert.ok(Math.abs(r.corners.over[9.5] - 0.5) < 0.01);
  assert.ok(Math.abs(r.cards.over[4.5] - 0.5) < 0.01);
  assert.match(r.corners.source, /bookmaker/);
});

test("bad weather lowers expected goals, by at most 15%", () => {
  const dry = E.analyse(base).xg, wet = E.analyse({ ...base, weather: { tempC: 5, precipMm: 6, windKmh: 45, code: 65 } }).xg;
  assert.ok(wet.home < dry.home && wet.home / dry.home >= 0.85);
});

test("a match with no odds still produces a full slip from model-only prices", () => {
  const r = E.analyse({ id: "n", home: { name: "A" }, away: { name: "B" }, odds: {}, players: { home: [], away: [] } });
  const markets = r.picks.slip.map((s) => s.market);
  for (const k of ["Result / handicap", "Total goals", "Both teams to score", "Corners", "Cards"]) assert.ok(markets.includes(k), k);
  assert.equal(r.picks.top, null);
});

test("scorer odds attach by name despite accents", () => {
  const r = E.analyse({ ...base, odds: { ...base.odds, scorers: { "Striker": 2.2 } }, players: { home: [{ name: "Strikér", pos: "FW", start: 1, goals: 6, shots: 30 }], away: [] } });
  assert.equal(r.players[0].scorerOdds, 2.2);
});

test("a short-priced market is never the best bet", () => {
  const m = { ...base, odds: { h: 1.5, d: 4.2, a: 6.5, ou: { "2.5": [1.5, 2.5] }, btts: [1.6, 2.2] } };
  const r = E.analyse(m);
  if (r.picks.top) assert.ok(r.picks.top.ev >= 0.01);
  else assert.match(r.picks.noBet, /No (value )?bet/);
});

test("props the price can't justify are marked Skip", () => {
  const m = { ...base, players: { home: [{ name: "Winger", pos: "FW", start: 1, shots: 10 }], away: [] }, teamTotals: { home: { shots: 120 } },
    season: { home: { shots: 13 } }, props: [{ player: "Winger", market: "1+ shots on target", odds: 1.3 }, { player: "Winger", market: "1+ shots", odds: 1.6 }] };
  const r = E.analyse(m);
  const sot = r.props.find(p => /target/.test(p.market));
  assert.equal(sot.grade, "Skip");
  assert.ok(sot.p < 0.77);
});

test("live: kick-off matches pre-match, full time is settled", () => {
  const pre = E.analyse(base).markets;
  const k = E.live(base, { minute: 0, home: 0, away: 0 }).markets;
  assert.ok(Math.abs(k.home - pre.home) < 0.06);
  const ft = E.live(base, { minute: 95, home: 2, away: 1, finished: true }).markets;
  assert.ok(ft.home > 0.999);
  const late = E.live(base, { minute: 80, home: 0, away: 1, redAway: 1 });
  assert.ok(late.remainingXg.home > late.remainingXg.away);
  late.picks.forEach(p => assert.ok(p.p >= 0.6 && p.p <= 0.9 && p.takeAt > 1));
});

test("live: next goal tip names the likeliest outcome and says when it is too close", () => {
  const early = E.live(base, { minute: 10, home: 0, away: 0 });
  const ng = early.markets.nextGoal;
  assert.ok(Math.abs(ng.home + ng.away + ng.none - 1) < 1e-9);
  assert.equal(early.nextGoalTip.side, "home"); // the 1.80 favourite
  assert.equal(early.nextGoalTip.p, ng.home);
  assert.ok(early.nextGoalTip.takeAt > early.nextGoalTip.fair && early.nextGoalTip.fair > 1);
  const late = E.live(base, { minute: 88, home: 1, away: 1 });
  assert.equal(late.nextGoalTip.side, "none");
  assert.equal(late.nextGoalTip.label, "No more goals");
  const red = E.live(base, { minute: 30, home: 0, away: 0, redHome: 1 });
  assert.ok(red.markets.nextGoal.away > early.markets.nextGoal.away);
  const even = { ...base, odds: { h: 2.7, d: 3.3, a: 2.7, ou: { "2.5": [1.9, 1.9] } } };
  assert.equal(E.live(even, { minute: 20, home: 0, away: 0 }).nextGoalTip.grade, "Close");
  assert.equal(E.live(base, { minute: 95, home: 2, away: 1, finished: true }).nextGoalTip, null);
});

test("track record nudges a market that keeps missing", () => {
  const before = E.analyse(base).picks.all.filter(x => x.group === "Goals").map(x => Math.abs(x.p - 0.5));
  const legs = Array.from({ length: 40 }, (_, i) => ({ group: "Goals", p: 0.65, won: i % 2 === 0 }));
  E.setCalibration(E.trackStats(legs));
  const after = E.analyse(base).picks.all.filter(x => x.group === "Goals").map(x => Math.abs(x.p - 0.5));
  E.setCalibration({});
  after.forEach((a, i) => assert.ok(a < before[i])); // both sides pulled toward 50/50
});

test("calibInfo reports what the track record is doing to each market", () => {
  const miss = Array.from({ length: 40 }, (_, i) => ({ group: "Goals", p: 0.65, won: i % 2 === 0 }));
  const few = [{ group: "Corners", p: 0.6, won: false }, { group: "Result", p: 0.55, won: true }];
  E.setCalibration(E.trackStats(miss.concat(few)));
  const g = E.calibInfo("Goals"), c = E.calibInfo("Corners"), r = E.calibInfo("Result");
  E.setCalibration({});
  assert.equal(g.state, "trimmed"); assert.ok(g.k < 1 && g.k > 0.4);
  assert.equal(c.state, "collecting"); assert.equal(c.n, 1); assert.equal(c.need, 8);
  assert.equal(r.state, "anchored");
});

test("lessons.json entries have what the site needs", () => {
  const ls = JSON.parse(fs.readFileSync(new URL("../public/data/lessons.json", import.meta.url), "utf8")).lessons;
  assert.ok(ls.length > 0);
  ls.forEach((l) => { assert.match(l.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(l.area && l.saw && l.change); assert.ok(["model", "data"].includes(l.kind)); });
});

test("anchoring: probabilities stay close to the price, and a game with nothing but odds has no value bet", () => {
  const m = { ...base, form20: undefined, season: undefined, odds: { h: 2.1, d: 3.4, a: 3.6, ou: { "2.5": [1.9, 1.95] } } };
  delete m.form20; delete m.season;
  const r = E.analyse(m);
  const home = r.picks.all.find(x => x.group === "Result" && /to win/.test(x.label) && x.odds === 2.1);
  assert.ok(Math.abs(home.p - home.implied) < 0.03, "home " + home.p + " vs " + home.implied);
  assert.equal(r.picks.top, null);
  assert.ok(home.takeAt > 1 / home.p);
});

test("goals by half: the halves add up to the match and a first-half price moves the split", () => {
  const r = E.analyse(base), H = r.markets.halves, lam = r.xg.home + r.xg.away;
  assert.ok(Math.abs(H.h1.xg + H.h2.xg - lam) < 1e-9 && H.h2.xg > H.h1.xg);
  assert.ok(H.h1.over[0.5] < r.markets.over[0.5] && H.h2.over[0.5] < r.markets.over[0.5]);
  assert.ok(Math.abs(H.more1 + H.more2 + H.same - 1) < 1e-6);
  const hi = E.analyse({ ...base, odds: { ...base.odds, ou1h: { "0.5": [1.25, 4.0] } } }).markets.halves;
  assert.ok(hi.share > H.share && hi.share <= 0.52); assert.match(hi.source, /price/);
});

test("hidden gems list only side markets whose graded record beats their predicted rate", () => {
  const legs = [];
  for (let i = 0; i < 40; i++) legs.push({ group: "Most corners", p: 0.65, won: i < 34 }); // 85% won vs 65% predicted
  for (let i = 0; i < 40; i++) legs.push({ group: "BTTS", p: 0.65, won: i < 25 });         // 62.5% won: no gem
  for (let i = 0; i < 10; i++) legs.push({ group: "Cards", p: 0.6, won: true });            // too few graded
  const r = E.analyse(base);
  const g = E.hiddenGems([{ game: "Home v Away", id: "t", analysis: r }], legs, 8);
  assert.deepEqual(Object.keys(g.markets), ["Most corners"]);
  for (const x of g.picks) {
    assert.equal(x.group, "Most corners");
    assert.ok(x.p >= 0.55);
    assert.ok(x.takeAt >= 1 / x.p);
  }
  assert.equal(E.hiddenGems([], [], 8).picks.length, 0);
});
