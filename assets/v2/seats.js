// Founding seats: the live count on the homepage (price card + the room of 100 chairs).
// The number always comes from the payment Worker, which counts paid orders. If it can't be read,
// no number is shown. The 3D room lives in seats3d.js and only loads where it will run well.
const CFG = window.RT_CHECKOUT || {};
const root = document.getElementById('seats');
const card = document.getElementById('seat-left');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const conn = navigator.connection;
const light = Boolean(conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')))
  || Boolean(navigator.deviceMemory && navigator.deviceMemory < 3);
const POLL_MS = 60000;

let room = null;      // the 3D room, once loaded
let data = null;      // { total, left, prices }
let revealed = false; // the big number has rolled in

/* ---------- Which chairs are taken: a fixed order, so a taken chair stays taken ---------- */
// 10 rows of 10, row 0 at the back. The first seat sits near the front, off centre.
const ORDER = (() => {
  const a = Array.from({ length: 100 }, (_, i) => i);
  let s = 20270101;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 99; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const first = 74;
  a.splice(a.indexOf(first), 1);
  return [first, ...a];
})();

/* ---------- The big number: one rolling reel per digit ---------- */
const odo = root?.querySelector('.odo');
function roll(n) {
  const digits = String(n).split('');
  while (odo.children.length > digits.length) odo.firstElementChild.remove();
  while (odo.children.length < digits.length) {
    const reel = document.createElement('span');
    reel.className = 'reel';
    reel.innerHTML = `<span class="reel-in">${'0123456789'.split('').map((d) => `<span>${d}</span>`).join('')}</span>`;
    odo.prepend(reel);
  }
  void odo.offsetWidth; // new reels start at 0, then roll
  // Each reel is as wide as its digit, so a 1 leaves no gap.
  const em = parseFloat(getComputedStyle(odo).fontSize);
  [...odo.children].forEach((reel, i) => {
    reel.style.setProperty('--d', digits[i]);
    reel.style.width = reel.firstElementChild.children[digits[i]].offsetWidth / em + 'em';
  });
}

/* ---------- Paint ---------- */
const seatWord = (n) => (n === 1 ? 'seat' : 'seats');
function paint(changed) {
  const { total, left } = data;
  const taken = total - left;
  const soldOut = left === 0;

  if (card) {
    card.hidden = soldOut;
    card.querySelector('b').textContent = String(left);
    card.querySelector('.seat-left-of').textContent = `of ${total} founding ${seatWord(total)} left`;
    card.style.setProperty('--left', `${(left / total) * 100}%`);
  }
  if (!root) return;
  root.classList.add('has-count');
  root.classList.toggle('sold-out', soldOut);
  root.querySelector('.seats-first').textContent = taken === 0 ? 'The first seat is still open.'
    : taken === 1 ? 'One seat is taken.' : `${taken} seats are taken.`;
  root.querySelector('.seats-sr').textContent = soldOut ? `All ${total} founding seats are taken`
    : `${left} of ${total} founding seats remaining`;
  root.querySelector('.seats-of').textContent = `/${total}`;
  root.querySelector('.seats-label').textContent = soldOut ? 'All founding seats are taken' : `founding ${seatWord(left)} remaining`;
  if (revealed) roll(left);
  if (changed) root.querySelector('.seats-live').textContent = soldOut ? 'The last founding seat was just taken.'
    : `A seat was just taken. ${left} of ${total} remaining.`;
  flatRoom(taken);
  room?.setTaken(taken, changed);
  room?.resize(); // the words may have changed height
  if (soldOut) standardPrice();
}

// After the 100th seat the Worker charges the standard price, so the page must say so too.
function standardPrice() {
  const p = data.prices || {};
  const show = (plan, sign, locale) => p[plan] && sign + (p[plan].amount / 100).toLocaleString(locale);
  const inr = show('reset_in', '₹', 'en-IN');
  const usd = show('reset_intl', '$', 'en-US');
  document.querySelectorAll('[data-founding-price]').forEach((el) => {
    if (inr) el.querySelector('.only-in').textContent = inr;
    if (usd) el.querySelector('.only-intl').textContent = usd;
  });
  document.querySelectorAll('[data-founding-only]').forEach((el) => { el.hidden = true; });
  document.querySelectorAll('[data-founding-label]').forEach((el) => { el.textContent = el.dataset.foundingLabel; });
}

/* ---------- Flat room: 100 small chairs, for reduced motion, data saver and no WebGL ---------- */
function flatRoom(taken) {
  const box = root.querySelector('.seats-flat');
  if (!root.classList.contains('flat')) return;
  if (!box.childElementCount) {
    box.innerHTML = Array.from({ length: 100 }, () => '<svg viewBox="0 0 20 24" aria-hidden="true"><use href="#seat-chair"/></svg>').join('');
  }
  const set = new Set(ORDER.slice(0, taken));
  [...box.children].forEach((el, i) => el.classList.toggle('is-taken', set.has(i)));
}
function goFlat() {
  if (!root || root.classList.contains('flat')) return;
  root.classList.add('flat');
  if (data) flatRoom(data.total - data.left);
}

/* ---------- Live count ---------- */
let busy = false;
async function refresh(fresh) {
  if (busy || !CFG.worker) return;
  busy = true;
  try {
    const r = await fetch(CFG.worker + '/founding', fresh ? { cache: 'no-store' } : undefined);
    const j = await r.json();
    const total = Number(j.total);
    const left = Number(j.left);
    if (!r.ok || total !== 100 || !Number.isInteger(left) || left < 0 || left > total) throw new Error('bad count');
    if (!data || data.left !== left) {
      const changed = Boolean(data) && left < data.left;
      data = { total, left, prices: j.prices };
      paint(changed);
    }
  } catch (_) { /* keep what is on screen; without a first answer no number is shown */ }
  busy = false;
}

/* ---------- Scroll: where the visitor is in the pinned scene, 0 to 1 ---------- */
function progress() {
  const r = root.getBoundingClientRect();
  const stage = root.firstElementChild.offsetHeight;
  const navH = 64;
  return Math.min(1, Math.max(0, (navH - r.top) / Math.max(1, r.height - stage)));
}
function onScroll() {
  const p = root.classList.contains('flat') ? 1 : progress();
  room?.setProgress(p);
  const on = root.classList.contains('flat') ? root.getBoundingClientRect().top < innerHeight * 0.75 : p > 0.56;
  root.classList.toggle('filling', p > 0.2);
  root.classList.toggle('counting', on);
  if (on && !revealed && data) { revealed = true; roll(data.left); }
}

if (root) {
  if (reduce || light || !('IntersectionObserver' in window)) goFlat();
  let near = false;
  let visible = false;
  const start = () => {
    if (near) return;
    near = true;
    refresh().then(onScroll);
    if (root.classList.contains('flat')) return;
    import('./seats3d.js?v=20261218')
      .then((m) => m.mountRoom({ canvas: root.querySelector('canvas'), stage: root.firstElementChild, order: ORDER }))
      .then((api) => {
        room = api;
        if (data) room.setTaken(data.total - data.left, false);
        onScroll();
        root.classList.add('gl-on');
      })
      .catch((error) => { console.warn('[seats] 3D room unavailable, showing the flat one:', error && error.message ? error.message : error); goFlat(); onScroll(); });
  };
  if ('IntersectionObserver' in window) {
    // Load a little before the price card comes up; poll only while the card or the room is on screen.
    const soon = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { soon.disconnect(); start(); } }, { rootMargin: '120% 0px' });
    soon.observe(document.getElementById('reset'));
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && near) refresh(); })
      .observe(document.getElementById('reset'));
    if (card) new IntersectionObserver(([e], io) => { if (e.isIntersecting) { card.classList.add('seen'); io.disconnect(); } }, { threshold: 0.9 }).observe(card);
  } else { start(); card?.classList.add('seen'); visible = true; }
  addEventListener('scroll', () => { if (near) onScroll(); }, { passive: true });
  addEventListener('resize', () => { if (near) onScroll(); });
  setInterval(() => { if (visible && !document.hidden) refresh(); }, POLL_MS);
  document.addEventListener('visibilitychange', () => { if (visible && !document.hidden) refresh(); });
  // Checkout just closed: a seat may have been bought on this page, so ask for a fresh count.
  document.addEventListener('close', (e) => { if (e.target.classList?.contains('rtc')) refresh(true); }, true);
}
