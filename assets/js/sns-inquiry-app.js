import { createClient } from "/vendor/supabase-esm.js";
import { friendlyError } from "/assets/js/sns-portal-common.js";

// The inquiry is one page for every screen (mobile.html only forwards here).

const supabaseUrl = "https://api.kxsaku.com";
const supabaseAnonKey = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const form = document.getElementById("sns-inquiry-form");
const msgEl = document.getElementById("sns-message");
const submitBtn = document.getElementById("submitBtn");
const toastsEl = document.getElementById("toasts");

// Expose toast globally. Title and message go in as text (a server message is never read as HTML).
window.toast = function(title, message, type = "good", ms = 3000) {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `
    <div class="toast-icon">
      ${type === "good"
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      }
    </div>
    <div class="toast-text"><strong></strong><span></span></div>
  `;
  el.querySelector("strong").textContent = `${type === "bad" ? "Error: " : ""}${title}`;
  el.querySelector("span").textContent = message || "";
  toastsEl.appendChild(el);
  setTimeout(() => {
    el.classList.add("out");
    setTimeout(() => el.remove(), 300);
  }, ms);
};

function showMsg(text, isError = true) {
  msgEl.style.display = "block";
  msgEl.className = `msg ${isError ? 'error' : 'success'}`;
  msgEl.textContent = text;
}
function clearMsg() {
  msgEl.style.display = "none";
}

// OTP
const otpModal = document.getElementById("otpModal");
const otpCode = document.getElementById("otpCode");
const otpCancel = document.getElementById("otpCancel");
const otpVerify = document.getElementById("otpVerify");
const otpResend = document.getElementById("otpResend");
const otpMsg = document.getElementById("otpMsg");

function otpShowMsg(text, isErr) {
  otpMsg.style.display = "block";
  otpMsg.className = `otp-msg ${isErr ? 'bad' : 'good'}`;
  otpMsg.textContent = text;
}
function otpClearMsg() {
  otpMsg.style.display = "none";
  otpMsg.className = "otp-msg";
}

const otpSub = document.getElementById("otpSub");
const otpCard = otpModal.querySelector(".p-modal__card");
otpCode.setAttribute("enterkeyhint", "done");

// Phone keyboards cover the bottom sheet: --kb (portal.css .p-modal--sheet) lifts it by the keyboard height while it is open
let otpCleanup = null;
function openOtpModal(phoneForResend, phoneDisplay, payload, onVerify) {
  otpModal.classList.add("open");
  otpModal.setAttribute("aria-hidden", "false");
  otpCode.value = "";
  otpClearMsg();
  if (otpSub && phoneDisplay) otpSub.textContent = `A 6-digit code was sent to ${phoneDisplay}. Enter it below to submit your inquiry.`;
  setTimeout(() => otpCode.focus(), 100);
  const vv = window.visualViewport;
  const kb = () => document.documentElement.style.setProperty("--kb", Math.max(0, window.innerHeight - (vv ? vv.height + vv.offsetTop : window.innerHeight)) + "px");
  if (vv) { vv.addEventListener("resize", kb); vv.addEventListener("scroll", kb); kb(); }
  let verifying = false;

  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); cleanup(); }
    else if (e.key === "Tab") {   // keep keyboard focus inside the dialog
      const f = [...otpCard.querySelectorAll("input, button:not([disabled])")];
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
    }
  };
  const onBackdrop = (e) => { if (e.target === otpModal) cleanup(); };
  const onCodeKey = (e) => { if (e.key === "Enter") { e.preventDefault(); verify(); } };
  // the sixth digit (typed, pasted or filled from the text message) checks the code straight away
  const onCodeInput = () => {
    const digits = (otpCode.value || "").replace(/\D/g, "").slice(0, 6);
    if (digits !== otpCode.value) otpCode.value = digits;
    if (digits.length === 6) verify();
  };

  function cleanup() {
    otpModal.classList.remove("open");
    otpModal.setAttribute("aria-hidden", "true");
    otpCancel.onclick = null;
    otpVerify.onclick = null;
    otpResend.onclick = null;
    document.removeEventListener("keydown", onKey);
    otpModal.removeEventListener("click", onBackdrop);
    otpCode.removeEventListener("keydown", onCodeKey);
    otpCode.removeEventListener("input", onCodeInput);
    if (vv) { vv.removeEventListener("resize", kb); vv.removeEventListener("scroll", kb); }
    document.documentElement.style.removeProperty("--kb");
    otpCleanup = null;
    submitBtn.focus();
  }
  otpCleanup = cleanup;
  document.addEventListener("keydown", onKey);
  otpModal.addEventListener("click", onBackdrop);
  otpCode.addEventListener("keydown", onCodeKey);
  otpCode.addEventListener("input", onCodeInput);

  otpCancel.onclick = () => cleanup();

  async function verify() {
    if (verifying) return;
    const code = (otpCode.value || "").trim();
    if (!/^\d{6}$/.test(code)) {
      otpShowMsg("Enter the 6-digit code.", true);
      otpCode.focus();
      return;
    }
    verifying = true;
    otpVerify.disabled = true;
    try {
      await onVerify(code);
    } catch (e) {
      otpShowMsg(await friendlyError(e, "That code did not work. Check it and try again."), true);
      otpCode.focus();
      otpCode.select();
    } finally {
      verifying = false;
      otpVerify.disabled = false;
    }
  }
  otpVerify.onclick = verify;

  otpResend.onclick = async () => {
    otpResend.disabled = true;
    try {
      // A new token if the widget has one ready; without one the server still allows a few resends
      // for a number that passed the check a moment ago
      const tok = await freshToken(8000);
      try { await sendOtp(phoneForResend, tok, payload); } finally { if (tok) spendToken(); }
      otpShowMsg("New code sent.", false);
    } catch (e) {
      const m = await friendlyError(e, "");
      otpShowMsg(m ? `The code was not resent. ${m}` : "The code was not resent. Try again in a minute.", true);
    } finally {
      otpResend.disabled = false;
    }
  };
}

async function callOtpFunction(body) {
  const res = await fetch(`${supabaseUrl}/functions/v1/inquiry-otp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": supabaseAnonKey,
      "Authorization": `Bearer ${supabaseAnonKey}`
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    if (data && data.error) throw new Error(data.error);
    if (res.status === 429) throw new Error("Too many tries. Wait a minute, then try again.");
    throw new Error("The server had a problem. Try again in a minute.");
  }
  return data;
}

// The form goes with the code request, so the server turns down a bad form before any text is sent
async function sendOtp(phone, captcha_token, payload) {
  await callOtpFunction({ action: "send", phone, captcha_token, payload });
}

async function verifyOtpAndSubmit(phone, code, payload) {
  await callOtpFunction({ action: "check", phone, code, payload });
}

// Turnstile CAPTCHA state
let turnstileToken = null;
window.onTurnstileSuccess = function(token) { turnstileToken = token; };
window.onTurnstileExpired = function() { turnstileToken = null; };

// Turnstile tokens are single-use: after a code request the widget is reset, and the next request
// waits for the new token (the widget re-solves on its own in a second or two).
function freshToken(timeoutMs){
  const read = () => turnstileToken || (window.turnstile ? window.turnstile.getResponse() : null) || null;
  return new Promise(resolve => {
    const now = read();
    if (now) return resolve(now);
    const started = Date.now();
    const t = setInterval(() => {
      const v = read();
      if (v || Date.now() - started >= timeoutMs) { clearInterval(t); resolve(v); }
    }, 250);
  });
}

function spendToken(){
  turnstileToken = null;
  try { if (window.turnstile) window.turnstile.reset(); } catch (_) { /* widget not loaded */ }
}

let isSubmitting = false;

/* ===== Step 3 field errors (same pattern as steps 1-2 in sns-inquiry-steps.js: p.p-error "<field>-err",
   aria-describedby, aria-invalid; sns-inquiry-steps.js clears them when the visitor edits the field) ===== */
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const STEP3_FIELDS = [
  ["goals", "Please describe your network goals."],
  ["budget", "Please select a budget range."],
  ["timeline", "Please select a timeline."],
];

function describedBy(el) {
  return (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
}

function clearFieldError(el) {
  el.removeAttribute("aria-invalid");
  const errId = `${el.id}-err`;
  const err = document.getElementById(errId);
  if (err) err.remove();
  const ids = describedBy(el).filter(id => id !== errId);
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
  else el.removeAttribute("aria-describedby");
}

function setFieldError(el, msg) {
  clearFieldError(el);
  el.setAttribute("aria-invalid", "true");
  const err = document.createElement("p");
  err.className = "p-error";
  err.id = `${el.id}-err`;
  err.textContent = msg;
  el.after(err);
  el.setAttribute("aria-describedby", [...describedBy(el), err.id].join(" "));
}

// Marks every empty step 3 field, focuses the first. Returns the problem messages.
function validateStep3() {
  const problems = [];
  for (const [id, msg] of STEP3_FIELDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    if (!(el.value || "").trim()) { setFieldError(el, msg); problems.push({ el, msg }); }
    else clearFieldError(el);
  }
  if (problems.length) {
    const first = problems[0].el;
    first.focus({ preventScroll: true });
    first.scrollIntoView({ block: "center", behavior: prefersReducedMotion.matches ? "auto" : "smooth" });
  }
  return problems.map(p => p.msg);
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isSubmitting) return;

  isSubmitting = true;
  submitBtn.disabled = true;
  clearMsg();
  let failed = false;

  // Honeypot check — silently fake success for bots
  if (document.getElementById("website").value) {
    toast("Inquiry sent", "We'll be in touch.", "good", 2500);
    window.location.href = "/sns-inquiry-success/";
    return;
  }

  try {
    // Step 3 required fields first, before the CAPTCHA and before any network call
    const problems = validateStep3();
    if (problems.length) {
      showMsg(problems[0]);
      toast("Missing field", problems[0], "bad", 3500);
      return;
    }

    // Turnstile token (after an earlier try the widget is re-solving: give it a moment)
    const cfToken = await freshToken(4000);
    if (!cfToken) {
      showMsg("Please complete the CAPTCHA verification.");
      toast("CAPTCHA required", "Complete the verification to continue.", "bad", 3500);
      return;
    }

    const fd = new FormData(form);
    const goals = (fd.get("goals") || "").toString().trim();
    const budget = fd.get("budget");
    const timeline = fd.get("timeline");

    // Phone
    const phoneRaw = (fd.get("phone") || "").toString();
    const digits = phoneRaw.replace(/\D/g, "");
    let d = digits;
    if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
    const phoneDisplay = `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
    const phoneE164 = `+1${d}`;

    const helpWith = fd.getAll("help_with");

    const payload = {
      contact_name: (fd.get("contactName") || "").toString().trim(),
      business_name: (fd.get("businessName") || "").toString().trim(),
      email: (fd.get("email") || "").toString().trim(),
      phone: phoneE164,
      location: (fd.get("location") || "").toString().trim(),
      company_size: fd.get("companySize"),
      services: helpWith,
      current_setup: (fd.get("currentSetup") || "").toString().trim() || null,
      goals: goals,
      budget: budget,
      timeline: timeline,
      extra_notes: (fd.get("extraNotes") || "").toString().trim() || null,
    };

    // Send OTP (Turnstile token + form for backend checks); the token is used up either way
    try { await sendOtp(phoneE164, cfToken, payload); } finally { spendToken(); }

    // Verify + submit (the dialog names the number the text went to)
    openOtpModal(phoneE164, phoneDisplay, payload, async (code) => {
      await verifyOtpAndSubmit(phoneE164, code, payload);
      toast("Inquiry sent", "We'll be in touch.", "good", 2500);
      window.location.href = "/sns-inquiry-success/";
    });

  } catch (err) {
    console.error("Submit failed:", err);
    const m = await friendlyError(err, "Something went wrong. Try again.");
    showMsg(`Not sent. ${m}`);
    toast("Not sent", m, "bad", 3500);
    failed = true;
  } finally {
    isSubmitting = false;
    submitBtn.disabled = false;
    if (failed) submitBtn.focus();
  }
});
