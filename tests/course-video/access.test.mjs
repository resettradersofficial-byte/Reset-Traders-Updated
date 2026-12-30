// Who may play which video. Run: node tests/course-video/access.test.mjs
import assert from 'node:assert/strict';
const { default: worker, hasAccess, cleanKey } = await import(new URL('../../workers/course-video/src/index.js', import.meta.url));
const profiles = {
  admin: { role: { stringValue: 'admin' } },
  oldStudent: { role: { stringValue: 'student' }, access: { mapValue: { fields: { active: { booleanValue: true } } } } },
  buyer: { role: { stringValue: 'student' }, access: { mapValue: { fields: { active: { booleanValue: false } } } }, reset: { mapValue: { fields: { status: { stringValue: 'founding' } } } } },
  early: { role: { stringValue: 'student' }, reset: { mapValue: { fields: { status: { stringValue: 'founding' }, early: { booleanValue: true } } } } },
  earlyNoSeat: { role: { stringValue: 'student' }, reset: { mapValue: { fields: { early: { booleanValue: true } } } } },
  testSeat: { role: { stringValue: 'student' }, reset: { mapValue: { fields: { status: { stringValue: 'test' } } } } },
  nobody: { role: { stringValue: 'student' } }
};
globalThis.fetch = async (url) => { const uid = decodeURIComponent(String(url).split('/users/')[1]); return new Response(JSON.stringify({ fields: profiles[uid] })); };
const BEFORE = Date.parse('2026-12-31T18:29:00Z'), AFTER = Date.parse('2026-12-31T18:30:00Z');
const cases = [
  ['admin', 'reset-0.1.mp4', BEFORE, true], ['admin', 'IFVG.mp4', BEFORE, true],
  ['buyer', 'reset-0.1.mp4', BEFORE, false], ['buyer', 'reset-0.1.mp4', AFTER, true], ['buyer', 'IFVG.mp4', AFTER, false],
  ['oldStudent', 'IFVG.mp4', BEFORE, true], ['oldStudent', 'reset-0.1.mp4', AFTER, false],
  ['buyer', 'reset-0.1.vtt', BEFORE, false], ['buyer', 'reset-0.1.vtt', AFTER, true], ['nobody', 'reset-0.1.vtt', AFTER, false],
  ['early', 'reset-0.1.mp4', BEFORE, true], ['early', 'reset-0.1.vtt', BEFORE, true], ['early', 'IFVG.mp4', BEFORE, false], ['earlyNoSeat', 'reset-0.1.mp4', BEFORE, false],
  ['testSeat', 'reset-0.1.mp4', AFTER, false], ['nobody', 'reset-0.1.mp4', AFTER, false], ['nobody', 'IFVG.mp4', AFTER, false]
];
for (const [who, key, now, want] of cases) assert.equal(await hasAccess(who, 'tok', key, now), want, `${who} ${key} ${now === AFTER ? 'after' : 'before'}`);
for (const ok of ['reset-1.1.mp4', 'reset-1.1.vtt', 'reset-audio-pause.mp3']) assert.equal(cleanKey(ok), ok);
for (const bad of ['reset-1.1.html', '../x.vtt', 'a/b.vtt', '']) assert.equal(cleanKey(bad), '');

// A caption link needs a valid signature, is served as text/vtt, and only the course site may read it.
const env = { VIDEO_SIGNING_KEY: 'test', VIDEOS: { get: async () => ({ size: 6, body: 'WEBVTT' }) } };
const exp = String(Math.floor(Date.now() / 1000) + 60), k = await crypto.subtle.importKey('raw', new TextEncoder().encode('test'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
const get = async (key, origin, sig) => { sig ??= Buffer.from(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${key}|${exp}|buyer`))).toString('base64url'); return worker.fetch(new Request(`https://w.test/v/${key}?exp=${exp}&uid=buyer&sig=${sig}`, { headers: { Origin: origin } }), env); };
const site = 'https://www.resettraders.com';
const vtt = await get('reset-0.1.vtt', site);
assert.equal(vtt.status, 200); assert.match(vtt.headers.get('Content-Type'), /^text\/vtt/); assert.equal(vtt.headers.get('Access-Control-Allow-Origin'), site);
assert.equal((await get('reset-0.1.vtt', 'https://evil.test')).headers.get('Access-Control-Allow-Origin'), null);
assert.equal((await get('reset-0.1.mp4', site)).headers.get('Access-Control-Allow-Origin'), null);
assert.equal((await get('reset-0.1.vtt', site, 'wrong')).status, 403);
console.log(cases.length + ' access cases and the caption checks passed');
