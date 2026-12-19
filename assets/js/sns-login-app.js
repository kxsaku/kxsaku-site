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

function showMsg(text, focusEl){
  msg.textContent = text;
  msg.style.display = "block";
  if (focusEl) focusEl.focus();
}

// If already logged in, go straight to dashboard
const { data: { session } } = await supabase.auth.getSession();
if (session) window.location.href = "/sns-dashboard/";

// Turnstile CAPTCHA state
let turnstileToken = null;
window.onTurnstileSuccess = function(token) { turnstileToken = token; };
window.onTurnstileExpired = function() { turnstileToken = null; };

let busy = false;
// A real form: Enter in either field (the phone keyboard's Go key) logs in, and the browser can offer saved passwords
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  msg.style.display = "none";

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
  btn.disabled = true;
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const raw = String(error.message || "");
      showMsg(/invalid login credentials/i.test(raw) ? "That email and password don't match. Check them and try again." : await friendlyError(error, "Login failed. Try again."));
      busy = false; btn.disabled = false;
      return;
    }
    window.location.href = "/sns-dashboard/";
    return;   // stay busy while the dashboard loads
  } catch (err) {
    showMsg(await friendlyError(err, "Login failed. Try again."));
  }
  busy = false;
  btn.disabled = false;
});
