// Tests for the opening-day welcome email with a fake Firestore, Google login and mailer. Sends nothing.
// Run: node tests/payments/welcome.test.mjs
import { webcrypto } from 'node:crypto';
const { default: worker, sendWelcomes } = await import(new URL('../../workers/payments/src/index.js', import.meta.url));
const { buildWelcome, firstName } = await import(new URL('../../workers/payments/src/welcome-email.js', import.meta.url));
const db = new Map(); let requests = 0, queryDown = false; const mails = []; let mailOk = () => true;
const toF = (v) => v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'string' ? { stringValue: v } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toF(x)])) } };
const fromF = (f) => 'integerValue' in f ? Number(f.integerValue) : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields).map(([k, x]) => [k, fromF(x)])) : Object.values(f)[0];
const fields = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, toF(v)])), parse = (b) => Object.fromEntries(Object.entries(JSON.parse(b).fields).map(([k, v]) => [k, fromF(v)]));
globalThis.fetch = async (url, init = {}) => {
  requests++; const u = String(url);
  if (u.includes('oauth2.googleapis.com')) return new Response(JSON.stringify({ access_token: 'g', expires_in: 3600 }));
  if (u.endsWith('documents:runQuery')) {
    if (queryDown) return new Response('[{"error":{"message":"down"}}]', { status: 503 });
    const q = JSON.parse(init.body).structuredQuery, col = q.from[0].collectionId + '/', f = q.where?.fieldFilter;
    const get = (d, p) => p.split('.').reduce((o, k) => o?.[k], d), want = f && f.value.arrayValue.values.map(fromF);
    const rows = [...db].filter(([k, d]) => k.startsWith(col) && (!f || want.includes(get(d, f.field.fieldPath))));
    return new Response(JSON.stringify(rows.length ? rows.map(([k, d]) => ({ document: { name: 'projects/p/databases/(default)/documents/' + k, fields: fields(d) } })) : [{ readTime: 'x' }]));
  }
  const p = decodeURIComponent(u.split('/documents/')[1].split('?')[0]);
  if (init.method === 'POST') { const key = p + '/' + decodeURIComponent(u.split('documentId=')[1]); if (db.has(key)) return new Response('{}', { status: 409 }); db.set(key, parse(init.body)); return new Response('{}'); }
  if (init.method === 'PATCH') { db.set(p, { ...(db.get(p) || {}), ...parse(init.body) }); return new Response('{}'); }
  throw new Error('unexpected ' + u);
};
const kp = await webcrypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const env = { INTERNAL_TOKEN: 'tok', FIREBASE_PROJECT_ID: 'p', FIREBASE_WEB_API_KEY: 'k', FIREBASE_CLIENT_EMAIL: 'e', FIREBASE_PRIVATE_KEY: `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await webcrypto.subtle.exportKey('pkcs8', kp.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`,
  MAILER: { fetch: async (url, init) => { requests++; const m = JSON.parse(init.body); if (!mailOk(m)) return new Response('{}', { status: 502 }); mails.push({ ...m, url, token: init.headers['x-internal-token'] }); return new Response('{"ok":true}'); } } };
const T = Date.parse('2027-01-01T09:00:00+05:30'), MIN = 60000, out = [], ok = (n, c, x = '') => out.push(`${c ? 'PASS' : 'FAIL'} ${n}${x !== '' ? ' (' + x + ')' : ''}`);
const reset = () => { db.clear(); mails.length = 0; requests = 0; mailOk = () => true; }, seat = (id, status = 'founding', name = 'Rahul Sharma', email = id + '@example.com') => db.set('users/' + id, { name, email, role: 'student', reset: { status } });

seat('a'); let r = await sendWelcomes(env, T - 1);
ok('nothing before 9:00 am India time, not even a database read', r.skipped && !mails.length && requests === 0);
reset(); seat('a'); seat('b', 'standard', 'Priya'); seat('c', 'test'); db.set('users/d', { name: 'No Seat', email: 'd@example.com' }); seat('e', 'refunded'); seat('f', 'founding', 'X', '');
r = await sendWelcomes(env, T);
ok('only founding and standard seats get it', mails.map((m) => m.to).sort().join() === 'a@example.com,b@example.com', JSON.stringify(r));
ok('right subject, sender token and name', mails[0].subject === 'Your Personal Reset is open' && mails[0].token === 'tok' && mails[0].html.includes('Hi Rahul,') && mails[0].url.endsWith('/internal/send'));
await sendWelcomes(env, T + 15 * MIN); await sendWelcomes(env, T + 999 * MIN);
ok('never twice', mails.length === 2);
seat('late'); await sendWelcomes(env, T + 1000 * MIN);
ok('a later buyer gets it on the next run', mails.length === 3 && mails[2].to === 'late@example.com');
reset(); seat('a'); await Promise.all([sendWelcomes(env, T), sendWelcomes(env, T)]);
ok('two runs at once still send one', mails.length === 1);
reset(); seat('a'); seat('b'); mailOk = (m) => m.to !== 'a@example.com'; r = await sendWelcomes(env, T);
ok('one failure does not stop the others', r.sent === 1 && r.failed === 1 && db.get('welcomeEmails/a').status === 'failed');
mailOk = () => true; await sendWelcomes(env, T + 15 * MIN);
ok('a failed one is tried again and arrives once', mails.filter((m) => m.to === 'a@example.com').length === 1 && db.get('welcomeEmails/a').status === 'sent' && db.get('welcomeEmails/a').tries === 2);
reset(); seat('a'); let tries = 0; mailOk = () => { tries++; return false; }; for (let i = 0; i < 9; i++) await sendWelcomes(env, T + i * 60 * MIN);
ok('gives up after 5 tries', tries === 5, tries);
reset(); seat('a'); db.set('welcomeEmails/a', { status: 'sending', tries: 1, updatedAt: new Date(T).toISOString() }); await sendWelcomes(env, T + 15 * MIN); const early = mails.length; await sendWelcomes(env, T + 45 * MIN);
ok('a run that stopped halfway is picked up later', early === 0 && mails.length === 1);
reset(); for (let i = 0; i < 100; i++) seat('u' + i); let most = 0, runs = 0; while (mails.length < 100 && runs < 30) { requests = 0; await sendWelcomes(env, T + runs++ * 15 * MIN); most = Math.max(most, requests); }
ok('100 buyers: everyone once, under 50 requests a run', new Set(mails.map((m) => m.to)).size === 100 && mails.length === 100 && most < 50, `${runs} runs, at most ${most} requests`);
reset(); seat('a'); queryDown = true; let waited; await worker.scheduled({ scheduledTime: T }, env, { waitUntil: (p) => { waited = p; } }); await waited; queryDown = false;
ok('database down: nothing sent, no crash', !mails.length); await worker.scheduled({ scheduledTime: T }, env, { waitUntil: (p) => { waited = p; } }); await waited; ok('the timer itself sends', mails.length === 1);
ok('names are safe', firstName('rahul sharma') === 'Rahul' && firstName('a@b.com') === '' && firstName('') === '' && buildWelcome({ name: '' }).html.includes('>Hi,<') && !buildWelcome({ name: '<b>x' }).html.includes('Hi <b>x'));
console.log(out.join('\n')); const bad = out.filter((l) => l.startsWith('FAIL')).length; console.log(bad ? `${bad} FAILED` : `all ${out.length} passed`); process.exit(bad ? 1 : 0);
