// Audit follow-up emails: 4 short emails after the result email, on day 2, 4, 7 and 10.
//
// Who gets them: only people who unlocked their result on a page that says the emails are coming
// (the page sends followups: true). One series per email address, ever.
// Who stops getting them: anyone who unsubscribes, and anyone who buys (their invoice or welcome email
// passes through this Worker, see stopForBuyer).
//
// Storage: Cloudflare D1 (binding DB), table in ../schema.sql. The series is built from fixed text here,
// never from anything a visitor typed.

const DAY = 24 * 60 * 60 * 1000;
export const SEND_ON_DAY = [2, 4, 7, 10]; // days after the audit
export const MAX_PER_RUN = 6; // hourly run, so at most 144 a day: Brevo's free plan allows 300 and result emails come first
export const MAX_TRIES = 3; // per email, then the series moves on
const SITE = "https://www.resettraders.com";
const API = "https://audit-lead.resettradersofficial.workers.dev";
const FOUNDING_URL = "https://shiny-dew-032freset-traders-payments.resettradersofficial.workers.dev/founding";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

// ---------- the text ----------

const HIJACK = {
  Rusher: {
    subject: "did you rush one yet?",
    feels: "It feels like being late. Price is moving, the candle hasn't closed, and your hand is already on the mouse.",
    count: "How many did you enter before the candle closed, or within 10 minutes of the trade before?",
    drills: "waiting for the candle to close when you want in now"
  },
  Performer: {
    subject: "who were you trading for?",
    feels: "It feels like explaining. You're still in the trade, and part of you is already writing the post about it, or the excuse.",
    count: "How many did you size up, hold too long or keep quiet about because of how the result would look?",
    drills: "taking the trade your plan asks for when someone might see the result"
  },
  Competitor: {
    subject: "the trade right after a loss",
    feels: "It feels like being owed. The last trade took something from you, and this one is going to get it back.",
    count: "How many were bigger than your normal size, or opened within 10 minutes, right after a loss?",
    drills: "leaving a loss alone instead of trading to win it back"
  },
  Intellectualizer: {
    subject: "one more chart before you click",
    feels: "It feels like being careful. The setup is there, every check said yes, and you open one more chart.",
    count: "How many times did you enter late, skip the trade or move a stop after your checks had already said yes?",
    drills: "acting on your plan once the checks are done"
  }
};

const STAGE_LINE = {
  f12: "You told me you've failed one or two challenges. Add up what they cost you before you decide.",
  f3: "You told me you've failed three or more challenges. Add up what those fees cost you before you decide.",
  funded: "You told me you've lost funded accounts. Add up what they cost you before you decide."
};

// The first line of email 1 depends on how clear the audit result was.
function opening(p) {
  if (p.level === "steady") return `Two days ago your audit came back steady, with the ${p.type} as the one to watch.`;
  if (p.shape === "blend") return `Two days ago your audit found two hijacks. I'm starting with the ${p.type}, because that's the one your stop rule is for.`;
  if (p.shape === "split") return `Two days ago your audit came back split. I'm starting with the ${p.type}, because that's the one your stop rule is for.`;
  return `Two days ago the audit named your hijack: the ${p.type}.`;
}

// price: null when the live seat count couldn't be read. Then the email gives no price and no seat number.
function offerLines(offer) {
  const open = offer.open;
  const start = open ? "It's open now." : "It opens on 1 January 2027.";
  const refund = open
    ? "Sales are final once your access is active, so reply with any questions before you buy."
    : "If it isn't open on 1 January, you can ask for a full refund. Once it's open, sales are final, so reply with any questions before you buy.";
  if (!offer.price) return [`${start} The price is on the page.`, refund];
  if (offer.left > 0) return [`${start} The first 100 seats cost ₹4,999 in India and $69 everywhere else. After that it's ₹24,999 and $297. As I send this, ${offer.left} of the 100 ${offer.left === 1 ? "is" : "are"} left.`, refund];
  return [`${start} It costs ₹24,999 in India and $297 everywhere else.`, refund];
}

// Block types: p (paragraph), rule (the stop rule box), ask (highlighted question), list, button, small.
export function buildFollowup(step, p, { rule, offer }) {
  const H = HIJACK[p.type];
  const pct = Number(p.pct_type || 0);
  if (step === 0) return {
    subject: H.subject,
    preheader: "How to notice it while it's happening.",
    blocks: [
      ["p", "Hi,"],
      ["p", opening(p)],
      ["p", `You probably won't notice it as a mistake. ${H.feels}`],
      ["p", "When you catch that feeling, use your stop rule:"],
      ["rule", rule],
      ["p", "For your next session, only count. Put a tick on paper each time the feeling shows up, even if you take the trade anyway."],
      ["p", "Then reply and tell me your number."]
    ],
    share: true
  };
  if (step === 1) return {
    subject: "open your last 20 trades",
    preheader: "Ten minutes, two totals.",
    blocks: [
      ["p", "Hi,"],
      ["p", "Set aside 10 minutes and open your last 20 trades. Count one thing:"],
      ["ask", H.count],
      ["p", "Mark those trades. Add up what they made or lost, then add up the rest."],
      ["p", `If the marked ones did worse, that gap is what the ${p.type} costs you, in your own money. If they didn't, the habit is there but it isn't what's losing you money, and that's worth knowing too.`],
      ["p", "No record of your trades? Start one today. Journal Pro is free while it's in beta, and logging a trade takes about 20 seconds."],
      ["button", "Open Journal Pro", `${SITE}/journal/`]
    ]
  };
  if (step === 2) return {
    subject: "it's day 7",
    preheader: "Take the audit again and compare.",
    blocks: [
      ["p", "Hi,"],
      ["p", "A week ago you took the audit. Take it again today, and answer for the week you just traded."],
      ...(p.level && p.level !== "steady" && pct > 0 ? [["p", `Last time, the ${p.type} took ${pct}% of your trading moments.`]] : []),
      ["button", "Retake the audit", `${SITE}/audit/?ref=email`],
      ["p", "If the number dropped, keep the same rule for another week and add nothing new."],
      ["p", "If it didn't move, ask yourself when you remembered the stop rule: before the click, or after it. If it was after, move the rule closer. Write it on a sticky note and put it on your screen, next to the buy button."],
      ["p", "In three days I'll send one last email, about the course. If the rule is already working for you, skip that one."]
    ],
    share: true
  };
  return {
    subject: "when the rule isn't enough",
    preheader: "What's in the course, and who should skip it.",
    blocks: [
      ["p", "Hi,"],
      ["p", "The audit gave you one stop rule for one moment. If you're following it, keep it and save your money."],
      ["p", "If you keep breaking it, that's what Your Personal Reset is for. It's a video course built on your audit result:"],
      ["list", [
        "12 modules, 41 short videos, most of them 5 to 7 minutes",
        `Drills for the ${p.type}: ${H.drills}`,
        "A proof at the end of each module, something you do in your own trading before the next one opens",
        "Guided audio to play when a trade goes red, and a workbook to print"
      ]],
      ["p", "Skip it if you want signals or trade calls. It doesn't have any."],
      ...(STAGE_LINE[p.stage] ? [["p", STAGE_LINE[p.stage]]] : []),
      ...offerLines(offer).map((t) => ["p", t]),
      ["button", "See what's inside", `${SITE}/#reset`],
      ["p", "This is the last email in the series. Your result and your stop rule are yours to keep."]
    ]
  };
}

// ---------- the layout: plain, like a letter ----------

export function renderFollowup(mail, unsubUrl) {
  const P = "margin:0 0 16px;font:16px/1.6 Inter,Arial,sans-serif;color:#1d2347;";
  const A = "color:#c94700;font-weight:600;";
  const share = `${SITE}/audit/?ref=friend`;
  const block = ([kind, a, b]) => {
    if (kind === "rule") return `<p style="margin:0 0 16px;padding:14px 16px;background:#f4eddf;border-left:4px solid #FA5901;font:700 17px/1.55 Kalam,'Segoe Print',Georgia,serif;color:#1d2347;">${esc(a)}</p>`;
    if (kind === "ask") return `<p style="margin:0 0 16px;padding:14px 16px;background:#f4eddf;border-left:4px solid #FA5901;font:600 17px/1.5 Inter,Arial,sans-serif;color:#1d2347;">${esc(a)}</p>`;
    if (kind === "list") return `<ul style="margin:0 0 16px;padding:0 0 0 22px;font:16px/1.6 Inter,Arial,sans-serif;color:#1d2347;">${a.map((x) => `<li style="margin:0 0 8px;">${esc(x)}</li>`).join("")}</ul>`;
    if (kind === "button") return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;"><tr><td style="background:#FA5901;border-radius:10px;"><a href="${esc(b)}" style="display:inline-block;padding:14px 24px;font:700 16px/1.2 Poppins,Arial,sans-serif;color:#0a0c1c;text-decoration:none;">${esc(a)}</a></td></tr></table>`;
    return `<p style="${P}">${esc(a)}</p>`;
  };
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(mail.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(mail.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 18px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;"><tr><td>
      ${mail.blocks.map(block).join("\n      ")}
      <p style="margin:22px 0 0;font:700 22px/1.3 Kalam,'Segoe Print','Bradley Hand',cursive;color:#1d2347;">Leo</p>
      <p style="margin:4px 0 24px;font:14px/1.5 Inter,Arial,sans-serif;color:#5d6484;">with Omkar, Founder<br>Reset Traders</p>
${mail.share ? `      <p style="margin:0 0 24px;font:15px/1.6 Inter,Arial,sans-serif;color:#1d2347;">P.S. Know someone who trades like this? Send them the audit: <a href="${share}" style="${A}">resettraders.com/audit</a>. It's free and takes about 3 minutes.</p>\n` : ""}      <p style="margin:0;padding-top:16px;border-top:1px solid #e6e1d6;font:12px/1.6 Inter,Arial,sans-serif;color:#6b7194;">You're getting this because you took the Reset Audit and asked for your result by email. <a href="${esc(unsubUrl)}" style="color:#6b7194;">Unsubscribe</a><br>Educational content, not financial advice. Trading involves risk.</p>
    </td></tr></table>
  </td></tr></table>
</body>
</html>`;
  const text = [
    ...mail.blocks.map(([kind, a, b]) => kind === "list" ? a.map((x) => `- ${x}`).join("\n") : kind === "button" ? `${a}: ${b}` : a),
    "Leo\nwith Omkar, Founder\nReset Traders",
    ...(mail.share ? [`P.S. Know someone who trades like this? Send them the audit: ${share}. It's free and takes about 3 minutes.`] : []),
    `You're getting this because you took the Reset Audit and asked for your result by email.\nUnsubscribe: ${unsubUrl}\nEducational content, not financial advice. Trading involves risk.`
  ].join("\n\n");
  return { html, text };
}

// ---------- storage ----------

// Starts the series. An address that is already in the table (still running, finished, unsubscribed or a buyer)
// is never started again; if it's still running, only its result is refreshed.
export async function enrol(env, { email, profile, shape }, now = Date.now()) {
  if (!env.DB) return false;
  const key = { Rusher: "R", Performer: "P", Competitor: "C", Intellectualizer: "I" }[profile.type];
  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const res = await env.DB.prepare(
    `INSERT INTO followups (email, token, status, step, tries, next_at, created_at, type, shape, level, stage, body, nerve, pct_type)
     VALUES (?1, ?2, 'active', 0, 0, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
     ON CONFLICT(email) DO UPDATE SET type = ?5, shape = ?6, level = ?7, stage = ?8, body = ?9, nerve = ?10, pct_type = ?11
     WHERE followups.status = 'active'`
  ).bind(email, token, now + SEND_ON_DAY[0] * DAY, now, profile.type, shape, profile.level || "", profile.stage, profile.body, profile.nerve, profile.pct[key]).run();
  return Boolean(res);
}

// A buyer must not get the offer email. The invoice and welcome emails both pass through this Worker,
// so either one stops the series (or blocks it, if they take the audit later).
export async function stopForBuyer(env, email, now = Date.now()) {
  if (!env.DB) return;
  await env.DB.prepare(
    `INSERT INTO followups (email, token, status, step, tries, next_at, created_at) VALUES (?1, ?2, 'bought', 0, 0, 0, ?3)
     ON CONFLICT(email) DO UPDATE SET status = 'bought' WHERE followups.status = 'active' OR followups.status = 'done'`
  ).bind(email, crypto.randomUUID().replace(/-/g, ""), now).run();
}

async function readOffer(now) {
  try {
    const res = await fetch(FOUNDING_URL, { headers: { accept: "application/json" } });
    const d = await res.json();
    const left = Number(d.left);
    if (!res.ok || !Number.isInteger(left) || left < 0 || !d.opensAt) throw new Error("bad founding reply");
    // The email names these exact prices, so they must still be the live ones.
    const want = left > 0 ? [499900, 6900] : [2499900, 29700];
    const live = [d.prices?.reset_in?.amount, d.prices?.reset_intl?.amount];
    return { price: want.every((v, i) => v === live[i]), left, open: now >= Date.parse(`${d.opensAt}T00:00:00+05:30`) };
  } catch (_) {
    return { price: false, left: 0, open: now >= Date.parse("2027-01-01T00:00:00+05:30") };
  }
}

// Hourly timer. ruleFor builds the same stop rule as the result email; send returns true when Brevo accepted it.
export async function runFollowups(env, { ruleFor, send, now = Date.now() }) {
  if (!env.DB || env.FOLLOWUPS !== "on") return { skipped: true };
  const { results = [] } = await env.DB.prepare(
    "SELECT * FROM followups WHERE status = 'active' AND next_at <= ?1 ORDER BY next_at LIMIT ?2"
  ).bind(now, MAX_PER_RUN).all();
  let sent = 0, failed = 0, offer = null;
  for (const row of results) {
    const last = row.step >= SEND_ON_DAY.length - 1;
    // Claim it first, so two overlapping runs can never send the same email twice.
    // The next email keeps its distance from this one, even if this one is late.
    const gap = last ? 0 : (SEND_ON_DAY[row.step + 1] - SEND_ON_DAY[row.step]) * DAY;
    const claim = await env.DB.prepare(
      "UPDATE followups SET step = step + 1, tries = 0, next_at = ?1, status = ?2 WHERE email = ?3 AND step = ?4 AND status = 'active'"
    ).bind(now + gap, last ? "done" : "active", row.email, row.step).run();
    if (!claim.meta || claim.meta.changes !== 1) continue;
    let ok = false;
    try {
      if (last && !offer) offer = await readOffer(now);
      const mail = buildFollowup(row.step, row, { rule: ruleFor(row), offer });
      const unsub = `${API}/unsubscribe?t=${row.token}`;
      const { html, text } = renderFollowup(mail, unsub);
      ok = await send({
        to: row.email, subject: mail.subject, html, text,
        tags: ["followup", `followup-${row.step + 1}`],
        headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
      });
    } catch (err) {
      console.error("followup failed", row.step + 1, String(err && err.message || err));
    }
    if (ok) { sent += 1; continue; }
    failed += 1;
    // Try again next hour. After MAX_TRIES the claim above stands and the series moves on.
    // Never bring back someone who unsubscribed or bought in the meantime.
    if (row.tries + 1 < MAX_TRIES) {
      await env.DB.prepare(
        "UPDATE followups SET step = ?1, tries = ?2, next_at = ?3, status = 'active' WHERE email = ?4 AND status = ?5 AND step = ?6"
      ).bind(row.step, row.tries + 1, now + 60 * 60 * 1000, row.email, last ? "done" : "active", row.step + 1).run();
    }
  }
  if (results.length) console.log("followup run", JSON.stringify({ due: results.length, sent, failed }));
  return { due: results.length, sent, failed };
}

// ---------- unsubscribe ----------

const page = (title, body, status = 200) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Reset Traders</title></head><body style="margin:0;background:#0d0c10;color:#f4f0ea;font:17px/1.6 Inter,Arial,sans-serif;"><main style="max-width:460px;margin:0 auto;padding:18vh 22px;"><h1 style="font:800 28px/1.2 Poppins,Arial,sans-serif;margin:0 0 12px;">${title}</h1>${body}</main></body></html>`, {
  status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" }
});

// GET shows a button, POST does it. Mail scanners open links, so a GET alone must never unsubscribe anyone.
export async function handleUnsubscribe(request, env) {
  const token = new URL(request.url).searchParams.get("t") || "";
  if (!/^[0-9a-f]{32,64}$/.test(token)) return page("That link doesn't work", "<p>Open the unsubscribe link from the email again, or reply to the email and we'll do it for you.</p>", 400);
  if (request.method === "GET") return page("Stop these emails?", `<p>You won't get any more follow-up emails about your audit.</p><form method="post" action="/unsubscribe?t=${token}"><button style="margin-top:8px;padding:14px 24px;border:0;border-radius:10px;background:#9bbcff;color:#0d0c10;font:700 16px/1.2 Poppins,Arial,sans-serif;cursor:pointer;">Unsubscribe</button></form>`);
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (!env.DB) return page("That didn't work", "<p>Reply to the email and we'll do it for you.</p>", 500);
  // Same answer whether or not the token exists, so the page can't be used to check addresses.
  await env.DB.prepare("UPDATE followups SET status = 'unsub' WHERE token = ?1 AND status != 'bought'").bind(token).run();
  return page("You're unsubscribed", "<p>No more follow-up emails. Your audit result still works, and you can retake it whenever you like.</p>");
}
