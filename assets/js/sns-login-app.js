import { createClient } from "/vendor/supabase-esm.js";
import { friendlyError } from "/assets/js/sns-portal-common.js";

// One script for both layouts: index.html (desktop) and mobile.html (phone).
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
function showMsg(text, focusEl){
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
function hidePassword(){
  if (passEl.type === "password") return;
  passEl.type = "password";   // a password manager offers to save only from a password field
  if (pwToggle) { pwToggle.textContent = "Show"; pwToggle.setAttribute("aria-label", "Show password"); }
}
const setBtn = (state, label) => {
  if (window.SNS) SNS.btn(btn, state, label);
  else btn.disabled = state !== "idle";
};

// If already logged in, go straight to dashboard
const { data: { session } } = await supabase.auth.getSession();
if (session) window.location.href = "/sns-dashboard/";

// Turnstile CAPTCHA state
let turnstileToken = null;
window.onTurnstileSuccess = function(token) { turnstileToken = token; };
window.onTurnstileExpired = function() { turnstileToken = null; };

let busy = false;
// Back from the dashboard can bring this page back from memory: let a new login start (site.js resets the button)
if (window.SNS) SNS.onRestore(() => { busy = false; });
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
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const raw = String(error.message || "");
      const wrongPw = /invalid login credentials/i.test(raw);
      busy = false; setBtn("idle");
      showMsg(wrongPw ? "That email and password don't match. Check them and try again." : await friendlyError(error, "Login failed. Try again."));
      if (wrongPw) { passEl.focus(); passEl.select(); }   // ready to type the password again
      return;
    }
    // the latch seats and goes green; this page stays on screen only until the dashboard is ready
    // "Signed in" only where the button is already wide enough for it (auth.css min-width), so it never grows
    setBtn("done", btn.getBoundingClientRect().width >= 8.2 * parseFloat(getComputedStyle(document.documentElement).fontSize) ? "Signed in" : undefined);
    window.location.href = "/sns-dashboard/";
    return;   // stay busy while the dashboard loads
  } catch (err) {
    showMsg(await friendlyError(err, "Login failed. Try again."));
  }
  busy = false;
  setBtn("idle");
});
