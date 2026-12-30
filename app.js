import {
  auth,
  clearActiveSession,
  db,
  doc,
  getDoc,
  getUserProfile,
  hasActiveAccess,
  isAdminProfile,
  onSnapshot,
  onAuthStateChanged,
  paths,
  registerActiveSession,
  safeText,
  sendPasswordReset,
  signInWithEmailAndPassword,
  signOut,
  watchSingleSession
} from "./firebase.js?v=20261217a";
import { proceedToRazorpay, startPayment } from "./payment.js?v=20261217a";
import {
  loadPortal,
  nextLesson,
  prevLesson,
  submitDoubt,
  toggleMobDrawer,
  unloadPortal
} from "./portal.js?v=20261217a";
import {
  addLesson,
  addStudent,
  addTestimonial,
  adminTab,
  changeAdminPass,
  deleteLesson,
  deleteTestimonial,
  downloadLeads,
  editLesson,
  exportData,
  handleTestiDrop,
  handleTestiFile,
  loadAdmin,
  previewAdminVideo,
  previewFounderPhoto,
  renderPublicTestimonials,
  saveReply,
  saveSocial,
  toggleStudent,
  toggleTestiMedia,
  unloadAdmin
} from "./admin.js?v=20261217a";

let loginMode = "student";
let sessionUnsubscribe = null;
let currentProfile = null;
let publicSettings = {};
let publicSettingsLoaded = false;
let publicSettingsUnsubscribe = null;

function $(id) {
  return document.getElementById(id);
}

// Your Personal Reset lives at /course/ (same login). Open from this moment for paid seats.
const RESET_OPENS_MS = Date.parse("2027-01-01T00:00:00+05:30");
function hasOpenResetSeat(profile) {
  return ["founding", "standard"].includes(profile?.reset?.status) && (Date.now() >= RESET_OPENS_MS || profile.reset.early === true);
}

function setLoginError(message, ok = false) {
  const err = $("login-err");
  if (!err) return;
  err.style.color = ok ? "var(--green)" : "";
  err.textContent = message || "Invalid credentials. Please try again.";
  err.style.display = message ? "block" : "none";
}

function stopAllPageMedia() {
  document.querySelectorAll("video, audio").forEach((media) => {
    try {
      media.pause();
      media.currentTime = 0;
      media.removeAttribute("src");
      media.querySelectorAll("source").forEach((source) => source.removeAttribute("src"));
      media.load();
    } catch (_) {}
  });

  document.querySelectorAll("#course-portal iframe, #admin-panel iframe").forEach((frame) => {
    frame.src = "about:blank";
  });
}

export function showPage(page) {
  if (page !== "portal") {
    stopAllPageMedia();
    unloadPortal();
  }
  $("main-site")?.classList.toggle("active", page === "main");
  $("course-portal")?.classList.toggle("active", page === "portal");
  $("admin-panel")?.classList.toggle("active", page === "admin");
  if (page === "main") {
    document.body.style.overflow = "";
  }
}

export function openLogin(mode = "student") {
  loginMode = mode;
  $("login-sub").textContent = mode === "admin"
    ? "Admin panel: log in with your admin account"
    : "Student portal: use the email and password from checkout";
  $("login-email").value = auth.currentUser?.email || "";
  $("login-pass").value = "";
  setLoginError("");
  $("login-overlay").classList.add("active");
  setTimeout(() => $("login-email")?.focus(), 50);
}

export function closeLogin() {
  $("login-overlay").classList.remove("active");
}

export async function forgotPassword() {
  const email = $("login-email").value.trim().toLowerCase();
  if (!email) {
    setLoginError("Type your email above first, then press Forgot password.");
    return;
  }
  try {
    await sendPasswordReset(email);
  } catch (error) {
    if (error?.code === "auth/network-request-failed") {
      setLoginError("No connection. Check it and try again.");
      return;
    }
  }
  setLoginError("If that email has an account, a reset link is on its way.", true);
}

export async function doLogin() {
  const email = $("login-email").value.trim().toLowerCase();
  const password = $("login-pass").value;
  if (!email || !password) {
    setLoginError("Enter your email and password.");
    return;
  }
  try {
    setLoginError("");
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const profile = await getUserProfile(credential.user.uid);
    if (loginMode === "admin" && !isAdminProfile(profile)) {
      await signOut(auth);
      setLoginError("This account is not an admin.");
      return;
    }
    if (loginMode === "student" && !hasActiveAccess(profile)) {
      // Once it has opened, send Your Personal Reset students to the course, still logged in.
      if (hasOpenResetSeat(profile)) {
        location.href = "/course/";
        return;
      }
      await signOut(auth);
      // Founding buyers of Your Personal Reset: seat confirmed, the course opens on reset.opensAt.
      const seat = profile?.reset;
      if (seat && ["founding", "standard", "test"].includes(seat.status)) {
        const opens = new Date(seat.opensAt + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
        setLoginError("Your seat for Your Personal Reset is confirmed. The course opens on " + opens + ". Log in here that day; we will email you too.");
        return;
      }
      setLoginError("Course access is not active yet. Access unlocks only after verified payment.");
      return;
    }
    await activateSession(credential.user, profile);
    closeLogin();
    if (loginMode === "admin") {
      showPage("admin");
      loadAdmin(credential.user, profile);
    } else {
      const resetLink = $("portal-reset-link");
      if (resetLink) resetLink.style.display = hasOpenResetSeat(profile) ? "" : "none"; // owns both courses
      showPage("portal");
      loadPortal(credential.user, profile);
    }
  } catch (error) {
    setLoginError(authErrorMessage(error));
  }
}

function authErrorMessage(error) {
  switch (error?.code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Try again, or press Forgot password.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait and try again.";
    case "auth/invalid-email":
      return "That email doesn't look right.";
    case "auth/network-request-failed":
      return "No connection. Check it and try again.";
    default:
      return error?.message || "Login failed. Please try again.";
  }
}

async function activateSession(user, profile) {
  currentProfile = profile;
  if (sessionUnsubscribe) sessionUnsubscribe();
  await registerActiveSession(user);
  sessionUnsubscribe = watchSingleSession(user, async () => {
    if (sessionUnsubscribe) sessionUnsubscribe();
    sessionUnsubscribe = null;
    unloadPortal();
    unloadAdmin();
    await signOut(auth);
    showPage("main");
    alert("You were signed out because this account was opened in another browser or device.");
  });
}

export async function logout() {
  const user = auth.currentUser;
  stopAllPageMedia();
  if (sessionUnsubscribe) sessionUnsubscribe();
  sessionUnsubscribe = null;
  unloadPortal();
  unloadAdmin();
  await clearActiveSession(user);
  await signOut(auth);
  showPage("main");
}

export function openModal(name) {
  $(`modal-${name}`)?.classList.add("active");
}

export function closeModal(name) {
  $(`modal-${name}`)?.classList.remove("active");
}

export function togglePassVis(inputId, buttonId) {
  const input = $(inputId);
  const button = $(buttonId);
  if (!input) return;
  const visible = input.type === "text";
  input.type = visible ? "password" : "text";
  if (button) {
    button.textContent = visible ? "Show" : "Hide";
    return;
  }
  if (button) button.textContent = visible ? "👁" : "🙈";
}

export function toggleFaq(element) {
  const item = element.closest(".faq-item");
  item?.classList.toggle("open");
}

export function toggleMobileNav() {
  const overlay = $("mobile-nav-overlay");
  const button = $("hamburger-btn");
  const isOpen = overlay?.classList.toggle("open");
  button?.classList.toggle("open", Boolean(isOpen));
  document.body.style.overflow = isOpen ? "hidden" : "";
}

export function closeMobileNav() {
  $("mobile-nav-overlay")?.classList.remove("open");
  $("hamburger-btn")?.classList.remove("open");
  document.body.style.overflow = "";
}

export async function playHeroVideo() {
  const thumb = $("hero-thumb");
  const player = $("hero-yt-player");
  if (!thumb || !player) return;
  if (!publicSettingsLoaded) {
    await loadPublicSettingsOnce();
  }
  const videoUrl = publicSettings.introVideoUrl || "";
  thumb.style.display = "none";
  player.style.display = "block";

  if (isYouTubeUrl(videoUrl)) {
    player.innerHTML = `
      <iframe id="hero-iframe" src="${safeText(toYouTubeEmbedUrl(videoUrl))}"
        allow="autoplay; encrypted-media" allowfullscreen
        style="width:100%;height:100%;border:none;border-radius:8px;"></iframe>`;
    return;
  }

  if (videoUrl) {
    player.innerHTML = `
      <video controls autoplay playsinline controlsList="nodownload"
        oncontextmenu="return false"
        style="width:100%;height:100%;border:none;border-radius:8px;background:#000;object-fit:contain;">
        <source src="${safeText(videoUrl)}" type="video/mp4">
      </video>`;
    return;
  }

  player.innerHTML = `
    <div class="video-placeholder">
      <div class="vs">Intro video not set</div>
      <div class="vp">Add a GitHub Release video URL in Admin - Site Settings.</div>
    </div>`;
}

function isYouTubeUrl(url) {
  return /youtu\.?be|youtube-nocookie\.com/.test(String(url || ""));
}

function toYouTubeEmbedUrl(url) {
  const match = String(url).match(/(?:embed\/|v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  const id = match ? match[1] : "";
  return id ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0` : "";
}

async function loadPublicSettingsOnce() {
  try {
    const snapshot = await getDoc(doc(db, paths.site, "public"));
    publicSettings = snapshot.exists() ? snapshot.data() : {};
    publicSettingsLoaded = true;
  } catch (_) {
    publicSettings = {};
    publicSettingsLoaded = true;
  }
}

function watchPublicSettings() {
  if (publicSettingsUnsubscribe) publicSettingsUnsubscribe();
  publicSettingsUnsubscribe = onSnapshot(doc(db, paths.site, "public"), (snapshot) => {
    publicSettings = snapshot.exists() ? snapshot.data() : {};
    publicSettingsLoaded = true;
  }, () => {
    publicSettings = {};
    publicSettingsLoaded = true;
  });
}

export function toggleChat() {
  const bubble = $("rt-chat-bubble");
  const windowEl = $("rt-chat-window");
  const isOpen = windowEl?.classList.toggle("open");
  bubble?.classList.toggle("open", Boolean(isOpen));
  $("rt-chat-badge")?.classList.toggle("hidden", Boolean(isOpen));
  if (isOpen) {
    ensureChatWelcome();
    setTimeout(() => $("chat-input")?.focus(), 50);
  }
}

export function sendQuick(text) {
  const input = $("chat-input");
  if (!input) return;
  input.value = text;
  sendChatMessage();
}

export function sendChatMessage() {
  const input = $("chat-input");
  const body = $("chat-messages");
  const text = input?.value.trim();
  if (!input || !body || !text) return;
  appendChat("user", text);
  input.value = "";
  appendChat("bot", answerChat(text));
  body.scrollTop = body.scrollHeight;
}

function appendChat(type, text) {
  const body = $("chat-messages");
  if (!body) return;
  const row = document.createElement("div");
  row.className = `chat-msg ${type}`;
  const avatar = document.createElement("div");
  avatar.className = "msg-avatar";
  avatar.textContent = type === "bot" ? "RT" : "You";
  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";
  bubble.textContent = text;
  row.append(avatar, bubble);
  body.appendChild(row);
}

function ensureChatWelcome() {
  const body = $("chat-messages");
  if (!body || body.dataset.ready === "true") return;
  body.dataset.ready = "true";
  appendChat("bot", "Hi, I am the Reset Traders assistant. Ask me about the Reset Audit, pricing, prop firms, or portal access.");
}

function answerChat(text) {
  const lower = text.toLowerCase();
  const has = (...words) => words.some((word) => lower.includes(word));

  if (has("audit", "quiz", "test", "hijack", "rusher", "performer", "competitor", "intellectual")) {
    return "The Reset Audit is free: 12 real trading moments, about 3 minutes. You get your hijack type, the fear under it, your body signal, a personal stop rule and a 7-day reset. Take it at resettraders.com/audit.";
  }
  if (has("prop", "ftmo", "challenge", "funded", "drawdown", "evaluation")) {
    return "Yes, prop-firm traders are a core audience. The hijack shows up right at the daily drawdown limit and the evaluation deadline. Start with the free Reset Audit; international pricing is in USD.";
  }
  if (has("course", "courses", "program", "offer", "inside", "videos", "lesson", "lessons")) {
    return "It starts with the free Reset Audit. Next is Your Personal Reset, the psychology video course: founding seats are on sale now and the course opens on 1 January 2027. Elite Mentorship is 1:1 and by application only.";
  }
  if (has("price", "pricing", "cost", "fee", "fees", "elite")) {
    return "The Reset Audit is free. Your Personal Reset has a founding price of ₹4,999 in India or $69 internationally for the first 100 traders, then ₹24,999 / $297. Elite Mentorship is by application: a short form, then a call where you get the full details.";
  }
  if (has("tax", "gst")) {
    return "The final checkout amount is always shown clearly before you pay.";
  }
  if (has("pay", "payment", "razorpay", "upi", "card", "netbanking", "net banking", "wallet")) {
    return "In India, payments go through Razorpay: UPI, cards, net banking or wallets. International pricing is in USD. Course access unlocks only after the payment is verified.";
  }
  if (has("join", "enroll", "buy", "signup", "sign up", "start", "purchase")) {
    return "Start with the free Reset Audit at resettraders.com/audit. Founding seats for Your Personal Reset are on sale on the homepage. For 1:1 work, use Apply for Elite on the homepage.";
  }
  if (has("login", "portal", "access", "password", "account", "firebase")) {
    return "Your student login uses Firebase Authentication. Use the same email and password you created during checkout. If you bought The Trader Reset, your access is unchanged.";
  }
  if (has("market", "markets", "forex", "gold", "xau", "xauusd", "crypto", "bitcoin", "btc", "nifty", "bank nifty", "nas", "nq", "futures", "stock", "stocks")) {
    return "The psychology work applies to any market. It is built for prop-firm and forex traders: challenges, funded accounts and your own capital on forex, gold, indices or futures.";
  }
  if (has("mentor", "mentorship", "omkar", "founder", "coach", "coaching", "1:1", "one to one")) {
    return "Omkar Pardeshi founded Reset Traders. Elite Mentorship is 1:1 and by application only: a short form, then a call. If it is not a fit, we will say so.";
  }
  if (has("beginner", "experienced", "new", "start trading", "capital")) {
    return "The audit works at any level. Beginners learn their pattern before it costs them; experienced traders finally see why a good strategy keeps breaking.";
  }
  if (has("signal", "signals", "tips", "calls")) {
    return "Reset Traders does not sell trading signals. The goal is to teach you how to read markets, manage risk, and make your own decisions.";
  }
  if (has("refund", "refunds", "cancel")) {
    return "Because this is digital course content, refunds are not offered once access is granted. If you are unsure, message Reset Traders before purchasing.";
  }
  if (has("download", "secure", "security", "share", "sharing", "video")) {
    return "Videos are streamed inside the student portal with watermarking and no download button. Logins are personal and should not be shared.";
  }
  if (has("claude", "openai", "ai", "chatbot", "assistant")) {
    return "I am the built-in Reset Traders assistant. I answer from the platform's own course, pricing, access, and payment information without exposing any AI API key in the browser.";
  }
  if (has("contact", "support", "instagram", "telegram", "whatsapp", "help")) {
    return "For personal help, message Reset Traders on Instagram or Telegram. For payment or access issues, include your registered email and phone number.";
  }

  return "I can help with the Reset Audit, the course, Elite, payments, portal access and refunds. Ask me one of those and I will answer directly.";
}

function initRevealAnimations() {
  const items = document.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    items.forEach((item) => item.classList.add("active"));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) entry.target.classList.add("active");
    });
  }, { threshold: 0.12 });
  items.forEach((item) => observer.observe(item));
}

function initKeyboard() {
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMobileNav();
      document.querySelectorAll(".rt-modal-overlay.active").forEach((modal) => modal.classList.remove("active"));
      closeLogin();
    }
    if (event.key === "Enter" && document.activeElement?.id === "login-pass") {
      doLogin();
    }
  });
  $("chat-input")?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendChatMessage();
    }
  });
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    currentProfile = null;
    return;
  }
  currentProfile = await getUserProfile(user.uid);
});

document.addEventListener("DOMContentLoaded", () => {
  initRevealAnimations();
  initKeyboard();
  watchPublicSettings();
  renderPublicTestimonials();
});

// portal.html opens the login box straight away (portal.html#admin for the admin login).
if (document.body?.dataset.page === "portal") {
  openLogin(location.hash === "#admin" ? "admin" : "student");
}

Object.assign(window, {
  addLesson,
  addStudent,
  addTestimonial,
  adminTab,
  changeAdminPass,
  closeLogin,
  closeMobileNav,
  closeModal,
  deleteLesson,
  deleteTestimonial,
  doLogin,
  downloadLeads,
  editLesson,
  exportData,
  forgotPassword,
  handleTestiDrop,
  handleTestiFile,
  logout,
  nextLesson,
  openLogin,
  openModal,
  playHeroVideo,
  previewAdminVideo,
  previewFounderPhoto,
  prevLesson,
  proceedToRazorpay,
  saveReply,
  saveSocial,
  sendChatMessage,
  sendQuick,
  showPage,
  startPayment,
  submitDoubt,
  toggleChat,
  toggleFaq,
  toggleMobDrawer,
  toggleMobileNav,
  togglePassVis,
  toggleStudent,
  toggleTestiMedia
});
