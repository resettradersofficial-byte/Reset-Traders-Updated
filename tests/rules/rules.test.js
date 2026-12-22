// Firestore rules tests. Run from repo root:
//   npx firebase-tools emulators:exec --only firestore --project demo-resettraders "npm --prefix tests/rules test"
// The test bodies mirror the exact reads/writes made by firebase.js, payment.js, portal.js and admin.js.
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from "@firebase/rules-unit-testing";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query,
  serverTimestamp, setDoc, Timestamp, updateDoc, where
} from "firebase/firestore";

const RULES = readFileSync(new URL(process.env.RULES_FILE || "../../firestore.rules", import.meta.url), "utf8");
let env;

const ADMIN = { uid: "admin1", email: "resettradersofficial@gmail.com" };
const ACTIVE = { uid: "stu_active", email: "active@example.com" };
const INACTIVE = { uid: "stu_inactive", email: "inactive@example.com" };
const EXPIRED = { uid: "stu_expired", email: "expired@example.com" };
const NEWBIE = { uid: "stu_new", email: "new@example.com" };

const as = (u) => env.authenticatedContext(u.uid, { email: u.email }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const lead = (over = {}) => ({
  email: "lead@example.com", type: "Rusher", pct: { R: 50, P: 20, C: 20, I: 10 },
  body: "chest", nerve: "fight", stage: "f12",
  rule: "When my chest tightens after a loss, I set a 10-minute timer.", isRetake: false,
  source: "test", createdAt: serverTimestamp(), ...over
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-resettraders",
    firestore: { rules: RULES, host: "127.0.0.1", port: 8085 }
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "users", ADMIN.uid), { uid: ADMIN.uid, email: ADMIN.email, role: "admin", name: "Admin" });
    await setDoc(doc(db, "users", ACTIVE.uid), { uid: ACTIVE.uid, email: ACTIVE.email, role: "student", plan: "course",
      access: { active: true, source: "razorpay_webhook", grantedAt: Timestamp.now() }, createdAt: Timestamp.now() });
    await setDoc(doc(db, "users", INACTIVE.uid), { uid: INACTIVE.uid, email: INACTIVE.email, role: "student",
      access: { active: false, source: "checkout_started" }, createdAt: Timestamp.now() });
    await setDoc(doc(db, "users", EXPIRED.uid), { uid: EXPIRED.uid, email: EXPIRED.email, role: "student",
      access: { active: true, source: "razorpay_webhook", expiresAt: Timestamp.fromMillis(Date.now() - 86400000) } });
    await setDoc(doc(db, "lessons", "l1"), { title: "Lesson 1", order: 1, active: true });
    await setDoc(doc(db, "orders", "o1"), { uid: ACTIVE.uid, amount: 1699900 });
    await setDoc(doc(db, "payments", "p1"), { uid: ACTIVE.uid, status: "paid" });
    await setDoc(doc(db, "site", "public"), { introVideoUrl: "" });
    await setDoc(doc(db, "site", "private"), { note: "x" });
    await setDoc(doc(db, "doubts", "d1"), { uid: ACTIVE.uid, lessonId: "l1", text: "q?" });
    await setDoc(doc(db, "doubts", "d2"), { uid: "someone_else", lessonId: "l1", text: "other q" });
  });
});

// Same shape as firebase.js createInactiveStudentProfile()
async function checkoutProfileWrite(db, user, existing) {
  const base = { uid: user.uid, email: user.email, name: "Test Buyer",
    role: existing?.role === "admin" ? "admin" : "student", updatedAt: serverTimestamp() };
  if ((!existing || existing.access?.active !== true) && existing?.role !== "admin") {
    base.access = { active: false, source: "checkout_started" };
  }
  return setDoc(doc(db, "users", user.uid),
    existing ? { ...base, createdAt: existing.createdAt || serverTimestamp() } : { ...base, createdAt: serverTimestamp() },
    { merge: true });
}

describe("payment flow (checkout account)", () => {
  test("new buyer can create own inactive profile", async () => {
    await assertSucceeds(checkoutProfileWrite(as(NEWBIE), NEWBIE, null));
  });
  test("existing inactive buyer can re-run checkout", async () => {
    const db = as(INACTIVE);
    const existing = (await getDoc(doc(db, "users", INACTIVE.uid))).data();
    await assertSucceeds(checkoutProfileWrite(db, INACTIVE, existing));
  });
  test("existing active student re-running checkout keeps access", async () => {
    const db = as(ACTIVE);
    const existing = (await getDoc(doc(db, "users", ACTIVE.uid))).data();
    await assertSucceeds(checkoutProfileWrite(db, ACTIVE, existing));
  });
  test("admin re-running checkout keeps admin role", async () => {
    const db = as(ADMIN);
    const existing = (await getDoc(doc(db, "users", ADMIN.uid))).data();
    await assertSucceeds(checkoutProfileWrite(db, ADMIN, existing));
  });
  test("new buyer cannot create profile with access.active = true", async () => {
    await assertFails(setDoc(doc(as(NEWBIE), "users", NEWBIE.uid), { uid: NEWBIE.uid, email: NEWBIE.email, role: "student", access: { active: true } }));
  });
  test("new buyer cannot create profile with role admin", async () => {
    await assertFails(setDoc(doc(as(NEWBIE), "users", NEWBIE.uid), { uid: NEWBIE.uid, email: NEWBIE.email, role: "admin", access: { active: false, source: "checkout_started" } }));
  });
  test("new buyer cannot create profile for another uid", async () => {
    await assertFails(checkoutProfileWrite(as(NEWBIE), { ...NEWBIE, uid: "victim" }, null));
  });
  test("inactive student cannot set own access.active", async () => {
    await assertFails(updateDoc(doc(as(INACTIVE), "users", INACTIVE.uid), { "access.active": true }));
  });
  test("inactive student cannot replace access map", async () => {
    await assertFails(setDoc(doc(as(INACTIVE), "users", INACTIVE.uid), { access: { active: true, source: "razorpay_webhook" } }, { merge: true }));
  });
  test("expired student cannot extend own expiry", async () => {
    await assertFails(updateDoc(doc(as(EXPIRED), "users", EXPIRED.uid), { "access.expiresAt": Timestamp.fromMillis(Date.now() + 1e10) }));
  });
  test("expired student cannot remove own expiry", async () => {
    // updateDoc replaces the whole access map (a merge would keep the old expiresAt)
    await assertFails(updateDoc(doc(as(EXPIRED), "users", EXPIRED.uid), { access: { active: true, source: "razorpay_webhook" } }));
    await assertFails(updateDoc(doc(as(EXPIRED), "users", EXPIRED.uid), { "access.expiresAt": null }));
  });
  test("student cannot make self admin", async () => {
    await assertFails(updateDoc(doc(as(ACTIVE), "users", ACTIVE.uid), { role: "admin" }));
  });
  test("student cannot change own plan", async () => {
    await assertFails(updateDoc(doc(as(INACTIVE), "users", INACTIVE.uid), { plan: "mentorship" }));
  });
  test("student cannot add new fields such as Pro flags (live-rules hole)", async () => {
    await assertFails(updateDoc(doc(as(INACTIVE), "users", INACTIVE.uid), { journalPro: true }));
    await assertFails(setDoc(doc(as(ACTIVE), "users", ACTIVE.uid), { proUntil: Timestamp.fromMillis(Date.now() + 1e10) }, { merge: true }));
  });
  test("new buyer cannot pre-seed extra access fields", async () => {
    await assertFails(setDoc(doc(as(NEWBIE), "users", NEWBIE.uid), { uid: NEWBIE.uid, email: NEWBIE.email, role: "student", access: { active: false, source: "checkout_started", expiresAt: Timestamp.fromMillis(Date.now() + 1e12) } }));
  });
  test("admin-revoked student can restart checkout (access stays inactive)", async () => {
    const REVOKED = { uid: "stu_revoked", email: "revoked@example.com" };
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "users", REVOKED.uid), { uid: REVOKED.uid, email: REVOKED.email, role: "student", plan: "course",
        access: { active: false, source: "razorpay_webhook", plan: "course", grantedAt: Timestamp.now() }, createdAt: Timestamp.now() });
    });
    const db = as(REVOKED);
    const existing = (await getDoc(doc(db, "users", REVOKED.uid))).data();
    await assertSucceeds(checkoutProfileWrite(db, REVOKED, existing));
    await assertFails(updateDoc(doc(db, "users", REVOKED.uid), { "access.active": true }));
  });
  test("active student cannot downgrade-reset then regain (reset to inactive blocked while live)", async () => {
    await assertFails(setDoc(doc(as(ACTIVE), "users", ACTIVE.uid), { access: { active: false, source: "checkout_started" } }, { merge: true }));
  });
  test("student cannot delete own profile", async () => {
    await assertFails(deleteDoc(doc(as(INACTIVE), "users", INACTIVE.uid)));
  });
  test("student can read own profile", async () => {
    await assertSucceeds(getDoc(doc(as(INACTIVE), "users", INACTIVE.uid)));
  });
  test("student cannot read another user's profile", async () => {
    await assertFails(getDoc(doc(as(INACTIVE), "users", ACTIVE.uid)));
  });
  test("student cannot list users", async () => {
    await assertFails(getDocs(collection(as(ACTIVE), "users")));
  });
  test("anonymous cannot read users", async () => {
    await assertFails(getDoc(doc(anon(), "users", ACTIVE.uid)));
  });
  test("students cannot read or write orders/payments", async () => {
    const db = as(ACTIVE);
    await assertFails(getDoc(doc(db, "orders", "o1")));
    await assertFails(getDoc(doc(db, "payments", "p1")));
    await assertFails(getDocs(collection(db, "orders")));
    await assertFails(setDoc(doc(db, "orders", "o2"), { uid: ACTIVE.uid }));
    await assertFails(setDoc(doc(db, "payments", "p2"), { uid: ACTIVE.uid, status: "paid" }));
  });
  test("anonymous cannot read orders/payments", async () => {
    await assertFails(getDocs(collection(anon(), "payments")));
  });
});

describe("single-device sessions", () => {
  test("user can register and clear own session", async () => {
    const db = as(ACTIVE);
    await assertSucceeds(setDoc(doc(db, "sessions", ACTIVE.uid), { uid: ACTIVE.uid, sessionId: "abc", email: ACTIVE.email, userAgent: "UA", updatedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(getDoc(doc(db, "sessions", ACTIVE.uid)));
    await assertSucceeds(updateDoc(doc(db, "sessions", ACTIVE.uid), { signedOutAt: serverTimestamp() }));
  });
  test("user cannot overwrite another user's session", async () => {
    await assertFails(setDoc(doc(as(INACTIVE), "sessions", ACTIVE.uid), { uid: ACTIVE.uid, sessionId: "kick" }));
  });
});

describe("student portal", () => {
  test("active student can list lessons in order", async () => {
    await assertSucceeds(getDocs(query(collection(as(ACTIVE), "lessons"), orderBy("order", "asc"))));
  });
  test("inactive, expired and anonymous users cannot read lessons", async () => {
    await assertFails(getDocs(collection(as(INACTIVE), "lessons")));
    await assertFails(getDocs(collection(as(EXPIRED), "lessons")));
    await assertFails(getDocs(collection(anon(), "lessons")));
  });
  test("student cannot write lessons", async () => {
    await assertFails(setDoc(doc(as(ACTIVE), "lessons", "l2"), { title: "x" }));
  });
  test("active student can save own progress", async () => {
    const db = as(ACTIVE);
    await assertSucceeds(setDoc(doc(db, "users", ACTIVE.uid, "progress", "l1"), { lessonId: "l1", completed: true, completedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(getDocs(collection(db, "users", ACTIVE.uid, "progress")));
  });
  test("student cannot write another student's progress", async () => {
    await assertFails(setDoc(doc(as(ACTIVE), "users", INACTIVE.uid, "progress", "l1"), { lessonId: "l1", completed: true }));
  });
  test("active student can post a doubt and query own doubts", async () => {
    const db = as(ACTIVE);
    await assertSucceeds(addDoc(collection(db, "doubts"), { uid: ACTIVE.uid, studentEmail: ACTIVE.email, studentName: "A", lessonId: "l1", lessonTitle: "Lesson 1", text: "Why?", createdAt: serverTimestamp() }));
    await assertSucceeds(getDocs(query(collection(db, "doubts"), where("uid", "==", ACTIVE.uid), where("lessonId", "==", "l1"))));
  });
  test("student cannot post a doubt as someone else, or read others' doubts", async () => {
    const db = as(ACTIVE);
    await assertFails(addDoc(collection(db, "doubts"), { uid: "someone_else", studentEmail: "x", studentName: "x", lessonId: "l1", lessonTitle: "", text: "x", createdAt: serverTimestamp() }));
    await assertFails(getDoc(doc(db, "doubts", "d2")));
    await assertFails(getDocs(collection(db, "doubts")));
  });
  test("student cannot write a mentor reply", async () => {
    await assertFails(updateDoc(doc(as(ACTIVE), "doubts", "d1"), { reply: "fake mentor reply" }));
  });
  test("inactive student cannot post doubts", async () => {
    await assertFails(addDoc(collection(as(INACTIVE), "doubts"), { uid: INACTIVE.uid, studentEmail: "", studentName: "", lessonId: "l1", lessonTitle: "", text: "x", createdAt: serverTimestamp() }));
  });
  test("doubts are size-limited and server-timestamped", async () => {
    const db = as(ACTIVE);
    const d = { uid: ACTIVE.uid, studentEmail: ACTIVE.email, studentName: "A", lessonId: "l1", lessonTitle: "L", createdAt: serverTimestamp() };
    await assertFails(addDoc(collection(db, "doubts"), { ...d, text: "x".repeat(2001) }));
    await assertFails(addDoc(collection(db, "doubts"), { ...d, text: "ok", createdAt: Timestamp.fromMillis(0) }));
  });
});

describe("public site", () => {
  test("anyone can read site/public and testimonials", async () => {
    await assertSucceeds(getDoc(doc(anon(), "site", "public")));
    await assertSucceeds(getDocs(collection(anon(), "testimonials")));
  });
  test("anyone cannot read other site docs or write site/testimonials", async () => {
    await assertFails(getDoc(doc(anon(), "site", "private")));
    await assertFails(setDoc(doc(as(ACTIVE), "site", "public"), { introVideoUrl: "https://evil" }));
    await assertFails(addDoc(collection(as(ACTIVE), "testimonials"), { name: "fake", text: "fake" }));
  });
});

describe("admin panel", () => {
  test("admin can do everything the panel does", async () => {
    const db = as(ADMIN);
    await assertSucceeds(getDocs(query(collection(db, "lessons"), orderBy("order", "asc"))));
    await assertSucceeds(addDoc(collection(db, "lessons"), { title: "New", module: "M", order: 2, active: true, createdAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db, "lessons", "l1"), { title: "Edited" }));
    await assertSucceeds(deleteDoc(doc(db, "lessons", "l1")));
    await assertSucceeds(getDocs(query(collection(db, "users"), where("role", "==", "student"))));
    await assertSucceeds(updateDoc(doc(db, "users", INACTIVE.uid), { "access.active": true, updatedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(db, "users", "manual1"), { uid: "manual1", name: "M", email: "m@example.com", role: "student", plan: "course", access: { active: true, source: "admin_manual", grantedAt: serverTimestamp() }, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }, { merge: true }));
    await assertSucceeds(addDoc(collection(db, "testimonials"), { name: "T", text: "t", active: true, createdAt: serverTimestamp() }));
    await assertSucceeds(getDocs(query(collection(db, "testimonials"), orderBy("createdAt", "desc"))));
    await assertSucceeds(getDocs(query(collection(db, "doubts"), orderBy("createdAt", "desc"))));
    await assertSucceeds(updateDoc(doc(db, "doubts", "d1"), { reply: "Answer", repliedAt: serverTimestamp(), repliedBy: ADMIN.email }));
    await assertSucceeds(setDoc(doc(db, "site", "public"), { youtubeUrl: "", updatedAt: serverTimestamp() }, { merge: true }));
    // exportData()
    await assertSucceeds(getDocs(collection(db, "users")));
    await assertSucceeds(getDocs(collection(db, "orders")));
    await assertSucceeds(getDocs(collection(db, "payments")));
    await assertSucceeds(getDocs(collection(db, "auditLeads")));
  });
  test("admin login check can read own profile", async () => {
    await assertSucceeds(getDoc(doc(as(ADMIN), "users", ADMIN.uid)));
  });
});

describe("auditLeads", () => {
  test("anonymous visitor can create a valid lead", async () => {
    await assertSucceeds(addDoc(collection(anon(), "auditLeads"), lead()));
    await assertSucceeds(addDoc(collection(anon(), "auditLeads"), lead({ source: "audit", isRetake: true })));
  });
  test("level and root are optional and limited to known values", async () => {
    const db = anon();
    for (const level of ["steady", "mixed", "strong"]) {
      await assertSucceeds(addDoc(collection(db, "auditLeads"), lead({ level, root: "Performer" })));
    }
    await assertSucceeds(addDoc(collection(db, "auditLeads"), lead({ root: "Intellectualizer" })));
    for (const bad of [{ level: "calm" }, { level: "" }, { level: 1 }, { root: "Steady" }, { root: "Hacker" }, { root: null }]) {
      await assertFails(addDoc(collection(db, "auditLeads"), lead(bad)));
    }
  });
  test("leads and patterns are optional, known values only, no duplicates", async () => {
    const db = anon();
    await assertSucceeds(addDoc(collection(db, "auditLeads"), lead({ level: "strong", root: "Competitor", leads: ["Rusher", "Competitor"], patterns: ["both", "fomo", "social"] })));
    await assertSucceeds(addDoc(collection(db, "auditLeads"), lead({ level: "steady", root: "Performer", leads: [], patterns: [] })));
    await assertSucceeds(addDoc(collection(db, "auditLeads"), lead({ leads: ["Rusher", "Performer", "Competitor", "Intellectualizer"] })));
    for (const bad of [
      { leads: ["Rusher", "Rusher"] }, { leads: ["Hacker"] }, { leads: "Rusher" }, { leads: ["Rusher", "Performer", "Competitor", "Intellectualizer", "Rusher"] },
      { patterns: ["loss", "loss"] }, { patterns: ["greed"] }, { patterns: "loss" }, { patterns: ["loss", "win", "both", "fomo", "social", "x"] }
    ]) {
      await assertFails(addDoc(collection(db, "auditLeads"), lead(bad)));
    }
  });
  test("ref is optional and limited to dm, bio, story, reel", async () => {
    const db = anon();
    for (const ref of ["dm", "bio", "story", "reel", "site", "email", "friend"]) {
      await assertSucceeds(addDoc(collection(db, "auditLeads"), lead({ ref })));
    }
    for (const ref of ["DM", "ads", "site-hero", "", "x".repeat(50), 1, null, true]) {
      await assertFails(addDoc(collection(db, "auditLeads"), lead({ ref })));
    }
  });
  test("invalid leads are rejected", async () => {
    const db = anon();
    const { rule, ...noRule } = lead();
    for (const bad of [
      noRule,
      lead({ extra: "x" }),
      lead({ email: "not-an-email" }),
      lead({ email: "UPPER@Example.com" }),
      lead({ email: "a".repeat(250) + "@x.com" }),
      lead({ type: "Hacker" }),
      lead({ pct: { R: 50.5, P: 20, C: 20, I: 10 } }),
      lead({ pct: { R: 50, P: 20, C: 20 } }),
      lead({ pct: { R: 500, P: 20, C: 20, I: 10 } }),
      lead({ body: "toe" }),
      lead({ nerve: "panic" }),
      lead({ stage: "rich" }),
      lead({ rule: "x".repeat(401) }),
      lead({ isRetake: "yes" }),
      lead({ source: "spam" }),
      lead({ createdAt: Timestamp.fromMillis(0) })
    ]) {
      await assertFails(addDoc(collection(db, "auditLeads"), bad));
    }
  });
  test("visitors and students cannot read, update or delete leads", async () => {
    let id;
    await env.withSecurityRulesDisabled(async (ctx) => { id = (await addDoc(collection(ctx.firestore(), "auditLeads"), { email: "x@example.com" })).id; });
    await assertFails(getDoc(doc(anon(), "auditLeads", id)));
    await assertFails(getDocs(collection(as(ACTIVE), "auditLeads")));
    await assertFails(updateDoc(doc(anon(), "auditLeads", id), { email: "y@example.com" }));
    await assertFails(deleteDoc(doc(anon(), "auditLeads", id)));
  });
});

const reservation = (over = {}) => ({
  email: "lead@example.com", product: "reset", type: "Competitor", region: "in",
  source: "test", createdAt: serverTimestamp(), ...over
});

describe("reservations", () => {
  test("anyone can reserve the course or Journal Pro", async () => {
    await assertSucceeds(addDoc(collection(anon(), "reservations"), reservation()));
    await assertSucceeds(addDoc(collection(anon(), "reservations"), reservation({ product: "journal", region: "intl", source: "audit" })));
    // the course card inside Journal Pro
    await assertSucceeds(addDoc(collection(anon(), "reservations"), reservation({ source: "journal" })));
  });
  test("every field is checked", async () => {
    for (const bad of [
      { product: "elite" }, { product: "" }, { type: "Hero" }, { region: "us" }, { source: "web" },
      { email: "Not An Email" }, { email: "a@b" }, { email: "x".repeat(250) + "@example.com" },
      { createdAt: Timestamp.fromMillis(0) }, { price: 19999 }, { paid: true }
    ]) await assertFails(addDoc(collection(anon(), "reservations"), reservation(bad)));
    const { email, ...noEmail } = reservation();
    await assertFails(addDoc(collection(anon(), "reservations"), noEmail));
  });
  test("visitors cannot read, change or delete reservations; admins can read and delete", async () => {
    let id;
    await env.withSecurityRulesDisabled(async (ctx) => { id = (await addDoc(collection(ctx.firestore(), "reservations"), reservation())).id; });
    await assertFails(getDoc(doc(anon(), "reservations", id)));
    await assertFails(getDocs(collection(as(ACTIVE), "reservations")));
    await assertFails(updateDoc(doc(anon(), "reservations", id), { product: "journal" }));
    await assertFails(deleteDoc(doc(anon(), "reservations", id)));
    await assertSucceeds(getDocs(collection(as(ADMIN), "reservations")));
    await assertSucceeds(deleteDoc(doc(as(ADMIN), "reservations", id)));
  });
});

// Journal Pro (/journal/): same shapes as journal/journal.js saveSettings(), logTrade(), logSkip().
const journal = (u, over = {}) => ({
  uid: u.uid, email: u.email, hijack: "Rusher", currency: "INR", hidePnl: false, windowMin: 30,
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
});
const trade = (over = {}) => ({
  kind: "trade", at: Timestamp.now(), pnl: -1250.5, planned: false, hijack: "Rusher", note: "Re-entered after the stop",
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
});
const skip = (over = {}) => ({
  kind: "skip", at: Timestamp.now(), hijack: "Intellectualizer", createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over
});
const trades = (db, u) => collection(db, "journals", u.uid, "trades");

describe("journal", () => {
  test("any signed-in trader can start a journal (no course needed); visitors cannot", async () => {
    await assertSucceeds(setDoc(doc(as(NEWBIE), "journals", NEWBIE.uid), journal(NEWBIE)));
    await assertSucceeds(setDoc(doc(as(ACTIVE), "journals", ACTIVE.uid), journal(ACTIVE, { hijack: "unsure", currency: "USD" })));
    await assertFails(setDoc(doc(anon(), "journals", NEWBIE.uid), journal(NEWBIE)));
  });
  test("settings: every field is checked", async () => {
    for (const bad of [
      { hijack: "Hero" }, { currency: "EUR" }, { hidePnl: "yes" }, { windowMin: 2 }, { windowMin: 600 }, { windowMin: 30.5 },
      { email: "someone@else.com" }, { uid: "other" }, { createdAt: Timestamp.fromMillis(0) }, { updatedAt: Timestamp.now() },
      { plan: "pro" }, { pro: true }, { lastLogAt: "today" }
    ]) await assertFails(setDoc(doc(as(NEWBIE), "journals", NEWBIE.uid), journal(NEWBIE, bad)));
    const { currency, ...noCurrency } = journal(NEWBIE);
    await assertFails(setDoc(doc(as(NEWBIE), "journals", NEWBIE.uid), noCurrency));
  });
  test("Contract settings: cooldown minutes and losses-in-a-row stop are optional and checked", async () => {
    const ref = doc(as(NEWBIE), "journals", NEWBIE.uid);
    await assertSucceeds(setDoc(ref, journal(NEWBIE, { cooldownMin: 10, lossStop: 2 })));
    await assertSucceeds(updateDoc(ref, { cooldownMin: 15, lossStop: 3, updatedAt: serverTimestamp() }));
    for (const bad of [{ cooldownMin: 0 }, { cooldownMin: 121 }, { cooldownMin: 7.5 }, { cooldownMin: "10" }, { lossStop: 0 }, { lossStop: 11 }, { lossStop: true }]) {
      await assertFails(updateDoc(ref, { ...bad, updatedAt: serverTimestamp() }));
    }
  });
  test("traders change their own settings but cannot rewrite createdAt or add a plan", async () => {
    const ref = doc(as(NEWBIE), "journals", NEWBIE.uid);
    await assertSucceeds(setDoc(ref, journal(NEWBIE)));
    await assertSucceeds(updateDoc(ref, { hidePnl: true, windowMin: 45, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(ref, { lastLogAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { plan: "pro", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { hidePnl: false })); // updatedAt must move
  });
  test("a journal is private: no other trader can read or write it; admins read settings only, never trades", async () => {
    await assertSucceeds(setDoc(doc(as(NEWBIE), "journals", NEWBIE.uid), journal(NEWBIE)));
    const id = (await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), trade()))).id;
    await assertSucceeds(getDoc(doc(as(NEWBIE), "journals", NEWBIE.uid)));
    await assertSucceeds(getDocs(trades(as(NEWBIE), NEWBIE)));
    await assertFails(getDoc(doc(as(ACTIVE), "journals", NEWBIE.uid)));
    await assertFails(getDocs(trades(as(ACTIVE), NEWBIE)));
    await assertFails(getDoc(doc(as(ACTIVE), "journals", NEWBIE.uid, "trades", id)));
    await assertFails(addDoc(trades(as(ACTIVE), NEWBIE), trade()));
    await assertFails(updateDoc(doc(as(ACTIVE), "journals", NEWBIE.uid), { hidePnl: true, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(as(ACTIVE), "journals", NEWBIE.uid, "trades", id)));
    await assertFails(getDocs(collection(as(ACTIVE), "journals")));
    await assertSucceeds(getDoc(doc(as(ADMIN), "journals", NEWBIE.uid)));
    await assertFails(getDocs(trades(as(ADMIN), NEWBIE)));
    await assertFails(getDoc(doc(as(ADMIN), "journals", NEWBIE.uid, "trades", id)));
    await assertFails(getDoc(doc(anon(), "journals", NEWBIE.uid)));
  });
  test("log a trade or a skipped setup; every field is checked", async () => {
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), trade()));
    const { note, ...noNote } = trade({ pnl: 300, planned: true, hijack: "none" });
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), noNote));
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), trade({ pnl: 0 })));
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), skip()));
    for (const bad of [
      { kind: "win" }, { pnl: "100" }, { pnl: 1e12 }, { planned: "yes" }, { hijack: "Tilt" }, { note: "x".repeat(281) },
      { at: "now" }, { at: Timestamp.fromMillis(Date.now() + 3 * 86400000) }, { at: Timestamp.fromMillis(0) },
      { createdAt: Timestamp.now() }, { updatedAt: Timestamp.now() }, { size: 2 }, { uid: NEWBIE.uid }
    ]) await assertFails(addDoc(trades(as(NEWBIE), NEWBIE), trade(bad)));
    const { pnl, ...noPnl } = trade();
    await assertFails(addDoc(trades(as(NEWBIE), NEWBIE), noPnl));
    await assertFails(addDoc(trades(as(NEWBIE), NEWBIE), skip({ pnl: 10 })));
    await assertFails(addDoc(trades(as(NEWBIE), NEWBIE), skip({ planned: true })));
  });
  test("v1.1: size, stop-rule use and pre-trade checks are checked too", async () => {
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), trade({ size: "bigger", ruleUsed: false })));
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), trade({ size: "same", ruleUsed: true })));
    const check = (over = {}) => ({ kind: "check", at: Timestamp.now(), hijack: "Rusher", outcome: "skip",
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over });
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), check()));
    await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), check({ outcome: "take", hijack: "none" })));
    for (const bad of [
      trade({ size: "huge" }), trade({ ruleUsed: "yes" }), trade({ outcome: "skip" }),
      check({ outcome: "maybe" }), check({ pnl: 5 }), check({ planned: true }), check({ size: "same" }), check({ ruleUsed: true }),
      skip({ outcome: "skip" }), skip({ size: "same" })
    ]) await assertFails(addDoc(trades(as(NEWBIE), NEWBIE), bad));
    const { outcome, ...noOutcome } = check();
    await assertFails(addDoc(trades(as(NEWBIE), NEWBIE), noOutcome));
    await assertFails(addDoc(trades(as(ACTIVE), NEWBIE), check()));
  });
  test("traders edit and delete their own trades; createdAt cannot move", async () => {
    const id = (await assertSucceeds(addDoc(trades(as(NEWBIE), NEWBIE), trade()))).id;
    const ref = doc(as(NEWBIE), "journals", NEWBIE.uid, "trades", id);
    await assertSucceeds(updateDoc(ref, { pnl: -900, hijack: "none", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref, { pnl: "lots", updatedAt: serverTimestamp() }));
    await assertSucceeds(deleteDoc(ref));
  });
  test("journalAccess: traders read their own plan, only admins write it", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "journalAccess", ACTIVE.uid), { plan: "founder", until: Timestamp.fromMillis(Date.now() + 180 * 86400000) });
    });
    await assertSucceeds(getDoc(doc(as(ACTIVE), "journalAccess", ACTIVE.uid)));
    await assertSucceeds(getDoc(doc(as(NEWBIE), "journalAccess", NEWBIE.uid)));
    await assertFails(getDoc(doc(as(NEWBIE), "journalAccess", ACTIVE.uid)));
    await assertFails(setDoc(doc(as(NEWBIE), "journalAccess", NEWBIE.uid), { plan: "pro" }));
    await assertFails(updateDoc(doc(as(ACTIVE), "journalAccess", ACTIVE.uid), { plan: "pro" }));
    await assertSucceeds(setDoc(doc(as(ADMIN), "journalAccess", NEWBIE.uid), { plan: "beta" }));
    await assertSucceeds(getDoc(doc(as(ADMIN), "journalAccess", ACTIVE.uid)));
  });
});
