// Reset Audit -> lead capture.
// Saves {email + profile summary} to Firestore `auditLeads` and asks the audit-lead Worker to send the result email.
// The quiz answers themselves never leave the device.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  addDoc,
  collection,
  getFirestore,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore-lite.js";

// Public web config of the registered "ResetTraders" web app (not a secret; access is controlled by firestore.rules).
const firebaseConfig = {
  apiKey: "AIzaSyBfZqEU-fJrOm0L9A5sFnexs9VUvbgHnQs",
  authDomain: "resettraders-ead44.firebaseapp.com",
  projectId: "resettraders-ead44",
  storageBucket: "resettraders-ead44.firebasestorage.app",
  messagingSenderId: "546098280910",
  appId: "1:546098280910:web:c3aef977ac26198177939f"
};
const WORKER_URL = "https://audit-lead.resettradersofficial.workers.dev/";
const UNLOCK_AFTER_MS = 6000;
const TAKEN_KEY = "rt_audit_taken";

// Cloudflare Turnstile ("Reset Audit" widget): checks the visitor is human before the result email is sent.
// It runs in the background and only shows a box when Cloudflare is unsure.
const TURNSTILE_SITEKEY = "0x4AAAAAAGGh2CBT5c2hECQv";
let turnstileBox = null;
let turnstileValue = "";
const turnstileWaiters = [];
function startTurnstile() {
  const unlock = document.getElementById("unlock");
  if (!unlock || turnstileBox) return;
  turnstileBox = document.createElement("div");
  turnstileBox.style.margin = "10px 0 0";
  unlock.before(turnstileBox);
  window.rtTurnstileReady = () => {
    try {
      window.turnstile.render(turnstileBox, {
        sitekey: TURNSTILE_SITEKEY,
        action: "audit-unlock",
        appearance: "interaction-only",
        callback: (token) => { turnstileValue = token; turnstileWaiters.splice(0).forEach((done) => done(token)); },
        "expired-callback": () => { turnstileValue = ""; },
        "error-callback": () => { turnstileValue = ""; }
      });
    } catch (_) {}
  };
  const script = document.createElement("script");
  script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=rtTurnstileReady";
  script.async = true;
  document.head.appendChild(script);
}
function turnstileToken(waitMs) {
  if (turnstileValue) return Promise.resolve(turnstileValue);
  return new Promise((resolve) => { turnstileWaiters.push(resolve); setTimeout(() => resolve(turnstileValue), waitMs); });
}
function turnstileUsed() {
  turnstileValue = "";
  try { if (window.turnstile && turnstileBox) window.turnstile.reset(turnstileBox); } catch (_) {}
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startTurnstile); else startTurnstile();

const db = getFirestore(initializeApp(firebaseConfig, "audit"));
const params = new URLSearchParams(location.search);
const source = params.get("test") === "1" ? "test" : "audit";
// Where the visitor came from (?ref=dm etc.). Anything outside this list is ignored.
// email = the retake link in a follow-up email, friend = the link people forward.
const ALLOWED_REFS = ["dm", "bio", "story", "reel", "site", "email", "friend"];
// Homepage links carry ref=site-hero, site-nav and so on; they all count as "site".
// The Instagram bio link says ref=igbio: that counts as "bio".
const refParam = String(params.get("ref") || "").trim().toLowerCase().replace(/^site-[a-z]+$/, "site").replace(/^ig-?(bio|story|reel|dm)$/, "$1");
const ref = ALLOWED_REFS.includes(refParam) ? refParam : null;

function takenBefore() {
  try { return localStorage.getItem(TAKEN_KEY) === "1"; } catch (_) { return false; }
}
function markTaken() {
  try { localStorage.setItem(TAKEN_KEY, "1"); } catch (_) {}
}
// The visitor's own email, kept on their device so the offer page can reserve a seat
// without asking again (also after a reload of a saved result link).
const EMAIL_KEY = "rt_audit_email";
function rememberEmail(email) {
  try { localStorage.setItem(EMAIL_KEY, email); } catch (_) {}
}
function knownEmail() {
  try { return localStorage.getItem(EMAIL_KEY) || ""; } catch (_) { return ""; }
}
const EMAIL_RE = /^[^\s@A-Z]+@[^\s@A-Z]+\.[^\s@A-Z]{2,}$/; // same check as the database rule
const TYPES = ["Rusher", "Performer", "Competitor", "Intellectualizer"];

async function saveLead(email, profile, isRetake) {
  await addDoc(collection(db, "auditLeads"), {
    email,
    type: profile.type,
    pct: { R: profile.pct.R, P: profile.pct.P, C: profile.pct.C, I: profile.pct.I },
    body: profile.body,
    nerve: profile.nerve,
    stage: profile.stage,
    rule: String(profile.rule || "").slice(0, 400),
    level: profile.level,
    root: profile.root,
    leads: profile.leads,
    patterns: profile.patterns,
    isRetake,
    source,
    ...(ref ? { ref } : {}),
    createdAt: serverTimestamp()
  });
}

async function sendEmail(email, profile, isRetake) {
  const turnstile = await turnstileToken(5000);
  turnstileUsed();
  const res = await fetch(WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email,
      isRetake,
      ...(ref ? { ref } : {}),
      ...(turnstile ? { turnstile } : {}),
      // The text above the email box says the follow-ups are coming. Test runs (?test=1) are left out.
      followups: source === "audit",
      website: "",
      profile: { type: profile.type, pct: profile.pct, body: profile.body, nerve: profile.nerve, stage: profile.stage, rule: profile.rule, level: profile.level, root: profile.root, leads: profile.leads, patterns: profile.patterns }
    })
  });
  if (!res.ok) throw new Error(`audit-lead ${res.status}`);
}

window.ResetAudit = window.ResetAudit || {};
window.ResetAudit.onEmail = async (rawEmail, profile) => {
  const honeypot = document.getElementById("website");
  if (honeypot && honeypot.value) return true;

  const email = String(rawEmail || "").trim().toLowerCase();
  const isRetake = takenBefore();
  markTaken();
  rememberEmail(email);
  const work = Promise.allSettled([
    saveLead(email, profile, isRetake),
    sendEmail(email, profile, isRetake)
  ]).then((results) => {
    results.forEach((r) => { if (r.status === "rejected") console.warn("[audit]", r.reason); });
  });
  // Never keep the visitor waiting: unlock after 6 s even if the network is slow. The requests keep running.
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, UNLOCK_AFTER_MS))]);
  return true;
};

// Founding-seat reservation from the offer page. product: "reset" (the course) or "journal" (Journal Pro).
// Resolves true when saved; throws when it could not be saved so the page can say so.
window.ResetAudit.knownEmail = knownEmail;
window.ResetAudit.reserve = async ({ product, type, region, email }) => {
  const e = String(email || knownEmail()).trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > 254) throw new Error("email");
  if (!["reset", "journal"].includes(product) || !TYPES.includes(type) || !["in", "intl"].includes(region)) throw new Error("bad input");
  rememberEmail(e);
  const ref = await addDoc(collection(db, "reservations"), { email: e, product, type, region, source, createdAt: serverTimestamp() });
  return ref.id;
};
