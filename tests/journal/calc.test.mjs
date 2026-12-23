// Journal Pro maths. Run from repo root: node --test tests/journal/calc.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { annotate, summarize, weekStart, minutesSinceLastLoss, money, headline, toCsv, weeklySeries, lossStreakToday, dayKey, scoreDay, scoreDays, monthSummary, dayBullets, shortMoney } from "../../journal/calc.js";

const at = (h, m = 0, day = 17) => new Date(2026, 10, day, h, m); // Tue 17 Nov 2026
const T = (h, m, pnl, hijack = "none", planned = true, note) => ({ kind: "trade", at: at(h, m), pnl, hijack, planned, note });

test("week starts on Monday 00:00 local", () => {
  assert.equal(weekStart(at(15)).getTime(), new Date(2026, 10, 16).getTime());
  assert.equal(weekStart(new Date(2026, 10, 22, 23)).getTime(), new Date(2026, 10, 16).getTime()); // Sunday
  assert.equal(weekStart(new Date(2026, 10, 16, 0, 0)).getTime(), new Date(2026, 10, 16).getTime());
});

test("Tilt Tax: trades inside the window after a loss", () => {
  const list = annotate([
    T(9, 30, -1000, "none"),
    T(9, 45, -500, "Rusher", false),   // 15 min after a loss: tilt
    T(10, 10, 300, "Rusher", false),   // 25 min after the 9:45 loss: tilt
    T(11, 0, 200),                     // 50 min after the 10:10 win, 75 after last loss: clean
    { kind: "skip", at: at(11, 5), hijack: "Intellectualizer" }
  ], 30);
  assert.deepEqual(list.map((e) => e.afterLoss), [false, true, true, false, false]);
  const s = summarize(list, weekStart(at(9)), new Date(2026, 10, 23));
  assert.equal(s.trades, 4);
  assert.equal(s.skips, 1);
  assert.equal(s.net, -1000);
  assert.equal(s.tiltCount, 2);
  assert.equal(s.tiltNet, -200);
  assert.equal(s.hijackedCount, 2);
  assert.equal(s.hijackNet, -200);
  assert.equal(s.cleanNet, -800);
  assert.equal(s.unplannedCount, 2);
  assert.equal(s.plannedNet, -800);
  assert.equal(s.top.name, "Rusher");
  assert.equal(s.taggedShare, 0.5);
});

test("window edge: exactly windowMin after counts, one minute later does not", () => {
  const a = annotate([T(9, 0, -1), T(9, 30, 5)], 30);
  assert.equal(a[1].afterLoss, true);
  const b = annotate([T(9, 0, -1), T(9, 31, 5)], 30);
  assert.equal(b[1].afterLoss, false);
});

test("entries arrive in any order", () => {
  const a = annotate([T(9, 10, 5), T(9, 0, -1)], 30);
  assert.equal(a[0].at.getHours(), 9);
  assert.equal(a[1].afterLoss, true);
});

test("summaries only count the asked range", () => {
  const list = annotate([T(9, 0, -100, "Competitor", false, "", 16), { ...T(9, 0, 50), at: new Date(2026, 10, 9, 9) }], 30);
  const s = summarize(list, weekStart(at(9)), new Date(2026, 10, 23));
  assert.equal(s.trades, 1);
  assert.equal(s.net, -100);
});

test("minutes since last loss", () => {
  const list = [T(9, 0, -1), T(9, 20, 5), T(9, 40, -2)];
  assert.equal(minutesSinceLastLoss(list, at(10, 0)), 20);
  assert.equal(minutesSinceLastLoss([T(9, 0, 5)], at(10)), null);
});

test("money formats rupees and dollars", () => {
  assert.equal(money(123456, "INR"), "₹1,23,456");
  assert.equal(money(-1250.5, "INR"), "−₹1,250.50");
  assert.equal(money(15, "USD", { sign: true }), "+$15");
  assert.equal(money(0, "USD"), "$0");
});

test("headline leads with behaviour, compared with last week", () => {
  const s = { trades: 5, skips: 0, checks: 0, hijackedCount: 2, urgesCaught: 0 };
  assert.equal(headline(s, { trades: 6, checks: 0, hijackedCount: 4 }), "2 hijacked trades this week, down from 4 last week.");
  assert.equal(headline(s, { trades: 6, checks: 0, hijackedCount: 1 }), "2 hijacked trades this week, up from 1 last week.");
  assert.equal(headline(s, { trades: 3, checks: 0, hijackedCount: 2 }), "2 hijacked trades this week, same as last week.");
  assert.equal(headline({ ...s, hijackedCount: 0 }, { trades: 0, checks: 0 }), "No hijacked trades this week.");
  assert.equal(headline({ trades: 0, skips: 0, checks: 2, urgesCaught: 2 }, null), "No trades taken this week. You caught 2 urges.");
  assert.equal(headline({ trades: 0, skips: 0, checks: 0 }, null), "Nothing logged this week yet.");
});

test("pre-trade checks, stop-rule use and bigger size after a loss", () => {
  const list = annotate([
    T(9, 0, -500),
    { ...T(9, 10, -300, "Competitor", false), size: "bigger", ruleUsed: false },
    { ...T(9, 20, 200, "Competitor", false), size: "same", ruleUsed: true },
    { kind: "check", at: at(9, 25), hijack: "Competitor", outcome: "skip" },
    { kind: "check", at: at(9, 40), hijack: "Competitor", outcome: "take" }
  ], 30);
  const s = summarize(list, weekStart(at(9)), new Date(2026, 10, 23));
  assert.equal(s.trades, 3);
  assert.equal(s.checks, 2);
  assert.equal(s.urgesCaught, 1);
  assert.equal(s.ruleYesCount, 1);
  assert.equal(s.ruleYesNet, 200);
  assert.equal(s.ruleNoCount, 1);
  assert.equal(s.ruleNoNet, -300);
  assert.equal(s.biggerAfterLoss, 1);
});

test("weekly series counts hijacked trades per week, oldest first", () => {
  const list = annotate([
    { ...T(9, 0, -1, "Rusher", false), at: new Date(2026, 10, 10, 9) },
    { ...T(9, 5, -1, "Rusher", false), at: new Date(2026, 10, 10, 9, 5) },
    T(9, 0, -1, "Rusher", false),
    { kind: "check", at: at(10), hijack: "Rusher", outcome: "skip" }
  ], 30);
  const series = weeklySeries(list, weekStart(at(9)), 3);
  assert.deepEqual(series.map((w) => w.hijacked), [0, 2, 1]);
  assert.deepEqual(series.map((w) => w.caught), [0, 0, 1]);
  assert.equal(series[2].from.getTime(), new Date(2026, 10, 16).getTime());
});

test("CSV quotes notes and blocks spreadsheet formulas", () => {
  const csv = toCsv(annotate([T(9, 0, -5, "Rusher", false, '=HYPERLINK("x"), "quoted"')], 30), "INR");
  const lines = csv.split("\r\n");
  assert.equal(lines[0], "date,time,kind,pnl_INR,in_plan,hijack,after_loss_window,size,rule_used,check_outcome,note");
  assert.equal(lines[1], `2026-11-17,09:00,trade,-5,no,Rusher,no,,,,"'=HYPERLINK(""x""), ""quoted"""`);
});

test("course cooldown is checked separately from the Tilt Tax window", () => {
  const list = annotate([T(9, 0, -500), T(9, 6, -300, "Rusher", false), T(9, 25, 200), T(10, 0, 100)], 30);
  assert.deepEqual(list.map((e) => e.minsAfterLoss), [null, 6, 19, 54]);
  const s = summarize(list, weekStart(at(9)), new Date(2026, 10, 23), { cooldownMin: 10 });
  assert.equal(s.cooldownBroken, 1);   // only the 9:06 trade came inside the 10-minute cooldown
  assert.equal(s.tiltCount, 2);        // 9:06 and 9:25 are inside the 30-minute measuring window
  assert.equal(summarize(list, weekStart(at(9)), new Date(2026, 10, 23), { cooldownMin: 20 }).cooldownBroken, 2);
});

test("losses in a row today", () => {
  const now = at(12);
  assert.equal(lossStreakToday([T(9, 0, 100), T(10, 0, -50), T(11, 0, -20)], now), 2);
  assert.equal(lossStreakToday([T(9, 0, -100), T(10, 0, 50)], now), 0);
  assert.equal(lossStreakToday([{ ...T(9, 0, -100), at: new Date(2026, 10, 16, 15) }, T(9, 30, -10)], now), 1); // yesterday does not count
  assert.equal(lossStreakToday([], now), 0);
});

// ---------- discipline calendar ----------
const score = (list, contract) => scoreDay(annotate(list.map((e, i) => ({ id: "t" + i, ...e })), 30), contract);

test("calendar: the course's own example. A losing day by the rules is good, a lucky win is not", () => {
  const goodLoss = score([T(10, 0, -400)]);
  assert.equal(goodLoss.level, "held");
  const luckyWin = score([T(10, 0, 400, "Rusher", false)]);
  assert.equal(luckyWin.level, "lapse");
  const m = monthSummary(new Map([["a", { key: "2026-11-16", ...goodLoss }], ["b", { key: "2026-11-17", ...luckyWin }]]));
  assert.equal(m.goodLosses, 1);
  assert.equal(m.luckyWins, 1);
  assert.equal(m.kept, 1);
});

test("calendar: four levels, and nothing at all is not a good day", () => {
  assert.equal(score([T(10, 0, 400)]).level, "kept");
  assert.equal(score([T(10, 0, 400), T(11, 0, 100, "none", false)]).level, "lapse");
  assert.equal(score([T(10, 0, 400, "Rusher"), T(12, 0, 100, "none", false)]).level, "spiral");
  assert.equal(score([]).level, null);
  assert.equal(score([{ kind: "check", at: at(10), hijack: "Rusher", outcome: "skip" }]).level, "held"); // caught the urge, stayed out
  assert.equal(score([{ kind: "check", at: at(10), hijack: "Rusher", outcome: "take" }]).level, null);
  assert.equal(score([{ kind: "skip", at: at(10), hijack: "Intellectualizer" }]).level, null);
});

test("calendar: one revenge trade is one lapse even when it breaks three rules", () => {
  const d = score([T(10, 0, -400), { ...T(10, 5, -200, "Competitor", false), size: "bigger" }], { cooldownMin: 10, lossStop: 3 });
  assert.equal(d.level, "lapse");
  assert.deepEqual(["plan", "hijack", "cooldown", "size", "stop"].map((r) => d.rules[r].status), ["broken", "broken", "broken", "broken", "na"]);
});

test("calendar: trading on after the stop is one lapse, however many planned trades follow", () => {
  const day = [T(9, 30, -100), T(10, 0, -100), T(11, 0, 300), T(12, 0, 300), T(13, 0, 300)];
  const d = score(day, { cooldownMin: 10, lossStop: 2 });
  assert.equal(d.level, "lapse");
  assert.equal(d.rules.stop.count, 3); // a win does not reopen the day
  assert.equal(score(day.slice(0, 2), { cooldownMin: 10, lossStop: 2 }).rules.stop.status, "kept"); // stopped
  assert.equal(score(day, { cooldownMin: 10, lossStop: 3 }).level, "held");
  assert.equal(score([...day.slice(0, 2), T(11, 0, 50, "Rusher", false), T(12, 0, 50)], { cooldownMin: 10, lossStop: 2 }).level, "spiral");
});

test("calendar: the cooldown follows the trader's Contract", () => {
  const day = [T(10, 0, -100), T(10, 12, 200)];
  assert.equal(score(day, { cooldownMin: 10, lossStop: 2 }).level, "held");
  assert.equal(score(day, { cooldownMin: 15, lossStop: 2 }).level, "lapse");
});

test("calendar: a day logged in one go after the close is not painted red", () => {
  const typed = (sec, pnl) => ({ ...T(15, 35, pnl), at: new Date(2026, 10, 17, 15, 35, sec) });
  const d = score([typed(0, -400), typed(40, 200), typed(85, -100), typed(130, 300)]);
  assert.equal(d.level, "held");
  assert.equal(d.rules.cooldown.status, "unknown");
  const mixed = score([T(10, 0, -400), T(11, 0, -100), typed(0, 300), typed(30, -200), typed(60, 100)], { cooldownMin: 10, lossStop: 5 });
  assert.equal(mixed.rules.cooldown.status, "unknown"); // one gap was judged fine, one could not be: do not claim it was kept
  const s = summarize(annotate([typed(0, -400), typed(40, 200)], 30), new Date(2026, 10, 16), new Date(2026, 10, 23), { cooldownMin: 10 });
  assert.equal(s.cooldownBroken, 0); // the Week tab agrees with the calendar
  assert.equal(score([T(10, 0, -400), T(10, 2, 200)]).level, "lapse"); // two minutes apart is judged
});

test("calendar: size is only judged straight after a loss, and only when it was logged", () => {
  assert.equal(score([T(10, 0, -100), T(11, 0, 100)]).rules.size.status, "unknown");
  assert.equal(score([T(10, 0, -100), { ...T(11, 0, 100), size: "same" }]).rules.size.status, "kept");
  assert.equal(score([T(10, 0, 100), { ...T(11, 0, 100), size: "bigger" }]).rules.size.status, "na");
});

test("calendar: days are split by local date, and the month counts bounce-backs", () => {
  assert.equal(dayKey(new Date(2026, 0, 3, 23, 59)), "2026-01-03");
  const on = (day, pnl, hijack = "none", planned = true) => ({ ...T(10, 0, pnl, hijack, planned), at: new Date(2026, 10, day, 10) });
  const days = scoreDays(annotate([on(16, 100), on(17, 50, "Rusher", false), on(18, -20), on(19, 10, "Rusher", false), on(20, -9, "Rusher", false), on(30, 5)], 30),
    new Date(2026, 10, 1), new Date(2026, 10, 30));
  assert.deepEqual([...days.keys()], ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"]);
  const m = monthSummary(days);
  assert.deepEqual([m.days, m.kept, m.held, m.lapses, m.spirals], [5, 2, 1, 3, 0]);
  assert.deepEqual([m.slips, m.bounced], [2, 1]); // 17 -> 18 back on, 19 -> 20 not; the 20th has no next day yet
  assert.equal(m.mostBroken.days, 3);
  assert.equal(monthSummary(new Map()).days, 0);
  assert.deepEqual([m.net, m.onNet, m.offNet], [131, 80, 51]);
});

test("calendar: shades deepen with tests on green days and breaks on red days", () => {
  const sh = (l) => { const d = score(l, { cooldownMin: 10, lossStop: 9 }); return [d.followed, d.shade]; };
  assert.deepEqual(sh([T(9, 0, 5)]), [true, 1]);
  assert.deepEqual(sh([T(9, 0, -5)]), [true, 2]);
  assert.deepEqual(sh([T(9, 0, -5), T(10, 0, -5), T(11, 0, -5)]), [true, 3]);
  assert.deepEqual(sh([T(9, 0, 5, "Rusher")]), [false, 1]);
  assert.deepEqual(sh([T(9, 0, 5, "Rusher"), T(10, 0, 5, "Rusher")]), [false, 2]);
});

test("calendar: short money fits a tile", () => {
  assert.deepEqual([700, -700, 1250, -12400, 99950, 1400000, 25000000, 0].map((v) => shortMoney(v, "INR")), ["+700", "−700", "+1.3k", "−12.4k", "+1L", "+14L", "+2.5Cr", "0"]);
  assert.deepEqual([999, 99950, 1400000].map((v) => shortMoney(v, "USD")), ["+999", "+100k", "+1.4M"]);
});

const oneDay = (list, contract = { cooldownMin: 10, lossStop: 2 }) => [...scoreDays(annotate(list.map((e, i) => ({ id: "t" + i, ...e })), 30), new Date(2026, 10, 1), new Date(2026, 11, 1), contract).values()][0];
const say = (list, opt = {}) => dayBullets(oneDay(list), { cooldownMin: 10, lossStop: 2, ...opt }).map((b) => `${b.tone}: ${b.text}`);

test("day summary: a lucky win, in the trader's own facts", () => {
  assert.deepEqual(say([T(10, 0, -800), { ...T(10, 4, 1250, "Rusher", false, "Had to get it back"), size: "bigger" }, T(12, 0, 100)]), [
    "plain: You took 3 trades between 10:00 and 12:00: 2 won, 1 lost.",
    "bad: The Rusher took 1 trade at 10:04, outside your plan. It made ₹1,250.",
    "bad: You were back 4 minutes after a loss. Your cooldown is 10.",
    "bad: You sized up after a loss.",
    "plain: Off-system trades: +₹1,250. Everything else: −₹700.",
    "plain: You wrote: “Had to get it back”"
  ]);
});

test("day summary: a disciplined losing day", () => {
  assert.deepEqual(say([T(10, 0, -800), T(11, 0, -200)]), [
    "plain: You took 2 trades between 10:00 and 11:00: 0 won, 2 lost.",
    "good: Every one was in your plan.",
    "good: After a loss, you stayed away for your 10-minute cooldown.",
    "good: You hit 2 losses in a row and stopped."
  ]);
  assert.deepEqual(say([{ kind: "check", at: at(10), hijack: "Rusher", outcome: "skip" }]), ["plain: You took no trades.", "good: You caught 1 urge with the Ego Check and didn't click."]);
});

test("day summary: hidden P&L leaves out every amount", () => {
  const lines = say([T(10, 0, -800), T(10, 4, 1250, "Rusher", false), T(11, 0, -90)], { showMoney: false }).join(" ");
  assert.doesNotMatch(lines, /₹|800|1,250/);
});
