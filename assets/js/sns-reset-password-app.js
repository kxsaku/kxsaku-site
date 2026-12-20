import { createClient } from "/vendor/supabase-esm.js";
import { friendlyError } from "/assets/js/sns-portal-common.js";

/* Reset a forgotten password (/sns-reset-password/), one script for index.html and mobile.html.
   ask:  email + Turnstile -> the auth server emails a one-time link, only if an account uses that email. The page shows
         the same words whatever the server answers (sent, unknown email, sent a moment ago, mail problem), so it never
         tells anyone which emails have accounts.
   go:   the emailed link (?token_hash=...&type=recovery, see the recovery email template) shows a Continue button; the
         one-time code is used only on that press, so a mail scanner that opens links cannot use it up first.
   new:  signed in through the link: choose the new password, then the login page sends the person on
         (admin portal or dashboard). "Not now" signs this browser out again.
   An older-style link with the session in the hash (#access_token=...&type=recovery, the server's stock email) still works.
   The address is cleaned before anything else runs, so no code or token stays in the address bar or the history.
   redirect.js keeps search + hash when it sends a phone to mobile.html; sns-reset-early.js picks the first step before paint. */
const SUPABASE_URL = "https://api.kxsaku.com";
const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
const RESET_URL = location.origin + "/sns-reset-password/";

// ---------- read the link, then clean the address at once (before any await) ----------
const hashP = new URLSearchParams((location.hash || "").replace(/^#/, ""));
const queryP = new URLSearchParams(location.search || "");
const tokenHash = queryP.get("token_hash");
const fromEmail = !!tokenHash && queryP.get("type") === "recovery";
const linkAT = hashP.get("access_token"), linkRT = hashP.get("refresh_token");
const fromLink = hashP.get("type") === "recovery" && !!linkAT && !!linkRT;
const linkError = hashP.get("error_description") || hashP.get("error_code") || queryP.get("error_description") || queryP.get("error_code");
if (location.hash || location.search) history.replaceState(null, document.title, location.pathname);

// the page reads the link itself (above), so the client must not look at the address
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { detectSessionInUrl: false } });

// sessionStorage: this tab came through a reset link for this account (survives a reload of step "new").
// It holds the account id and the time, so a later ordinary sign-in in the same tab never opens the new-password step.
const RECOVERY_FLAG = "sns-recovery";
const FLAG_TTL = 60 * 60 * 1000;
function setFlag(uid){ try { if (uid) sessionStorage.setItem(RECOVERY_FLAG, JSON.stringify({ uid, t: Date.now() })); } catch {} }
function flagFor(uid){
  try { const f = JSON.parse(sessionStorage.getItem(RECOVERY_FLAG) || "null"); return !!f && f.uid === uid && Date.now() - f.t < FLAG_TTL; }
  catch { return false; }
}
function clearFlag(){ try { sessionStorage.removeItem(RECOVERY_FLAG); } catch {} }

const $ = (id) => document.getElementById(id);
const title = $("rpTitle"), sub = $("rpSub");
const askForm = $("askForm"), goForm = $("goForm"), newForm = $("newForm");
const emailEl = $("email"), askBtn = $("askBtn"), goBtn = $("goBtn");
const acctEl = $("acct"), pwEl = $("pw"), pw2El = $("pw2"), newBtn = $("newBtn"), notNow = $("notNow");
const meterFill = $("meterFill"), meterText = $("meterText"), pwMatch = $("pwMatch");
const ruleEls = Array.from(document.querySelectorAll("#pwRules li"));
const msg1 = $("msg"), msg2 = $("msg2"), msg3 = $("msg3");

// One message box per step, written in place (as on the login page): the same text twice in a row gets a zero-width
// space so a screen reader reads it again (role="alert"), and the entrance replays.
let msgZw = false, msgLast = "";
function showMsg(box, text, kind, focusEl){
  box.classList.toggle("ok", kind === "ok");
  box.classList.toggle("is-note", kind === "note");
  const same = msgLast === text;
  msgZw = same ? !msgZw : false;
  msgLast = text;
  box.textContent = msgZw ? text + "\u200B" : text;
  box.style.display = "block";
  box.style.setProperty("animation", "none", "important");
  void box.offsetWidth;
  box.style.removeProperty("animation");
  if (focusEl) focusEl.focus();
}
function hideMsgs(){ for (const b of [msg1, msg2, msg3]) { b.style.display = "none"; b.textContent = ""; } }
function linkDead(){
  showMsg(msg1, "That reset link has expired or was already used. Each link works once. Ask for a new one below.");
  const help = document.createElement("a");
  help.href = "/contact/"; help.className = "au-link"; help.textContent = "Still stuck? Contact us";
  msg1.append(" ", help);
}
const setBtn = (b, state, label) => { if (window.SNS) SNS.btn(b, state, label); else b.disabled = state !== "idle"; };

const STEPS = {
  ask: ["Reset your password", "Enter the email you log in with. We will email you a link to choose a new password."],
  go: ["Reset your password", "Press Continue to choose a new password for your account."],
  checking: ["Opening your reset link\u2026", ""],
  new: ["Choose a new password", "You are signed in through the email link. Save a new password, or choose Not now to sign out."],
};
function showStep(step, email){
  document.documentElement.classList.remove("rp-go", "rp-link");   // the script decides from here on
  askForm.hidden = step !== "ask";
  goForm.hidden = step !== "go";
  newForm.hidden = step !== "new";
  title.textContent = STEPS[step][0];
  sub.textContent = STEPS[step][1];
  sub.hidden = !STEPS[step][1];
  if (step === "new") acctEl.value = email || "";
}
function askStep(){
  showStep("ask");
  clearFlag();
  // the login page passes on an email already typed there (sessionStorage, never the address)
  try { const e = sessionStorage.getItem("sns-reset-email"); if (e && !emailEl.value) emailEl.value = e; sessionStorage.removeItem("sns-reset-email"); } catch {}
}

// a press during the server check below must not send the page anywhere (each step's real handler is added after it)
for (const f of [askForm, goForm, newForm]) f.addEventListener("submit", (e) => e.preventDefault());

// ---------- which step (decided at once from the link, then confirmed with the server) ----------
showStep(fromEmail ? "go" : fromLink ? "checking" : "ask");
let busy = false;
if (fromLink) {
  let s = null;
  try { const { data, error } = await sb.auth.setSession({ access_token: linkAT, refresh_token: linkRT }); if (!error) s = data?.session || null; } catch { s = null; }
  if (s?.user) { setFlag(s.user.id); showStep("new", s.user.email); }
  else { askStep(); linkDead(); }
} else if (!fromEmail) {
  let s = null;
  try { ({ data: { session: s } } = await sb.auth.getSession()); } catch { s = null; }
  if (s?.user && flagFor(s.user.id)) showStep("new", s.user.email);
  else { askStep(); if (linkError) linkDead(); }
}

// ---------- step go: use the one-time code ----------
goForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  hideMsgs();
  busy = true;
  setBtn(goBtn, "busy");
  try {
    const { data, error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    busy = false; setBtn(goBtn, "idle");
    if (error || !data?.user) {
      if (error && /fetch|network/i.test(String(error.name) + String(error.message))) return showMsg(msg3, await friendlyError(error, "Could not reach the server. Try again."));
      askStep(); return linkDead();
    }
    setFlag(data.user.id);
    showStep("new", data.user.email);
    pwEl.focus();
  } catch (err) {
    busy = false; setBtn(goBtn, "idle");
    showMsg(msg3, await friendlyError(err, "Could not open the link. Try again."));
  }
});

// ---------- step ask: request a link ----------
let turnstileToken = null;
window.onTurnstileSuccess = function(token) { turnstileToken = token; };
window.onTurnstileExpired = function() { turnstileToken = null; };
function freshCaptcha(){
  turnstileToken = null;
  try { if (typeof turnstile !== "undefined") turnstile.reset(); } catch {}
}
if (window.SNS) SNS.onRestore(() => { busy = false; freshCaptcha(); });
window.addEventListener("pageshow", (e) => { if (e.persisted) { busy = false; freshCaptcha(); } });

const SENT = "If an account uses that email, a reset link is on its way. Check your inbox and spam folder. The link works once.";
askForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  hideMsgs();
  const email = emailEl.value.trim();
  if (!email) return showMsg(msg1, "Enter the email you log in with.", "err", emailEl);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showMsg(msg1, "Check the email address. It should look like name@company.com.", "err", emailEl);
  const cfToken = turnstileToken || (typeof turnstile !== "undefined" ? turnstile.getResponse() : null);
  if (!cfToken) return showMsg(msg1, "Please complete the CAPTCHA verification.");

  busy = true;
  setBtn(askBtn, "busy");
  let error = null;
  try { ({ error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: RESET_URL, captchaToken: cfToken })); }
  catch (err) { error = err; }
  freshCaptcha();   // each token works once
  busy = false; setBtn(askBtn, "idle");
  if (error) {
    const raw = String(error.message || "");
    // only answers that do not depend on the account get their own words: the check, and no connection
    if (/captcha/i.test(raw) || error.code === "captcha_failed") return showMsg(msg1, "The verification expired or did not pass. Complete it again, then send.");
    const net = await friendlyError(error, "");
    if (/connection/i.test(net)) return showMsg(msg1, net);
    // "sent a moment ago" (429) and a mail-server problem happen only for real accounts: same words as success
  }
  showMsg(msg1, SENT, "ok");
});

// ---------- step new: the new password (same rules as creating an account) ----------
function pwPolicy(pw){
  return {
    lenOk: pw.length >= 7 && pw.length <= 30,
    upperOk: /[A-Z]/.test(pw),
    numOk: /[0-9]/.test(pw),
    specialOk: /[!@#$%^&*()]/.test(pw),
    allowedOk: /^[A-Za-z0-9!@#$%^&*()]+$/.test(pw),
  };
}
function updateMeter(){
  const pw = pwEl.value || "";
  const p = pwPolicy(pw);
  const score = [p.lenOk, p.upperOk, p.numOk, p.specialOk, p.allowedOk].filter(Boolean).length;
  meterFill.style.width = Math.min(100, (score / 5) * 100) + "%";
  meterFill.style.setProperty("--m", String(score / 5));
  let color = "var(--p-red)", label = "Weak";
  if (score >= 4) { color = "var(--green)"; label = "Strong"; }
  else if (score >= 3) { color = "var(--p-amber-ink)"; label = "Fine"; }
  meterFill.style.background = color;
  meterText.textContent = pw ? `Strength: ${label}` : "Strength: none yet";
  ruleEls.forEach((li) => {
    const ok = !!p[li.dataset.rule] && pw.length > 0;
    li.classList.toggle("ok", ok);
    const sr = li.querySelector(".p-sr");
    if (sr) sr.textContent = ok ? " (met)" : " (not met)";
  });
}
function updateMatch(){
  const pw2 = pw2El.value || "";
  const same = pw2 !== "" && pw2 === (pwEl.value || "");
  pwMatch.textContent = pw2 ? (same ? "Passwords match" : "Passwords do not match yet") : "";
  pwMatch.className = "au-match" + (pw2 ? (same ? " ok" : " bad") : "");
}
pwEl.addEventListener("input", () => { updateMeter(); updateMatch(); });
pw2El.addEventListener("input", updateMatch);

// "Not now": leave without changing the password, and do not stay signed in through the link on this browser
// (local scope: the account's other devices stay signed in)
notNow.addEventListener("click", async (e) => {
  e.preventDefault();
  clearFlag();
  try { await sb.auth.signOut({ scope: "local" }); } catch {}
  location.replace("/sns-login/");
});

newForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  hideMsgs();
  const pw = pwEl.value || "", pw2 = pw2El.value || "";
  const p = pwPolicy(pw);
  if (!pw) return showMsg(msg2, "Enter a new password.", "err", pwEl);
  if (!p.allowedOk) return showMsg(msg2, "The password has characters that are not allowed. Use only letters, numbers and !@#$%^&*().", "err", pwEl);
  if (!(p.lenOk && p.upperOk && p.numOk && p.specialOk)) return showMsg(msg2, "The password does not meet the rules below it yet.", "err", pwEl);
  if (pw !== pw2) return showMsg(msg2, "The two passwords do not match.", "err", pw2El);

  busy = true;
  setBtn(newBtn, "busy");
  try {
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) {
      const raw = String(error.message || "");
      busy = false; setBtn(newBtn, "idle");
      if (error.code === "same_password" || /different from the old/i.test(raw)) return showMsg(msg2, "That is the current password. Choose a different one.", "err", pwEl);
      if (error.status === 401 || error.status === 403 || /session missing|jwt|expired/i.test(raw)) { askStep(); return linkDead(); }
      return showMsg(msg2, await friendlyError(error, "The password was not changed. Try again."));
    }
    clearFlag();
    try { sessionStorage.removeItem("sns-login-hops"); } catch {}
    setBtn(newBtn, "done");
    showMsg(msg2, "Password changed. Opening your account\u2026", "ok");
    // the login page sees the session and opens the admin portal or the dashboard
    setTimeout(() => { location.replace("/sns-login/"); }, 900);
  } catch (err) {
    busy = false; setBtn(newBtn, "idle");
    showMsg(msg2, await friendlyError(err, "The password was not changed. Try again."));
  }
});
