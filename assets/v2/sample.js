// Free lesson: a 1-minute cut of lesson 4.5, then the pitch and the offer. The videos say the founding
// prices, so both must be swapped the day the 100 founding seats sell out.
// Used on the homepage (#sample) and in the audit offer. Each [data-sample-box] holds one
// <video data-sample> and, for India, English / Hinglish buttons.
// India starts in Hinglish, everywhere else in English. A visitor's own pick always wins.
// Nothing downloads until play (preload="none"). Plays, halfway and full watches go to analytics.
const BASE = "/assets/sample/free-lesson";
const LANG = {
  en: { src: `${BASE}-en.mp4`, vtt: `${BASE}-en.vtt`, label: "English", srclang: "en" },
  hi: { src: `${BASE}-hi.mp4`, vtt: `${BASE}-hi.vtt`, label: "Hinglish", srclang: "hi" }
};

function send(name, video) {
  try { window.gtag?.("event", name, { lesson: "free-4.5", lang: video.dataset.lang || "en", page: location.pathname }); } catch (_) {}
}

// Homepage: <html data-region>. Audit: the offer's region button. Both are "in" or "intl".
function region() {
  return document.documentElement.dataset.region || document.getElementById("offer-region")?.dataset.region || "";
}

// The HTML has no video source: it is set here, once the region is known, so the page never
// starts a download for a language the visitor won't watch. Setting src with preload="none" fetches nothing.
function setLang(box, video, lang) {
  const l = LANG[lang] || LANG.en;
  if (video.dataset.lang === lang && video.getAttribute("src") === l.src) return;
  const playing = !video.paused;
  video.dataset.lang = lang;
  const track = document.createElement("track");
  Object.assign(track, { kind: "captions", src: l.vtt, srclang: l.srclang, label: l.label });
  const old = video.querySelector("track");
  old ? old.replaceWith(track) : video.append(track);
  video.src = l.src;
  box.querySelectorAll("[data-sample-lang]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.sampleLang === lang)));
  if (playing) video.play().catch(() => {});
}

function applyRegion(box, video) {
  if (box.dataset.picked) return;
  setLang(box, video, region() === "in" ? "hi" : "en");
}

export function initSample(root = document) {
  root.querySelectorAll("[data-sample-box]").forEach(box => {
    if (box.dataset.ready) return;
    box.dataset.ready = "1";
    const video = box.querySelector("video[data-sample]");
    if (!video) return;
    applyRegion(box, video);
    box.querySelectorAll("[data-sample-lang]").forEach(b => b.addEventListener("click", () => { box.dataset.picked = "1"; setLang(box, video, b.dataset.sampleLang); }));
    const seen = new Set();
    const once = (name) => { const k = name + video.dataset.lang; if (!seen.has(k)) { seen.add(k); send(name, video); } };
    video.addEventListener("play", () => once("sample_play"));
    video.addEventListener("timeupdate", () => { if (video.duration && video.currentTime / video.duration >= 0.5) once("sample_half"); });
    video.addEventListener("ended", () => once("sample_complete"));
    // Only one free video plays at a time.
    video.addEventListener("play", () => document.querySelectorAll("video[data-sample]").forEach(v => { if (v !== video) v.pause(); }));
    // The region can change after load (price switch, audit offer), so follow it until the visitor picks.
    const watch = [document.documentElement, document.getElementById("offer-region")].filter(Boolean);
    const mo = new MutationObserver(() => { if (video.paused) applyRegion(box, video); });
    watch.forEach(el => mo.observe(el, { attributes: true, attributeFilter: ["data-region"] }));
  });
}

initSample();
