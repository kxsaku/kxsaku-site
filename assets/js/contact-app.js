// ===== CONFIG (edit these 2 lines) =====
const BUSINESS_EMAIL = "brandon.sns@proton.me";
const LINKEDIN_URL = "https://www.linkedin.com/in/brandon-ortiz-4b148326b/";

// Supabase Edge Function endpoint (you'll create this in step 2)
// Replace YOUR_PROJECT_REF with your Supabase project ref.
const CONTACT_ENDPOINT = "https://api.kxsaku.com/functions/v1/contact-email";
const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";

// ===== small helpers =====
const $ = (s) => document.querySelector(s);

function toast(title, msg, type="ok"){
  const t = $("#toast");
  const icon = $("#toastIcon");
  $("#toastTitle").textContent = title;
  $("#toastMsg").textContent = msg;

  t.dataset.type = type;

  // icon glyph by type
  icon.textContent = type === "ok" ? "\u2713" : (type === "warn" ? "!" : "\u00d7");

  t.classList.add("on");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.remove("on"), 3000);
}


// ===== nav/contact setup =====
$("#year").textContent = new Date().getFullYear();

$("#emailText").textContent = BUSINESS_EMAIL;
$("#emailBtn").href = `mailto:${BUSINESS_EMAIL}`;

$("#linkedinText").textContent = LINKEDIN_URL.replace(/^https?:\/\//, "");
$("#linkedinBtn").href = LINKEDIN_URL;

// mailto fallback button
$("#mailtoFallback").addEventListener("click", () => {
  const subject = encodeURIComponent($("#subject").value || "SNS Inquiry");
  const body = encodeURIComponent($("#message").value || "");
  window.location.href = `mailto:${BUSINESS_EMAIL}?subject=${subject}&body=${body}`;
});

// ===== reveal-on-scroll =====
const io = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if(e.isIntersecting){
      e.target.classList.add("on");
      io.unobserve(e.target);
    }
  });
}, { threshold: 0.14 });

document.querySelectorAll(".reveal").forEach(el => io.observe(el));

// Turnstile CAPTCHA state
let turnstileToken = null;
window.onTurnstileSuccess = function(token) { turnstileToken = token; };
window.onTurnstileExpired = function() { turnstileToken = null; };

// Turnstile tokens are single-use (contact-email rejects a used one): after every send attempt the
// stored token is cleared and the widget reset, and the next send waits for the new token (the widget
// re-solves on its own in a second or two). Same pattern as the inquiry form.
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

let isSending = false;

// empty the fields and let the character counter catch up (it listens for input)
function clearFields(){
  $("#subject").value = "";
  $("#message").value = "";
  $("#message").dispatchEvent(new Event("input"));
}

// inline field errors: message under the field, aria-invalid, cleared as soon as the field is typed in
const FIELD_ERRORS = { subject: "Add a subject.", message: "Add a message." };
function setFieldError(id, on){
  const el = $("#" + id), errId = id + "Err";
  let err = document.getElementById(errId);
  if (on){
    if (!err){
      err = document.createElement("p");
      err.className = "field-err"; err.id = errId;
      el.parentNode.appendChild(err);
    }
    err.textContent = FIELD_ERRORS[id];
    el.setAttribute("aria-invalid", "true");
    el.setAttribute("aria-describedby", errId);
  } else {
    if (err) err.remove();
    el.removeAttribute("aria-invalid");
    el.removeAttribute("aria-describedby");
  }
}
["subject", "message"].forEach(id => {
  $("#" + id).addEventListener("input", () => { if ($("#" + id).value.trim()) setFieldError(id, false); });
});

// ===== form submit -> Supabase Edge Function =====
$("#contactForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isSending) return;

  const btn = $("#sendBtn");

  // Honeypot check — silently fake success for bots
  if ($("#website").value) {
    clearFields();
    toast("Sent", "Message delivered. I'll reply soon.", "ok");
    return;
  }

  const subject = $("#subject").value.trim();
  const message = $("#message").value.trim();

  setFieldError("subject", !subject);
  setFieldError("message", !message);
  if(!subject || !message){
    $(!subject ? "#subject" : "#message").focus();
    return;
  }

  isSending = true;
  btn.disabled = true;
  btn.style.opacity = ".8";
  btn.textContent = "Sending...";

  // Turnstile token (after an earlier send the widget is re-solving: give it a moment)
  const cfToken = await freshToken(4000);
  if (!cfToken) {
    isSending = false;
    btn.disabled = false;
    btn.style.opacity = "1";
    btn.textContent = "Send";
    toast("Warning: CAPTCHA required", "Please complete the verification.", "warn");
    return;
  }

  try{
    const res = await fetch(CONTACT_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "apikey": SUPABASE_ANON_KEY,
        "authorization": `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({
        subject,
        message,
        captcha_token: cfToken,
        page: window.location.href,
        userAgent: navigator.userAgent
      })
    });

    if(!res.ok){
      const txt = await res.text().catch(()=> "");
      throw new Error(txt || `HTTP ${res.status}`);
    }

    clearFields();
    toast("Sent", "Message delivered. I'll reply soon.", "ok");
  } catch(err){
    // If backend isn't configured yet, user can still contact via mailto.
    console.error(err);
    toast("Error: Not sent", "Send failed. Use the email button for now.", "err");
  } finally{
    spendToken();   // the token is used up whether the send worked or not
    isSending = false;
    btn.disabled = false;
    btn.style.opacity = "1";
    btn.textContent = "Send";
  }
});
