import { createClient } from "/vendor/supabase-esm.js";

const supabaseUrl = "https://api.kxsaku.com";
const supabaseAnonKey = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const form = document.getElementById("sns-inquiry-form");
const msgEl = document.getElementById("sns-message");
const submitBtn = document.getElementById("submitBtn");
const toastsEl = document.getElementById("toasts");

// Expose toast globally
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
    <div class="toast-text">
      <strong>${type === "bad" ? "Error: " : ""}${title}</strong>
      <span>${message}</span>
    </div>
  `;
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

function openOtpModal(phoneForResend, payload, onVerify) {
  otpModal.classList.add("open");
  otpModal.setAttribute("aria-hidden", "false");
  otpCode.value = "";
  otpClearMsg();
  setTimeout(() => otpCode.focus(), 100);

  const cleanup = () => {
    otpModal.classList.remove("open");
    otpModal.setAttribute("aria-hidden", "true");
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
    try {
      await onVerify(code);
      cleanup();
    } catch (e) {
      otpShowMsg(e?.message || "Verification failed.", true);
    } finally {
      otpVerify.disabled = false;
    }
  };

  otpResend.onclick = async () => {
    otpResend.disabled = true;
    try {
      // A new token if the widget has one ready; without one the server still allows a few resends
      // for a number that passed the check a moment ago
      const tok = await freshToken(8000);
      try { await sendOtp(phoneForResend, tok, payload); } finally { if (tok) spendToken(); }
      otpShowMsg("New code sent.", false);
      toast("Code resent", "Check your phone.", "good", 2600);
    } catch (e) {
      otpShowMsg(e?.message || "Failed to resend.", true);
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
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || "OTP request failed");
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

  // Honeypot check — silently fake success for bots
  if (document.getElementById("website").value) {
    toast("Inquiry sent", "We'll be in touch.", "good", 2500);
    window.location.href = "/sns-inquiry-success/index.html";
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
    toast("Code sent", `Text sent to ${phoneDisplay}`, "good", 3000);

    // Verify + submit
    openOtpModal(phoneE164, payload, async (code) => {
      await verifyOtpAndSubmit(phoneE164, code, payload);
      toast("Inquiry sent", "We'll be in touch.", "good", 2500);
      window.location.href = "/sns-inquiry-success/index.html";
    });

  } catch (err) {
    console.error("Submit failed:", err);
    showMsg(`Not sent. ${err?.message || "Something went wrong; please try again."}`);
    toast("Not sent", err?.message || "Something went wrong.", "bad", 3500);
  } finally {
    isSubmitting = false;
    submitBtn.disabled = false;
  }
});
