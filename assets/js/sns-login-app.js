import { createClient } from "/vendor/supabase-esm.js";
import { friendlyError } from "/assets/js/sns-portal-common.js";

// One script for both layouts: index.html (desktop) and mobile.html (phone).
// The one login page for everyone: a client goes on to the dashboard, the admin account to the admin portal.
// ?next=<page> (set by a portal page that needed a sign-in) brings the person back to that page afterwards.
const SUPABASE_URL = "https://api.kxsaku.com";
const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const msg = document.getElementById("msg");
const form = document.getElementById("loginForm");
const emailEl = document.getElementById("email");
const passEl = document.getElementById("password");
const btn = document.getElementById("loginBtn");

// Written in place: the box never leaves the layout for a frame, so the card does not jump. The same text twice in a row
// gets a zero-width space so a screen reader reads it again (#msg is role="alert"), and the entrance replays.
let msgZw = false, msgLast = "";
function showMsg(text, focusEl, note){
  msg.classList.toggle("is-note", !!note);   // a note is not a problem: no "Error:" in front
  const same = msgLast === text;   // the last text written, even if it was cleared since
  msgZw = same ? !msgZw : false;
  msgLast = text;
  msg.textContent = msgZw ? text + "\u200B" : text;
  msg.style.display = "block";
  msg.style.setProperty("animation", "none", "important");
  void msg.offsetWidth;
  msg.style.removeProperty("animation");
  if (focusEl) focusEl.focus();
}
function hideMsg(){ msg.style.display = "none"; }

// Show / Hide password (both layouts). The name says what a press does ("Show password" / "Hide password"),
// so it is not also a pressed/unpressed toggle (a changing name plus a pressed state reads as a contradiction)
const pwToggle = document.getElementById("pwToggle");
if (pwToggle) pwToggle.addEventListener("click", () => {
  const show = passEl.type === "password";
  passEl.type = show ? "text" : "password";
  pwToggle.textContent = show ? "Hide" : "Show";
  pwToggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
});
// "Forgot password?": the reset page fills in the email already typed here (sessionStorage, never the address)
const forgotLink = document.getElementById("forgotLink");
if (forgotLink) forgotLink.addEventListener("click", () => {
  try { const v = emailEl.value.trim(); if (v) sessionStorage.setItem("sns-reset-email", v); else sessionStorage.removeItem("sns-reset-email"); } catch {}
});
function hidePassword(){
  if (passEl.type === "password") return;
  passEl.type = "password";   // a password manager offers to save only from a password field
  if (pwToggle) { pwToggle.textContent = "Show"; pwToggle.setAttribute("aria-label", "Show password"); }
}
const setBtn = (state, label) => {
  if (window.SNS) SNS.btn(btn, state, label);
  else btn.disabled = state !== "idle";
};

// ---------- where to go after signing in ----------
const ADMIN_HOME = "/sns-admin/", CLIENT_HOME = "/sns-dashboard/";
const ADMIN_PAGES = /^\/sns-(admin|client-list|client-chat|inquiry-view|texts)\//;
const CLIENT_PAGES = /^\/sns-(dashboard|inquiry-history)\//;
const params = new URLSearchParams(location.search);
const why = params.get("why");
// only this site's own portal pages: never a link that sends someone to another site after logging in
function safeNext(raw){
  if (!raw) return null;
  try {
    const u = new URL(raw, location.origin);
    if (u.origin !== location.origin || !/^\/sns-[a-z-]+\/(mobile\.html)?$/.test(u.pathname)) return null;
    return u.pathname + u.search;
  } catch { return null; }
}
const next = safeNext(params.get("next"));
function destination(admin){
  if (next && (admin ? ADMIN_PAGES : CLIENT_PAGES).test(next)) return next;
  return admin ? ADMIN_HOME : CLIENT_HOME;
}
async function isAdmin(userId){
  const { data, error } = await supabase.from("user_profiles").select("is_admin").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.is_admin === true;
}
// What the public pages show for a signed-in account (site.js: the header's account button): the role and the name,
// saved for this account only (the uid must match the stored session there)
async function rememberAccount(user, admin){
  let name = "";
  try {
    const q = admin
      ? await supabase.from("user_profiles").select("full_name").eq("user_id", user.id).maybeSingle()
      : await supabase.from("client_profiles").select("contact_name").eq("user_id", user.id).maybeSingle();
    name = (admin ? q.data?.full_name : q.data?.contact_name) || "";
  } catch {}
  try { localStorage.setItem("sns-account", JSON.stringify({ uid: user.id, role: admin ? "admin" : "client", name })); } catch {}
}
// A page that keeps sending the person back here (a check that fails on that page but passes here) must not bounce
// them between the two forever: after two quick hops the login page stays put and says so
function mayHop(){
  try {
    const now = Date.now();
    const hops = JSON.parse(sessionStorage.getItem("sns-login-hops") || "[]").filter((t) => now - t < 15000);
    hops.push(now);
    sessionStorage.setItem("sns-login-hops", JSON.stringify(hops));
    return hops.length <= 2;
  } catch { return true; }
}

// Already signed in: go on, unless an admin page sent a client account here
const { data: { session } } = await supabase.auth.getSession();
if (session) {
  let admin = null;
  try { admin = await isAdmin(session.user.id); } catch { admin = null; }
  if (admin === null) {
    showMsg("Could not check your account. Log in again, or refresh the page.");
  } else if (why === "notadmin" && !admin) {
    showMsg("You are signed in with a client account, and that page is for the admin account. Log in with the admin account, or go back to your dashboard.", null, true);
    const back = document.createElement("a");
    back.href = CLIENT_HOME; back.textContent = "Open my dashboard"; back.className = "au-link";
    msg.append(" ", back);
  } else if (mayHop()) {
    await rememberAccount(session.user, admin);
    window.location.replace(destination(admin));
  } else {
    showMsg("That page did not open. Refresh to try again, or log in again below.");
  }
}

// Turnstile CAPTCHA state. The token goes to the auth server with the login, which checks it with Cloudflare;
// each token works once, so the widget starts over after every try
let turnstileToken = null;
window.onTurnstileSuccess = function(token) { turnstileToken = token; };
window.onTurnstileExpired = function() { turnstileToken = null; };
function freshCaptcha(){
  turnstileToken = null;
  try { if (typeof turnstile !== "undefined") turnstile.reset(); } catch {}
}

let busy = false;
// Back from the dashboard can bring this page back from memory: let a new login start (site.js resets the button)
// ...and a page brought back that way holds a CAPTCHA token the server has already used: start it over
if (window.SNS) SNS.onRestore(() => { busy = false; freshCaptcha(); });
window.addEventListener("pageshow", (e) => { if (e.persisted) freshCaptcha(); });
// A real form: Enter in either field (the phone keyboard's Go key) logs in, and the browser can offer saved passwords
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  hideMsg();

  const email = emailEl.value.trim();
  const password = passEl.value;
  if (!email || !password) {
    showMsg("Enter your email and password.", !email ? emailEl : passEl);
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showMsg("Check the email address. It should look like name@company.com.", emailEl);
    return;
  }

  // Verify Turnstile CAPTCHA token before login
  const cfToken = turnstileToken || (typeof turnstile !== "undefined" ? turnstile.getResponse() : null);
  if (!cfToken) {
    showMsg("Please complete the CAPTCHA verification.");
    return;
  }

  busy = true;
  hidePassword();
  setBtn("busy");
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken: cfToken } });
    if (error) {
      freshCaptcha();
      const raw = String(error.message || "");
      const wrongPw = /invalid login credentials/i.test(raw);
      const captcha = /captcha/i.test(raw) || error.code === "captcha_failed";
      busy = false; setBtn("idle");
      showMsg(wrongPw ? "That email and password don't match. Check them and try again."
        : captcha ? "The verification expired or did not pass. Complete it again, then log in."
        : await friendlyError(error, "Login failed. Try again."));
      if (wrongPw) { passEl.focus(); passEl.select(); }   // ready to type the password again
      return;
    }
    // the latch seats and goes green; this page stays on screen only until the next page is ready
    // "Signed in" only where the button is already wide enough for it (auth.css min-width), so it never grows
    setBtn("done", btn.getBoundingClientRect().width >= 8.2 * parseFloat(getComputedStyle(document.documentElement).fontSize) ? "Signed in" : undefined);
    let dest;
    try { const admin = await isAdmin(data.user.id); dest = destination(admin); await rememberAccount(data.user, admin); }
    catch { dest = next || CLIENT_HOME; }   // the check failed: the page it lands on checks the account again
    try { sessionStorage.removeItem("sns-login-hops"); } catch {}
    turnstileToken = null;   // used up by this login (the widget itself starts over if this page is brought back)
    window.location.href = dest;
    return;   // stay busy while the next page loads
  } catch (err) {
    freshCaptcha();
    showMsg(await friendlyError(err, "Login failed. Try again."));
  }
  busy = false;
  setBtn("idle");
});
