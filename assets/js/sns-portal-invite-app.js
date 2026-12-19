/* Create account from an invite (/sns-portal-invite/), one script for index.html and mobile.html.
   The invite email opens this page with the session tokens in the hash (#access_token=...&refresh_token=...),
   or with ?code= (PKCE). redirect.js keeps the hash when it sends a phone to mobile.html. */
(async () => {
  const { createClient } = supabase;
  const SUPABASE_URL = "https://api.kxsaku.com";
  const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const { friendlyError } = await import("/assets/js/sns-portal-common.js");

  const msg = document.getElementById("msg");
  const form = document.getElementById("form");
  const card = form.closest(".au-invite__card") || form;
  const dead = document.getElementById("inviteDead");
  const emailEl = document.getElementById("email");
  const pwEl = document.getElementById("pw");
  const pw2El = document.getElementById("pw2");
  const submitBtn = document.getElementById("submitBtn");
  const meterFill = document.getElementById("meterFill");
  const meterText = document.getElementById("meterText");
  const billingSame = document.getElementById("billing_same");
  const billingWrap = document.getElementById("billingWrap");
  const billingAddr = document.getElementById("billing_address");

  function showMsg(text, ok = false, focusEl) {
    msg.style.display = "block";
    msg.className = "msg " + (ok ? "ok" : "err");
    msg.textContent = text;
    if (focusEl) focusEl.focus();
    else if (!ok) msg.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function clearMsg() { msg.style.display = "none"; msg.textContent = ""; }

  // The link is dead: say so at the top instead of showing a form that cannot work
  function showDead() {
    card.style.display = "none";
    if (dead) {
      dead.hidden = false;
      dead.scrollIntoView({ block: "center" });
    }
  }

  billingSame.addEventListener("change", () => {
    billingWrap.style.display = billingSame.checked ? "none" : "block";
    billingAddr.required = !billingSame.checked;
  });

  function pwPolicy(pw) {
    return {
      lenOk: pw.length >= 7 && pw.length <= 30,
      upperOk: /[A-Z]/.test(pw),
      numOk: /[0-9]/.test(pw),
      specialOk: /[!@#$%^&*()]/.test(pw),
      allowedOk: /^[A-Za-z0-9!@#$%^&*()]+$/.test(pw),
    };
  }

  function updateMeter() {
    const p = pwPolicy(pwEl.value || "");
    const score = [p.lenOk, p.upperOk, p.numOk, p.specialOk, p.allowedOk].filter(Boolean).length;
    meterFill.style.width = Math.min(100, (score / 5) * 100) + "%";
    let color = "var(--p-red)";   /* portal red / amber / green on paper (tokens) */
    let label = "Weak";
    if (score >= 4) { color = "var(--green)"; label = "Strong"; }
    else if (score >= 3) { color = "var(--p-amber-ink)"; label = "Fine"; }
    meterFill.style.background = color;
    meterText.textContent = `${label} — Must be 7–30 chars; include 1 uppercase, 1 number, 1 special (!@#$%^&*()).`;
  }
  pwEl.addEventListener("input", updateMeter);

  async function inviteSession() {
    const hash = new URLSearchParams((location.hash || "").replace(/^#/, ""));
    const qs = new URLSearchParams(location.search || "");
    const access_token = hash.get("access_token") || qs.get("access_token");
    const refresh_token = hash.get("refresh_token") || qs.get("refresh_token");
    const code = qs.get("code");
    try {
      if (access_token && refresh_token) {
        const { data, error } = await sb.auth.setSession({ access_token, refresh_token });
        if (error) return null;
        history.replaceState({}, document.title, location.pathname);
        return data?.session || null;
      }
      if (code) {
        const { data, error } = await sb.auth.exchangeCodeForSession(code);
        if (error) return null;
        history.replaceState({}, document.title, location.pathname);
        return data?.session || null;
      }
      // reloading the page after the tokens were cleaned from the address: the session is already stored
      const { data } = await sb.auth.getSession();
      return data?.session || null;
    } catch (_) {
      return null;
    }
  }

  async function autofillFromInquiry(email) {
    const { data, error } = await sb
      .from("inquiries")
      .select("contact_name,business_name,phone")
      .eq("email", email)
      .order("created_at", { ascending: false })
      .limit(1);
    if (!error && data && data[0]) {
      const row = data[0];
      const set = (id, v) => { const el = document.getElementById(id); if (el && !el.value) el.value = v || ""; };
      set("contact_name", row.contact_name);
      set("business_name", row.business_name);
      set("phone", row.phone);
    }
  }

  const session = await inviteSession();
  if (!session?.user?.email) {
    showDead();
    return;
  }
  emailEl.value = session.user.email;
  autofillFromInquiry(session.user.email);

  // Turnstile CAPTCHA state
  let turnstileToken = null;
  window.onTurnstileSuccess = function (token) { turnstileToken = token; };
  window.onTurnstileExpired = function () { turnstileToken = null; };

  let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    clearMsg();

    const pw = pwEl.value || "";
    const pw2 = pw2El.value || "";
    const p = pwPolicy(pw);
    if (!pw) return showMsg("Enter a password.", false, pwEl);
    if (!p.allowedOk) return showMsg("Password has invalid characters. Use only letters, numbers, and !@#$%^&*().", false, pwEl);
    if (!(p.lenOk && p.upperOk && p.numOk && p.specialOk)) return showMsg("Password does not meet requirements.", false, pwEl);
    if (pw !== pw2) return showMsg("Passwords do not match.", false, pw2El);

    const val = (id) => document.getElementById(id).value.trim();
    const contact_name = val("contact_name");
    const business_name = val("business_name");
    const phone = val("phone");
    const business_location = val("business_location");
    const mailing_address = val("mailing_address");
    const billing_address = billingSame.checked ? mailing_address : (billingAddr.value || "").trim();
    const missing = [["contact_name", contact_name], ["business_name", business_name], ["business_location", business_location],
      ["mailing_address", mailing_address], ["billing_address", billing_address]].find(([, v]) => !v);
    if (missing) {
      const el = document.getElementById(missing[0]);
      return showMsg("Please fill in all required fields (business + addresses).", false, el && el.offsetParent ? el : null);
    }

    const cfToken = turnstileToken || (typeof turnstile !== "undefined" ? turnstile.getResponse() : null);
    if (!cfToken) return showMsg("Please complete the CAPTCHA verification.");

    busy = true;
    submitBtn.disabled = true;
    try {
      const { data: s, error: sErr } = await sb.auth.getSession();
      if (sErr) throw sErr;
      const user = s?.session?.user;
      if (!user) { showDead(); return; }

      const { error: pwErr } = await sb.auth.updateUser({ password: pw });
      if (pwErr) throw pwErr;

      const { error: profErr } = await sb
        .from("client_profiles")
        .upsert({ user_id: user.id, email: user.email, contact_name, business_name, phone, business_location, mailing_address, billing_address },
          { onConflict: "user_id" });
      if (profErr) throw profErr;

      showMsg("Account created. Redirecting to dashboard…", true);
      setTimeout(() => { window.location.href = "/sns-dashboard/"; }, 900);
    } catch (err) {
      console.error(err);
      showMsg(await friendlyError(err, "The account was not created. Try again."));
      busy = false;
      submitBtn.disabled = false;
    }
  });
})();
