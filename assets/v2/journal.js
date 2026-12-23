// Homepage journal section (wide screens): shows the app screen that matches the step you are reading.
const root = document.querySelector('.jr'), wide = matchMedia('(min-width: 900px)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
if (root) {
  const steps = [...root.querySelectorAll('.jr-steps li')], list = root.querySelector('.jr-steps');
  const pages = [...root.querySelectorAll('.jr-page')], body = root.querySelector('.jr-body'), view = root.querySelector('.jr-view');
  const clamp = v => Math.min(1, Math.max(0, v));
  let queued = false, near = false;
  const draw = () => {
    queued = false;
    if (!wide.matches) return;
    const line = innerHeight * .58, box = list.getBoundingClientRect();
    let now = 0;
    steps.forEach((s, i) => { if (s.getBoundingClientRect().top < line) now = i; });
    const started = steps[0].getBoundingClientRect().top < line;
    steps.forEach((s, i) => { s.classList.toggle('on', i === now); s.classList.toggle('done', started && i <= now); });
    pages.forEach((p, i) => p.classList.toggle('on', i <= now));
    const p = clamp((line - box.top) / box.height);
    list.style.setProperty('--p', p.toFixed(3));
    if (!calm.matches) body.style.setProperty('--turn', (-9 + 15 * p).toFixed(2) + 'deg');
    // The weekly report scrolls down to the money card while its step is read.
    const page = pages.find(p => p.querySelector(".pan")), last = steps[pages.indexOf(page)].getBoundingClientRect();
    const tall = [...page.querySelectorAll('.pan')].find(i => i.offsetHeight);
    if (tall) page.style.setProperty('--pan', (Math.max(0, tall.offsetHeight * .955 - view.clientHeight) * clamp((line - 60 - last.top) / Math.max(80, line - 60 - innerHeight + last.height))).toFixed(1));
  };
  const ask = () => { if (near && !queued) { queued = true; requestAnimationFrame(draw); } };
  new IntersectionObserver(([e]) => { near = e.isIntersecting; ask(); }, { rootMargin: '300px 0px' }).observe(root);
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  pages.forEach(p => p.querySelectorAll('img').forEach(i => i.addEventListener('load', ask)));
}
