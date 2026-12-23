// Journal Pro maths. Pure functions, no DOM and no Firebase, so they can be unit-tested
// (tests/journal/calc.test.js) and reused later by a weekly email.
//
// An entry: { id, kind: "trade" | "skip" | "check", at: Date, pnl?: number, planned?: boolean, hijack: string,
//   note?: string, size?: "smaller" | "same" | "bigger", ruleUsed?: boolean, outcome?: "skip" | "take" }
// hijack is "Rusher" | "Performer" | "Competitor" | "Intellectualizer" | "none".

export const HIJACKS = ["Rusher", "Performer", "Competitor", "Intellectualizer"];

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

// Monday 00:00 local time of the week that holds `date`.
export function weekStart(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const back = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - back);
  return d;
}

export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function dayStart(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Marks every taken trade that came within `windowMin` minutes after a losing trade.
// Those are the Tilt Tax trades. Returns new objects sorted oldest first.
export function annotate(entries, windowMin) {
  const win = windowMin * MIN;
  const sorted = [...entries].sort((a, b) => a.at - b.at);
  let lastLoss = null;
  let prevTrade = null, batch = 0, lossBatch = -1;
  return sorted.map((e) => {
    const out = { ...e, afterLoss: false, minsAfterLoss: null, loggedTogether: false };
    if (e.kind !== "trade") return out;
    // Trades entered back to back (under 2 minutes apart) were probably logged in one go after the session.
    // Their times say when they were typed, not traded, so the cooldown can't be judged between them.
    if (!prevTrade || e.at - prevTrade >= 2 * MIN) batch++;
    prevTrade = e.at;
    out.loggedTogether = !!lastLoss && lossBatch === batch;
    // minutes since the last loss, so the course's cooldown can be checked apart from the measuring window
    if (lastLoss && e.at - lastLoss >= 0) out.minsAfterLoss = (e.at - lastLoss) / MIN;
    if (lastLoss && e.at - lastLoss >= 0 && e.at - lastLoss <= win) out.afterLoss = true;
    if (e.pnl < 0) { lastLoss = e.at; lossBatch = batch; }
    return out;
  });
}

function insideCooldown(e, cooldownMin) {
  return e.minsAfterLoss != null && !e.loggedTogether && e.minsAfterLoss < cooldownMin;
}

function sum(list) {
  return list.reduce((t, e) => t + (e.pnl || 0), 0);
}

// Everything the weekly report (and the "today" strip) shows for entries in [from, to).
// cooldownMin: the trader's Contract cooldown ("minutes off-screen after any loss"; the course's example is 10).
export function summarize(annotated, from, to, { cooldownMin = 10 } = {}) {
  const inRange = annotated.filter((e) => e.at >= from && e.at < to);
  const taken = inRange.filter((e) => e.kind === "trade");
  const hijacked = taken.filter((e) => e.hijack !== "none");
  const clean = taken.filter((e) => e.hijack === "none");
  const tilt = taken.filter((e) => e.afterLoss);
  const unplanned = taken.filter((e) => e.planned === false);
  const planned = taken.filter((e) => e.planned === true);

  const checks = inRange.filter((e) => e.kind === "check");
  const ruleYes = hijacked.filter((e) => e.ruleUsed === true);
  const ruleNo = hijacked.filter((e) => e.ruleUsed === false);

  const byHijack = HIJACKS.map((name) => {
    const list = taken.filter((e) => e.hijack === name);
    return { name, count: list.length, net: sum(list) };
  }).filter((h) => h.count > 0)
    .sort((a, b) => a.net - b.net || b.count - a.count);

  return {
    trades: taken.length,
    skips: inRange.filter((e) => e.kind === "skip").length,
    wins: taken.filter((e) => e.pnl > 0).length,
    losses: taken.filter((e) => e.pnl < 0).length,
    net: sum(taken),
    hijackedCount: hijacked.length,
    hijackNet: sum(hijacked),        // what the hijacked trades made or lost, together
    cleanNet: sum(clean),            // the week without the hijacked trades
    tiltCount: tilt.length,
    tiltNet: sum(tilt),              // Tilt Tax when negative
    plannedCount: planned.length,
    plannedNet: sum(planned),
    unplannedCount: unplanned.length,
    unplannedNet: sum(unplanned),
    taggedShare: taken.length ? hijacked.length / taken.length : 0,
    checks: checks.length,
    urgesCaught: checks.filter((e) => e.outcome === "skip").length, // pre-trade checks that ended in "skip"
    ruleYesCount: ruleYes.length, ruleYesNet: sum(ruleYes),
    ruleNoCount: ruleNo.length, ruleNoNet: sum(ruleNo),
    biggerAfterLoss: tilt.filter((e) => e.size === "bigger").length,
    // "Cooldown respected?" from the course's Process Score: trades taken before the cooldown ended.
    cooldownBroken: taken.filter((e) => insideCooldown(e, cooldownMin)).length,
    byHijack,
    top: byHijack[0] || null         // the hijack that cost the most (or was tagged most)
  };
}

// Minutes since the most recent losing trade at or before `now`, or null.
export function minutesSinceLastLoss(entries, now) {
  let last = null;
  for (const e of entries) {
    if (e.kind === "trade" && e.pnl < 0 && e.at <= now && (!last || e.at > last)) last = e.at;
  }
  return last ? Math.floor((now - last) / MIN) : null;
}

// Money as the trader sees it. 1234.5 -> "₹1,234.50" / "-$12".
export function money(value, currency, { sign = false } = {}) {
  const v = Math.round((value || 0) * 100) / 100;
  const abs = Math.abs(v);
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const str = abs.toLocaleString(locale, {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2
  });
  const sym = currency === "INR" ? "₹" : "$";
  const pre = v < 0 ? "−" : sign && v > 0 ? "+" : "";
  return `${pre}${sym}${str}`;
}

// Hijacked trades (and urges caught) per week, oldest first, for the trend bars.
export function weeklySeries(annotated, lastWeekStart, weeks) {
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const from = addDays(lastWeekStart, -7 * i);
    const s = summarize(annotated, from, addDays(from, 7));
    out.push({ from, trades: s.trades, hijacked: s.hijackedCount, tilt: s.tiltCount, caught: s.urgesCaught });
  }
  return out;
}

// One plain sentence that leads the weekly report. Behaviour first: one week of money is mostly luck
// (the simulation showed a 1-week money total points the right way only about half the time).
export function headline(s, prev) {
  if (!s.trades && !s.skips && !s.checks) return "Nothing logged this week yet.";
  if (!s.trades) return `No trades taken this week.${s.urgesCaught ? ` You caught ${s.urgesCaught} urge${s.urgesCaught === 1 ? "" : "s"}.` : ""}`;
  const k = s.hijackedCount;
  const now = k ? `${k} hijacked trade${k === 1 ? "" : "s"} this week` : "No hijacked trades this week";
  if (!prev || (!prev.trades && !prev.checks)) return `${now}.`;
  const p = prev.hijackedCount;
  if (k === p) return `${now}, same as last week.`;
  return `${now}, ${k < p ? "down" : "up"} from ${p} last week.`;
}

// CSV export, newest first. Notes are quoted; formulas are neutralised for spreadsheet apps.
export function toCsv(entries, currency) {
  const esc = (v) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [["date", "time", "kind", `pnl_${currency}`, "in_plan", "hijack", "after_loss_window", "size", "rule_used", "check_outcome", "note"]];
  for (const e of [...entries].sort((a, b) => b.at - a.at)) {
    const d = e.at;
    const pad = (n) => String(n).padStart(2, "0");
    rows.push([
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      `${pad(d.getHours())}:${pad(d.getMinutes())}`,
      e.kind,
      e.kind === "trade" ? e.pnl : "",
      e.kind === "trade" ? (e.planned ? "yes" : "no") : "",
      e.hijack,
      e.afterLoss ? "yes" : "no",
      e.size || "",
      e.ruleUsed == null ? "" : e.ruleUsed ? "yes" : "no",
      e.outcome || "",
      e.note || ""
    ]);
  }
  return rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

export { DAY, MIN };

// Losses in a row at the end of the day so far ("Two losses in a row: done", from the course's Contract).
export function lossStreakToday(entries, now) {
  const start = dayStart(now);
  const today = entries.filter((e) => e.kind === "trade" && e.at >= start && e.at <= now).sort((a, b) => a.at - b.at);
  let n = 0;
  for (let i = today.length - 1; i >= 0 && today[i].pnl < 0; i--) n++;
  return n;
}

// ---------- the discipline calendar ----------
// Colours a day by the rules, never by the money. From the course (3.3, Process Score): "A day of 5/5 with a
// $400 loss is a good day. A day of 1/5 with a $400 win is a bad day, and the win is the more dangerous."
// Everything comes from what is already logged, so there is nothing extra to fill in. The course's
// "Stop in the order?" is not logged, so it is not judged here.

export function dayKey(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const RULES = ["plan", "hijack", "cooldown", "stop", "size"];

// One day's trades and checks -> how the rules held.
// level: "held"   no rule broken on a day that tested you (a loss, or an urge you caught)
//        "kept"   no rule broken
//        "lapse"  one trade broke a rule
//        "spiral" two or more trades did
//        null     nothing to judge (no trades and no urge caught)
// It counts decisions, not rules: one revenge trade is one lapse even when it breaks three rules at once, and
// calmly trading on after the stop is one lapse however many planned trades follow.
// rules[x]: { status: "kept" | "broken" | "na" (never came up) | "unknown" (not logged), count }
export function scoreDay(dayEntries, { cooldownMin = 10, lossStop = 2 } = {}) {
  const list = [...dayEntries].sort((a, b) => a.at - b.at);
  const trades = list.filter((e) => e.kind === "trade");
  const urgesCaught = list.filter((e) => e.kind === "check" && e.outcome === "skip").length;
  const hits = { plan: 0, hijack: 0, cooldown: 0, stop: 0, size: 0 };
  let cooldownJudged = 0, cooldownUnsure = 0, stopReached = false, sizeJudged = 0, sizeUnsure = 0;
  let streak = 0, broken = 0, tradedOn = false, prevLoss = false;
  const brokenIds = [], offWhy = new Map();
  for (const t of trades) {
    const why = [];
    if (t.planned === false) why.push("plan");
    if (t.hijack && t.hijack !== "none") why.push("hijack");
    if (t.minsAfterLoss != null) {
      if (t.loggedTogether) cooldownUnsure++;
      else { cooldownJudged++; if (insideCooldown(t, cooldownMin)) why.push("cooldown"); }
    }
    if (stopReached) why.push("stop");
    if (prevLoss) {
      if (t.size) { sizeJudged++; if (t.size === "bigger") why.push("size"); } else sizeUnsure++;
    }
    for (const r of why) hits[r]++;
    if (why.length) { brokenIds.push(t.id); offWhy.set(t.id, why); }
    if (why.some((r) => r !== "stop")) broken++;
    else if (why.length) tradedOn = true;
    prevLoss = t.pnl < 0;
    streak = t.pnl < 0 ? streak + 1 : 0;
    if (streak >= lossStop) stopReached = true; // done for the day: a later win doesn't reopen it
  }
  if (tradedOn) broken++;
  const losses = trades.filter((t) => t.pnl < 0).length;
  const status = (r, judged, unsure) => ({ status: hits[r] ? "broken" : unsure ? "unknown" : judged ? "kept" : "na", count: hits[r] });
  let level = null;
  if (trades.length || urgesCaught) {
    level = broken >= 2 ? "spiral" : broken === 1 ? "lapse" : losses || urgesCaught ? "held" : "kept";
  }
  // How strong the tile's colour is, 1 to 3. Green deepens with what tested you, red with how much broke.
  const shade = level ? Math.min(3, broken || 1 + losses + urgesCaught) : 0;
  return {
    level, followed: level === "held" || level === "kept", shade,
    trades: trades.length, broken, brokenIds, offWhy, losses, urgesCaught, net: sum(trades),
    offNet: sum(trades.filter((t) => offWhy.has(t.id))),
    rules: {
      plan: status("plan", trades.length), hijack: status("hijack", trades.length),
      cooldown: status("cooldown", cooldownJudged, cooldownUnsure), stop: status("stop", stopReached),
      size: status("size", sizeJudged, sizeUnsure)
    }
  };
}

// Every day in [from, to) that has something to show, keyed "YYYY-MM-DD".
export function scoreDays(annotated, from, to, contract) {
  const byDay = new Map();
  for (const e of annotated) {
    if (e.at < from || e.at >= to) continue;
    const k = dayKey(e.at);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(e);
  }
  const out = new Map();
  for (const [k, list] of byDay) out.set(k, { key: k, entries: list, ...scoreDay(list, contract) });
  return out;
}

// The month in numbers. goodLosses and luckyWins are the course's 3.3 assignment, counted for you.
export function monthSummary(scores) {
  const days = [...scores.values()].filter((d) => d.level).sort((a, b) => (a.key < b.key ? -1 : 1));
  const ok = (d) => d.level === "held" || d.level === "kept";
  const kept = days.filter(ok);
  const off = days.filter((d) => !ok(d));
  const daysBroken = RULES.map((r) => ({ rule: r, days: days.filter((d) => d.rules[r].status === "broken").length }))
    .filter((r) => r.days).sort((a, b) => b.days - a.days);
  // After a day off the rules, was the next logged day back on them?
  let slips = 0, bounced = 0;
  days.forEach((d, i) => { if (!ok(d) && days[i + 1]) { slips++; if (ok(days[i + 1])) bounced++; } });
  return {
    days: days.length, kept: kept.length, held: days.filter((d) => d.level === "held").length,
    lapses: days.filter((d) => d.level === "lapse").length, spirals: days.filter((d) => d.level === "spiral").length,
    goodLosses: kept.filter((d) => d.net < 0).length,   // lost money, kept every rule
    luckyWins: off.filter((d) => d.net > 0).length,     // made money, broke a rule
    mostBroken: daysBroken[0] || null, slips, bounced,
    net: sum(days.map((d) => ({ pnl: d.net }))),
    onNet: sum(kept.map((d) => ({ pnl: d.net }))),      // money on the days the system was followed
    offNet: sum(off.map((d) => ({ pnl: d.net })))       // ... and on the days it wasn't
  };
}

// Short money for a small tile: +1.2k, −700, +1.4L (rupees), +1.4M (dollars).
export function shortMoney(value, currency) {
  const v = Math.round(value || 0), a = Math.abs(v);
  const cut = (n, u) => `${n >= 100 ? Math.round(n) : Math.round(n * 10) / 10}${u}`;
  const big = currency === "INR" ? (a >= 1e7 ? cut(a / 1e7, "Cr") : a >= 99950 ? cut(a / 1e5, "L") : null)
    : a >= 999500 ? cut(a / 1e6, "M") : null;
  return `${v < 0 ? "−" : v > 0 ? "+" : ""}${big || (a >= 1000 ? cut(a / 1000, "k") : a)}`;
}

// What the trader did that day, as short bullets. tone: "good" | "bad" | "plain".
// d is one day from scoreDays. showMoney off leaves every amount out (Hide P&L).
export function dayBullets(d, { cooldownMin = 10, lossStop = 2, currency = "INR", showMoney = true, time = (t) => t.toTimeString().slice(0, 5) } = {}) {
  const out = [];
  const add = (tone, text) => out.push({ tone, text });
  const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  const cash = (v) => money(v, currency, { sign: true });
  const list = [...d.entries].sort((a, b) => a.at - b.at);
  const trades = list.filter((x) => x.kind === "trade");
  const r = d.rules;
  const wins = trades.filter((t) => t.pnl > 0).length;
  if (trades.length) {
    const together = trades.some((t) => t.loggedTogether);
    const when = together ? "" : trades.length === 1 ? ` at ${time(trades[0].at)}` : ` between ${time(trades[0].at)} and ${time(trades[trades.length - 1].at)}`;
    const won = trades.length === 1 ? "" : `: ${wins} won, ${d.losses} lost`;
    add("plain", `You took ${many(trades.length, "trade")}${when}${won}.`);
  } else add("plain", "You took no trades.");
  if (d.urgesCaught) add("good", `You caught ${many(d.urgesCaught, "urge")} with the Ego Check and didn't click.`);

  const hijacked = trades.filter((t) => t.hijack && t.hijack !== "none");
  for (const h of HIJACKS) {
    const mine = hijacked.filter((t) => t.hijack === h);
    if (!mine.length) continue;
    const outside = mine.filter((t) => t.planned === false).length;
    const which = mine.length === 1 && !mine[0].loggedTogether ? ` at ${time(mine[0].at)}` : "";
    const plan = outside === mine.length ? ", outside your plan" : outside ? `, ${outside} outside your plan` : "";
    const got = sum(mine);
    const made = showMoney ? ` ${mine.length === 1 ? "It" : "Together they"} ${got === 0 ? "broke even" : `${got < 0 ? "lost" : "made"} ${money(Math.abs(got), currency)}`}.` : "";
    add("bad", `The ${h} took ${many(mine.length, "trade")}${which}${plan}.${made}`);
  }
  const looseUnplanned = trades.filter((t) => t.planned === false && (!t.hijack || t.hijack === "none")).length;
  if (looseUnplanned) add("bad", `${many(looseUnplanned, "trade")} ${looseUnplanned === 1 ? "was" : "were"} outside your plan.`);
  if (trades.length && r.plan.status === "kept") add("good", trades.length === 1 ? "It was in your plan." : "Every one was in your plan.");

  if (r.cooldown.status === "broken") {
    const early = trades.filter((t) => d.offWhy.get(t.id)?.includes("cooldown"));
    const m = Math.floor(Math.min(...early.map((t) => t.minsAfterLoss)));
    add("bad", early.length === 1 ? `You were back ${many(m, "minute")} after a loss. Your cooldown is ${cooldownMin}.`
      : `You came back too soon after a loss ${many(early.length, "time")}, once after ${many(m, "minute")}. Your cooldown is ${cooldownMin}.`);
  } else if (r.cooldown.status === "kept") add("good", `After a loss, you stayed away for your ${cooldownMin}-minute cooldown.`);
  else if (r.cooldown.status === "unknown") add("plain", "Some trades were logged together, so the cooldown couldn't be judged. Tap a trade below to set its real time.");

  if (r.stop.status === "broken") add("bad", `You hit ${many(lossStop, "loss", "losses")} in a row and took ${many(r.stop.count, "more trade", "more trades")}.`);
  else if (r.stop.status === "kept") add("good", `You hit ${many(lossStop, "loss", "losses")} in a row and stopped.`);
  if (r.size.status === "broken") add("bad", r.size.count === 1 ? "You sized up after a loss." : `You sized up after a loss ${r.size.count} times.`);
  const skips = list.filter((x) => x.kind === "skip").length;
  if (skips) add("plain", `You let ${many(skips, "valid setup")} pass.`);
  if (showMoney && d.brokenIds.length && d.brokenIds.length < trades.length) {
    add("plain", `Off-system trades: ${cash(d.offNet)}. Everything else: ${cash(d.net - d.offNet)}.`);
  }
  for (const t of list.filter((x) => x.note).slice(0, 2)) add("plain", `You wrote: “${t.note}”`);
  return out;
}
