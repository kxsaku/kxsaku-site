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
  // Hovering holds it (time left is kept), a click or tap dismisses it. Only three show at once (inquiry.css).
  let left = ms, t0 = Date.now(), gone = false;
  let timer = setTimeout(out, left);
  function out() {
    if (gone) return;
    gone = true;
    clearTimeout(timer);
    el.classList.add("out");
    setTimeout(() => el.remove(), 160);
  }
  el.addEventListener("pointerenter", (e) => { if (e.pointerType !== "mouse" || gone) return; clearTimeout(timer); left -= Date.now() - t0; });
  el.addEventListener("pointerleave", (e) => { if (e.pointerType !== "mouse" || gone) return; t0 = Date.now(); timer = setTimeout(out, Math.max(800, left)); });
  el.addEventListener("click", out);
};

// An inline message is written in place: the box never leaves the layout for a frame, so nothing below it jumps.
// The same text twice in a row gets a zero-width space so role="alert" reads it again, and the entrance replays.
function writeMsg(el, cls, text, after) {
  const same = el._last === text;   // the last text written, even if it was cleared since
  el._zw = same ? !el._zw : false;
  el._last = text;
  el.className = cls;
  el.textContent = el._zw ? text + "\u200B" : text;
  el.style.display = "block";
  el.style.setProperty("animation", "none", "important");   // beats the reduced-motion !important fade too
  void el.offsetWidth;
  el.style.removeProperty("animation");
  if (after) after();
}
function hideMsg(el) {
  el.style.display = "none";
}

function showMsg(text, isError = true) {
  writeMsg(msgEl, `msg ${isError ? 'error' : 'success'}`, text);
}
function clearMsg() {
  hideMsg(msgEl);
}

// OTP
const otpModal = document.getElementById("otpModal");
const otpCode = document.getElementById("otpCode");
const otpCancel = document.getElementById("otpCancel");
const otpVerify = document.getElementById("otpVerify");
const otpResend = document.getElementById("otpResend");
const otpMsg = document.getElementById("otpMsg");

function otpShowMsg(text, isErr) {
  writeMsg(otpMsg, `otp-msg ${isErr ? 'bad' : 'good'}`, text);
}
function otpClearMsg() {
  hideMsg(otpMsg);
  otpMsg.className = "otp-msg";
}

// Six slots draw what the one real input holds (index.html .otp-slots); the input keeps the typing, paste and SMS autofill
const otpSlots = document.querySelector(".otp-slots");
const otpSlotEls = otpSlots ? Array.from(otpSlots.querySelectorAll("i")) : [];
function otpPaint() {
  const v = (otpCode.value || "").replace(/\D/g, "").slice(0, 6);
  if (otpCode.value !== v) otpCode.value = v;
  if (otpSlots) otpSlots.classList.remove("is-bad", "is-ok");
  otpSlotEls.forEach((slot, i) => {
    slot.classList.toggle("is-filled", i < v.length);
    slot.classList.toggle("is-next", i === v.length);   // none once all six are in
    if (slot.textContent !== (v[i] || "")) {
      slot.textContent = "";
      if (v[i]) { const d = document.createElement("span"); d.textContent = v[i]; slot.appendChild(d); }
    }
  });
  return v;
}

// Resend waits 30 s after each text, and says so in words (the server still limits resends on its own)
let otpTimer = 0;
function otpCooldown(sec) {
  clearInterval(otpTimer);
  let n = sec;
  const paint = () => { otpResend.textContent = n > 0 ? `Resend code in ${n} s` : "Resend code"; otpResend.disabled = n > 0; };
  paint();
  otpTimer = setInterval(() => { n--; paint(); if (n <= 0) clearInterval(otpTimer); }, 1000);
}
function otpCooldownStop() {
  clearInterval(otpTimer);
  otpResend.textContent = "Resend code";
  otpResend.disabled = false;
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
  otpPaint();
  otpClearMsg();
  otpCooldown(30);
  if (window.SNS) SNS.btn(otpVerify, "idle");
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
    const digits = otpPaint();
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
    otpCooldownStop();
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
    let sent = false;
    try {
      await onVerify(code);
      // the inquiry is in and the success page is loading: the six slots go green in turn, the button shows done
      sent = true;
      if (otpSlots) otpSlots.classList.add("is-ok");
      if (window.SNS) SNS.btn(otpVerify, "done");
    } catch (e) {
      if (otpSlots) otpSlots.classList.add("is-bad");
      otpShowMsg(await friendlyError(e, "That code did not work. Check it and try again."), true);
      otpCode.focus();
      otpCode.select();
    } finally {
      verifying = false;
      if (!sent) otpVerify.disabled = false;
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
      otpCooldown(30);
    } catch (e) {
      const m = await friendlyError(e, "");
      otpShowMsg(m ? `The code was not resent. ${m}` : "The code was not resent. Try again in a minute.", true);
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
    if (data && data.error) {
      const err = new Error(data.error);
      if (Array.isArray(data.fields)) err.fields = data.fields;   // which form fields the server turned down
      throw err;
    }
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

// Back/Forward can bring this page back from memory after the inquiry went through: the code sheet would still be open
// with its green slots. Close it, and let a new send start (site.js already puts the buttons back to idle).
if (window.SNS) SNS.onRestore(() => {
  isSubmitting = false;
  if (otpCleanup) otpCleanup();
  otpCode.value = "";
  otpPaint();
});

// The server names the fields it turned down (inquiry-otp "fields"); the first one, in form order, gets the message and focus
const SERVER_FIELDS = { contact_name: "contactName", business_name: "businessName", email: "email", phone: "phone",
  location: "location", company_size: "companySize", services: "helpWith", goals: "goals", budget: "budget",
  timeline: "timeline", current_setup: "currentSetup", extra_notes: "extraNotes" };
function focusServerField(fields, message) {
  const els = (fields || []).map(f => document.getElementById(SERVER_FIELDS[f] || "")).filter(Boolean);
  if (!els.length) return false;
  els.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1);
  const el = els[0];
  const panel = el.closest(".step-panel");
  const step = panel ? +panel.dataset.panel : 3;
  if (panel && !panel.classList.contains("active") && typeof window.goStep === "function") window.goStep(step);
  if (el.id === "helpWith") {
    el.classList.add("is-invalid");
    const first = el.querySelector("input");
    if (first) first.focus();
  } else {
    setFieldError(el, message);
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "center", behavior: prefersReducedMotion.matches ? "auto" : "smooth" });
  }
  return true;
}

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
      // Optional text-message consent; the box's value is the wording version the visitor saw.
      sms_consent: fd.get("smsConsent") !== null,
      sms_consent_version: fd.get("smsConsent") ? String(fd.get("smsConsent")) : null,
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
    failed = !focusServerField(err && err.fields, m);
  } finally {
    isSubmitting = false;
    submitBtn.disabled = false;
    if (failed) submitBtn.focus();
  }
});
