import { createClient } from "/vendor/supabase-esm.js";

// Keep your current values (as you already had working before)
const supabaseUrl = "https://api.kxsaku.com";
const supabaseAnonKey = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const form = document.getElementById("sns-inquiry-form");
const msgEl = document.getElementById("sns-message");
const submitBtn = document.getElementById("submitBtn");

const toasts = document.getElementById("toasts");
function toast(title, message, type="good", ms=3000){
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `
    <div class="ic">
      ${type === "good"
        ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M18 6L6 18M6 6l12 12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      }
    </div>
    <div>
      <h4>${type === "bad" ? "Error: " : ""}${title}</h4>
      <p>${message}</p>
    </div>
  `;
  toasts.appendChild(el);

  window.setTimeout(() => {
    el.classList.add("fade");
    window.setTimeout(() => el.remove(), 320);
  }, ms);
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

/* ===== Field checks (same required fields and wording as the desktop form) ===== */
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
// same rule as the server (inquiry-otp): at least two letters after the last dot
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FAKE_PHONES = new Set([
  "0000000000","1111111111","2222222222","3333333333","4444444444",
  "5555555555","6666666666","7777777777","8888888888","9999999999",
  "1234567890",
]);
const PHONE_MSG = "Enter a valid 10-digit US phone number.";
const SERVICES_MSG = "Pick at least one option to continue.";
// In page order: the first problem found is the first one on screen
const CONTACT_FIELDS = ["contactName", "businessName", "email", "phone", "location", "companySize"];
const DETAIL_FIELDS = [
  ["goals", "Please describe your network goals."],
  ["budget", "Please select a budget range."],
  ["timeline", "Please select a timeline."],
];

function phoneDigits(raw){
  let d = String(raw || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d;
}

function fieldLabel(el){
  const label = el.id && document.querySelector(`label[for="${el.id}"]`);
  // the label text without its required star or "(optional)" note
  return label ? label.textContent.replace(/\(optional\)/i, "").replace(/\*\s*$/, "").trim() : "this field";
}

function describedBy(el){
  return (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
}

// Error written under the field (p.p-error, id "<field>-err") and linked to it with aria-describedby
function clearFieldError(el){
  if (!el || !el.id) return;
  el.removeAttribute("aria-invalid");
  const errId = `${el.id}-err`;
  const err = document.getElementById(errId);
  if (err) err.remove();
  const ids = describedBy(el).filter(id => id !== errId);
  if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
  else el.removeAttribute("aria-describedby");
}

function setFieldError(el, msg){
  clearFieldError(el);
  el.setAttribute("aria-invalid", "true");
  const err = document.createElement("p");
  err.className = "p-error";
  err.id = `${el.id}-err`;
  err.textContent = msg;
  const wrap = el.closest(".p-field");
  const hint = wrap && wrap.querySelector(".p-hint");
  // after the control, ahead of any hint line
  if (hint && hint.parentNode === el.parentNode) hint.before(err);
  else el.after(err);
  el.setAttribute("aria-describedby", [...describedBy(el), err.id].join(" "));
}

// Services group: .is-invalid draws the red cards and the visible error line (inquiry.css, as on desktop);
// the same words go in a screen-reader-only p-error linked to the group
function clearGroupError(group){
  if (!group) return;
  group.classList.remove("is-invalid");
  clearFieldError(group);
}

function setGroupError(group, msg){
  clearGroupError(group);
  group.classList.add("is-invalid");
  const err = document.createElement("p");
  err.className = "p-error p-sr";
  err.id = `${group.id}-err`;
  err.textContent = msg;
  group.appendChild(err);
  group.setAttribute("aria-describedby", [...describedBy(group), err.id].join(" "));
}

function focusField(el, scrollTarget){
  el.focus({ preventScroll: true });
  (scrollTarget || el).scrollIntoView({ block: "center", behavior: reduceMotion.matches ? "auto" : "smooth" });
}

// Checks every required field, marks each problem in place, focuses the first. Returns the problem messages.
function validateForm(){
  const problems = [];
  const group = document.getElementById("helpWith");

  for (const id of CONTACT_FIELDS) {
    const el = document.getElementById(id);
    const v = (el.value || "").trim();
    let msg = "";
    if (!v) msg = `Please fill in ${fieldLabel(el)}.`;
    else if (id === "email" && !EMAIL_RE.test(v)) msg = "Enter a valid email address.";
    else if (id === "phone") {
      const d = phoneDigits(v);
      // US area codes never start with 0 or 1 (the server checks the same)
      if (d.length !== 10 || FAKE_PHONES.has(d) || !/^[2-9]/.test(d)) msg = PHONE_MSG;
    }
    if (msg) { setFieldError(el, msg); problems.push({ el, msg }); }
    else clearFieldError(el);
  }

  if (group) {
    if (!form.querySelector('input[name="help_with"]:checked')) {
      setGroupError(group, SERVICES_MSG);
      problems.push({ el: group.querySelector('input[name="help_with"]'), scroll: group, msg: SERVICES_MSG });
    } else clearGroupError(group);
  }

  for (const [id, text] of DETAIL_FIELDS) {
    const el = document.getElementById(id);
    if (!(el.value || "").trim()) { setFieldError(el, text); problems.push({ el, msg: text }); }
    else clearFieldError(el);
  }

  if (problems.length) focusField(problems[0].el, problems[0].scroll);
  return problems.map(p => p.msg);
}

// A corrected field drops its error state
function clearOnEdit(e){
  const el = e.target;
  if (el.name === "help_with") { clearGroupError(document.getElementById("helpWith")); return; }
  if (el.getAttribute && el.getAttribute("aria-invalid") === "true") clearFieldError(el);
}
form.addEventListener("input", clearOnEdit);
form.addEventListener("change", clearOnEdit);

function showInline(text, isError = true){
  msgEl.style.display = "block";
  msgEl.classList.toggle("bad", isError);
  msgEl.classList.toggle("good", !isError);
  msgEl.textContent = text;
}
function clearInline(){
  msgEl.style.display = "none";
  msgEl.textContent = "";
  msgEl.classList.add("bad");
  msgEl.classList.remove("good");
}

// OTP elements
const otpModal = document.getElementById("otpModal");
const otpCode = document.getElementById("otpCode");
const otpCancel = document.getElementById("otpCancel");
const otpVerify = document.getElementById("otpVerify");
const otpResend = document.getElementById("otpResend");
const otpMsg = document.getElementById("otpMsg");

function otpShowMsg(text, isErr){
  otpMsg.style.display = "block";
  otpMsg.classList.toggle("bad", !!isErr);
  otpMsg.classList.toggle("good", !isErr);
  otpMsg.textContent = text;
}
function otpClearMsg(){
  otpMsg.style.display = "none";
  otpMsg.textContent = "";
  otpMsg.classList.remove("bad","good");
}

function openOtpModal(phoneForResend, payload, onVerify){
  if (!otpModal || !otpCode || !otpCancel || !otpVerify || !otpResend || !otpMsg) {
    showInline("OTP UI failed to load. Refresh the page.", true);
    return;
  }

  otpModal.classList.add("open");
  otpModal.setAttribute("aria-hidden","false");
  otpCode.value = "";
  otpClearMsg();
  otpCode.focus();

  const cleanup = () => {
    otpModal.classList.remove("open");
    otpModal.setAttribute("aria-hidden","true");
    otpCancel.onclick = null;
    otpVerify.onclick = null;
    otpResend.onclick = null;
  };

  otpCancel.onclick = () => cleanup();

  otpVerify.onclick = async () => {
    const code = (otpCode.value || "").trim();
    if (!/^\d{6}$/.test(code)) {
      otpShowMsg("Enter the 6-digit code.", true);
      return;
    }
    otpVerify.disabled = true;
    try{
      await onVerify(code);
      cleanup();
    } catch(e){
      otpShowMsg(e?.message || "Verification failed.", true);
    } finally{
      otpVerify.disabled = false;
    }
  };

  otpResend.onclick = async () => {
    otpResend.disabled = true;
    try{
      // A new token if the widget has one ready; without one the server still allows a few resends
      // for a number that passed the check a moment ago
      const tok = await freshToken(8000);
      try { await sendOtp(phoneForResend, tok, payload); } finally { if (tok) spendToken(); }
      otpShowMsg("Code resent.", false);
      toast("Code resent", "Check your phone for the new 6-digit code.", "good", 2600);
    } catch(e){
      otpShowMsg(e?.message || "Failed to resend.", true);
      toast("Resend failed", "Use the email method or try again.", "bad", 3200);
    } finally{
      otpResend.disabled = false;
    }
  };
}

async function callOtpFunction(body){
  const res = await fetch(`${supabaseUrl}/functions/v1/inquiry-otp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "apikey": supabaseAnonKey,
      "Authorization": `Bearer ${supabaseAnonKey}`
    },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || "OTP request failed");
  }
  return data;
}

// The form goes with the code request, so the server turns down a bad form before any text is sent
async function sendOtp(phone, captcha_token, payload){
  await callOtpFunction({ action: "send", phone, captcha_token, payload });
}

async function verifyOtpAndSubmit(phone, code, payload){
  await callOtpFunction({ action: "check", phone, code, payload });
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isSubmitting) return;

  isSubmitting = true;
  submitBtn.disabled = true;
  clearInline();

  try {
    // Every required field first: nothing goes to the CAPTCHA or the network until the form is complete
    const problems = validateForm();
    if (problems.length) {
      const summary = problems.length === 1 ? problems[0] : `Fix the ${problems.length} highlighted fields above.`;
      showInline(summary, true);
      toast("Not sent", summary, "bad", 3600);
      return;
    }

    // Turnstile token (after an earlier try the widget is re-solving: give it a moment)
    const cfToken = await freshToken(4000);
    if (!cfToken) {
      showInline("Please complete the CAPTCHA verification.", true);
      toast("CAPTCHA required", "Complete the verification to continue.", "bad", 3500);
      return;
    }

    const fd = new FormData(form);

    // Phone (already checked above)
    const d = phoneDigits(fd.get("phone"));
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
      goals: (fd.get("goals") || "").toString().trim(),
      budget: fd.get("budget"),
      timeline: fd.get("timeline"),
      extra_notes: (fd.get("extraNotes") || "").toString().trim() || null,
    };

    // 1) Send OTP (Turnstile token + form for backend checks); the token is used up either way
    try { await sendOtp(phoneE164, cfToken, payload); } finally { spendToken(); }
    toast("Code sent", `Text sent to ${phoneDisplay}. Enter the 6-digit code.`, "good", 2800);

    // 2) Verify + submit
    openOtpModal(phoneE164, payload, async (code) => {
      await verifyOtpAndSubmit(phoneE164, code, payload);
      toast("Sent", "Inquiry submitted successfully.", "good", 2200);
      window.location.href = "/sns-inquiry-success/index.html";
    });

  } catch (err) {
    console.error("Inquiry submit failed:", err);
    showInline(`Not sent. ${err?.message || "Something went wrong; please try again."}`, true);
    toast("Not sent", err?.message || "Something failed sending your inquiry.", "bad", 3600);
  } finally {
    isSubmitting = false;
    submitBtn.disabled = false;
  }
});
