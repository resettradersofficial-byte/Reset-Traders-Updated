// Tests for the audit follow-up emails, with a real SQLite database standing in for D1 and a fake Brevo.
// Run: node tests/audit-lead/followups.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
const here = (p) => new URL('../../workers/audit-lead/' + p, import.meta.url);
const mod = await import(here('src/index.js'));
const fu = await import(here('src/followups.js'));
const worker = mod.default;
const DAY = 86400000, HOUR = 3600000;

let sent = [], brevoOk = true, founding = { left: 99, opensAt: '2027-01-01', in: 499900, intl: 6900 }, foundingUp = true, onSend = null;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('api.brevo.com')) {
    if (onSend) await onSend();
    if (!brevoOk) return new Response('{"code":"x"}', { status: 500 });
    sent.push(JSON.parse(init.body)); return new Response('{}', { status: 201 });
  }
  if (u.endsWith('/founding')) {
    if (!foundingUp) throw new Error('down');
    return new Response(JSON.stringify({ total: 100, left: founding.left, opensAt: founding.opensAt, prices: { reset_in: { amount: founding.in }, reset_intl: { amount: founding.intl } } }));
  }
  return new Response('{}', { status: 404 });
};
const realError = console.error, realLog = console.log; let hushed = 0;
const quiet = async (fn) => { hushed++; console.error = console.log = () => {}; try { return await fn(); } finally { if (--hushed === 0) { console.error = realError; console.log = realLog; } } };

function makeEnv() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(here('schema.sql'), 'utf8'));
  const DB = { prepare: (sql) => { let args = []; const named = () => Object.fromEntries(args.map((v, i) => ['?' + (i + 1), v])); const st = db.prepare(sql);
    return { bind(...a) { args = a; return this; }, async run() { const r = st.run(named()); return { meta: { changes: Number(r.changes) } }; }, async all() { return { results: st.all(named()) }; } }; } };
  sent = []; brevoOk = true; foundingUp = true; onSend = null; founding = { left: 99, opensAt: '2027-01-01', in: 499900, intl: 6900 };
  return { DB, BREVO_API_KEY: 'k', INTERNAL_TOKEN: 'secret', FOLLOWUPS: 'on', raw: db };
}
const row = (env, email = 'a@b.co') => env.raw.prepare('SELECT * FROM followups WHERE email = ?').get(email);
const profile = (o = {}) => ({ type: 'Rusher', pct: { R: 50, P: 13, C: 0, I: 0 }, body: 'chest', nerve: 'fight', stage: 'f3', level: 'strong', root: 'Rusher', leads: ['Rusher'], patterns: ['loss'], ...o });
const post = (env, body, { origin = 'https://www.resettraders.com', path = '/', headers = {} } = {}) => worker.fetch(new Request('https://w.example' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...headers }, body: JSON.stringify(body) }), env, {});
const lead = (o = {}) => ({ email: 'A@b.co', profile: profile(), isRetake: false, website: '', followups: true, ...o });
const tick = async (env, now) => { const jobs = []; await quiet(async () => { await worker.scheduled({ scheduledTime: now }, env, { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs); }); };
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok', name); };

await t('a lead from the live page joins once, and the result email still goes out', async () => {
  const env = makeEnv(); assert.equal((await post(env, lead())).status, 202);
  assert.equal(sent.length, 1); assert.match(sent[0].subject, /^Your Reset Audit result/);
  const r = row(env); assert.equal(r.status, 'active'); assert.equal(r.step, 0); assert.equal(r.pct_type, 50); assert.equal(r.shape, 'single');
  assert.ok(Math.abs(r.next_at - Date.now() - 2 * DAY) < 5000);
});
await t('no series for old cached pages, test runs or local previews', async () => {
  const env = makeEnv(); const old = lead(); delete old.followups;
  await post(env, old); await post(env, lead({ followups: false })); await post(env, lead(), { origin: 'http://localhost:8080' });
  assert.equal(sent.length, 3); assert.equal(row(env), undefined);
  assert.equal((await post(env, lead({ followups: 'yes' }))).status, 400);
});
await t('a broken database never blocks the result email', async () => {
  const env = makeEnv(); env.DB = { prepare() { throw new Error('d1 down'); } };
  await quiet(async () => assert.equal((await post(env, lead())).status, 202)); assert.equal(sent.length, 1);
});
await t('4 emails on day 2, 4, 7 and 10, each once, then it ends', async () => {
  const env = makeEnv(); await post(env, lead()); const t0 = row(env).created_at; sent = [];
  const days = []; for (let h = 0; h <= 24 * 20; h++) { const before = sent.length; await tick(env, t0 + h * HOUR + 1); if (sent.length > before) days.push(h / 24); }
  assert.deepEqual(days, [2, 4, 7, 10]); assert.equal(sent.length, 4); assert.equal(row(env).status, 'done');
  assert.deepEqual(sent.map((m) => m.tags[1]), ['followup-1', 'followup-2', 'followup-3', 'followup-4']);
  await post(env, lead()); assert.equal(row(env).status, 'done');
});
await t('a retake refreshes the result but not the schedule', async () => {
  const env = makeEnv(); await post(env, lead()); const at = row(env).next_at;
  await post(env, lead({ isRetake: true, profile: profile({ type: 'Competitor', pct: { R: 0, P: 0, C: 38, I: 0 }, leads: ['Competitor'] }) }));
  assert.equal(row(env).type, 'Competitor'); assert.equal(row(env).pct_type, 38); assert.equal(row(env).next_at, at);
});
await t('unsubscribe: opening the link changes nothing, pressing the button stops it for good', async () => {
  const env = makeEnv(); await post(env, lead()); await tick(env, Date.now() + 2 * DAY + HOUR);
  const mail = sent.at(-1); const url = mail.headers['List-Unsubscribe'].slice(1, -1);
  assert.equal(mail.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click'); assert.ok(mail.htmlContent.includes(url) && mail.textContent.includes(url));
  const g = await worker.fetch(new Request(url), env, {}); assert.equal(g.status, 200); assert.equal(row(env).status, 'active');
  const p = await worker.fetch(new Request(url, { method: 'POST', body: 'List-Unsubscribe=One-Click' }), env, {}); assert.equal(p.status, 200); assert.equal(row(env).status, 'unsub');
  const c = sent.length; await tick(env, Date.now() + 40 * DAY); assert.equal(sent.length, c);
  await post(env, lead()); assert.equal(row(env).status, 'unsub');
  for (const bad of ['', 'x', "1' OR 1=1", '<script>']) { const r = await worker.fetch(new Request('https://w.example/unsubscribe?t=' + encodeURIComponent(bad), { method: 'POST' }), env, {}); assert.equal(r.status, 400); assert.ok(!(await r.text()).includes('<script>')); }
});
await t('buying stops the series, also when the audit comes after the purchase', async () => {
  const env = makeEnv(); await post(env, lead());
  const send = (o) => post(env, { to: 'a@b.co', subject: 'Your Reset Traders invoice RT-1', html: 'x', tags: ['invoice'], ...o }, { path: '/internal/send', headers: { 'x-internal-token': 'secret' } });
  await send({ subject: '[TEST] Your Reset Traders invoice TEST-1' }); assert.equal(row(env).status, 'active');
  await send({}); assert.equal(row(env).status, 'bought');
  await send({ to: 'new@b.co', tags: ['welcome'], subject: 'Your Personal Reset is open' }); await post(env, lead({ email: 'new@b.co' })); assert.equal(row(env, 'new@b.co').status, 'bought');
  const c = sent.length; await tick(env, Date.now() + 40 * DAY); assert.equal(sent.length, c);
});
await t('a failed send is tried 3 times an hour apart, then skipped', async () => {
  const env = makeEnv(); await post(env, lead()); const at = row(env).next_at; brevoOk = false;
  await tick(env, at); assert.equal(row(env).step, 0); assert.equal(row(env).tries, 1); assert.equal(row(env).next_at, at + HOUR);
  await tick(env, at + HOUR); assert.equal(row(env).tries, 2);
  await tick(env, at + 2 * HOUR); assert.equal(row(env).step, 1); assert.equal(row(env).tries, 0); assert.equal(row(env).next_at, at + 2 * HOUR + 2 * DAY);
});
await t('unsubscribing while a send is failing is respected', async () => {
  const env = makeEnv(); await post(env, lead()); brevoOk = false; onSend = async () => { env.raw.exec("UPDATE followups SET status = 'unsub'"); };
  await tick(env, row(env).next_at); assert.equal(row(env).status, 'unsub');
});
await t('overlapping runs never send twice, and one run sends at most 6', async () => {
  const env = makeEnv(); for (let i = 0; i < 9; i++) await post(env, lead({ email: `u${i}@b.co` })); sent = [];
  const now = Date.now() + 2 * DAY + HOUR; await Promise.all([tick(env, now), tick(env, now)]);
  assert.equal(new Set(sent.map((m) => m.to[0].email)).size, sent.length); assert.ok(sent.length >= 6);
  await tick(env, now + HOUR); assert.equal(sent.length, 9);
});
await t('the pause switch sends nothing', async () => {
  const env = makeEnv(); await post(env, lead()); sent = []; env.FOLLOWUPS = 'off'; await tick(env, Date.now() + 5 * DAY); assert.equal(sent.length, 0); assert.equal(row(env).step, 0);
});

// The offer email must never state a wrong price, seat count or opening date.
const offerMail = async (now, change) => { const env = makeEnv(); await post(env, lead()); env.raw.exec('UPDATE followups SET step = 3, next_at = 1'); change?.(); sent = []; await tick(env, now); return sent[0].textContent; };
const dec = Date.parse('2026-12-28T10:00:00+05:30'), jan = Date.parse('2027-01-03T10:00:00+05:30');
await t('offer email: before opening, after opening, sold out, and when the price cannot be read', async () => {
  let m = await offerMail(dec); assert.match(m, /opens on 1 January 2027/); assert.match(m, /₹4,999 in India and \$69/); assert.match(m, /99 of the 100 are left/); assert.match(m, /full refund/); assert.match(m, /failed three or more/);
  m = await offerMail(jan); assert.match(m, /open now/); assert.doesNotMatch(m, /full refund|opens on/); assert.match(m, /Sales are final/);
  m = await offerMail(jan, () => { founding = { ...founding, left: 1 }; }); assert.match(m, /1 of the 100 is left/);
  m = await offerMail(jan, () => { founding = { ...founding, left: 0, in: 2499900, intl: 29700 }; }); assert.match(m, /costs ₹24,999 in India and \$297/); assert.doesNotMatch(m, /₹4,999|\$69|first 100|are left/);
  for (const c of [() => { foundingUp = false; }, () => { founding = { ...founding, in: 599900 }; }]) { m = await offerMail(jan, c); assert.doesNotMatch(m, /₹|\$/); assert.match(m, /price is on the page/); }
});
await t('every hijack, result shape, stage and email reads cleanly', async () => {
  let count = 0;
  for (const type of ['Rusher', 'Performer', 'Competitor', 'Intellectualizer']) for (const shape of ['single', 'blend', 'split', 'steady']) for (const stage of ['first', 'f12', 'f3', 'funded', 'steady']) for (const body of ['jaw', 'chest', 'stomach', 'neck', 'none']) for (const nerve of ['fight', 'flight', 'freeze', 'fawn']) for (let step = 0; step < 4; step++) {
    const p = { type, shape, level: shape === 'steady' ? 'steady' : 'strong', stage, body, nerve, pct_type: 38 };
    const mail = fu.buildFollowup(step, p, { rule: mod.stopRule(p), offer: { price: true, left: 99, open: false } });
    const { html, text } = fu.renderFollowup(mail, 'https://x.example/unsubscribe?t=abc');
    assert.ok(mail.subject.length <= 40, mail.subject); assert.doesNotMatch(text + html, /undefined|null|NaN|\[object|—/); assert.match(text, /Unsubscribe: https/); assert.match(text, /not financial advice/); count++;
  }
  assert.equal(count, 4 * 4 * 5 * 5 * 4 * 4);
});
console.log(`${n} passed`);
