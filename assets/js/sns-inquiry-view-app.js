    /**************************************************************
     * REQUIRED: Paste your Supabase details below
     **************************************************************/
    const SUPABASE_URL = "https://api.kxsaku.com";
    const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
    /**************************************************************/

    const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    // One script for both layouts: index.html (desktop) and mobile.html (phone, drawer menu).
    const commonP = import("/assets/js/sns-portal-common.js").catch(() => null);
    async function friendly(e, fallback){
      const c = await commonP;
      return c ? c.friendlyError(e, fallback) : (e?.message || fallback || "Something went wrong. Try again.");
    }
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    async function checkIsAdmin(userId) {
      const { data } = await sb.from("user_profiles").select("is_admin").eq("user_id", userId).maybeSingle();
      return data?.is_admin === true;
    }

    const whoami = document.getElementById("whoami");
    const logoutBtn = document.getElementById("logoutBtn");
    const errEl = document.getElementById("err");
    const content = document.getElementById("content");

    const loginOverlay = document.getElementById("loginOverlay");
    const loginBtn = document.getElementById("loginBtn");
    const loginEmail = document.getElementById("loginEmail");
    const loginPass = document.getElementById("loginPass");
    const loginErr = document.getElementById("loginErr");
    const loginHint = document.getElementById("loginHint");

    function showErr(msg) { errEl.style.display = "block"; errEl.textContent = msg; }
    function clearErr() { errEl.style.display = "none"; errEl.textContent = ""; }

    function showLogin(msg) {
      loginOverlay.style.display = "flex";
      loginErr.style.display = "none";
      loginErr.textContent = "";
      loginHint.textContent = msg || "";
    }
    function hideLogin() { loginOverlay.style.display = "none"; }

    function sanitize(s) {
      return (s ?? "").toString().replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;" }[m]));
    }

    function fmtDate(iso) {
      const d = new Date(iso);
      return d.toLocaleString(undefined, { year:"numeric", month:"short", day:"2-digit", hour:"2-digit", minute:"2-digit" });
    }

    function qp(name) {
      const u = new URL(location.href);
      return u.searchParams.get(name);
    }

    const inquiryId = qp("id");




    async function requireAdminSession() {
      const { data: { user } } = await sb.auth.getUser();

      if (!user) {
        whoami.textContent = "Not signed in";
        if (logoutBtn) logoutBtn.style.display = "none";
        showLogin("Sign in to view this inquiry.");
        return null;
      }

      if (!(await checkIsAdmin(user.id))) {
        // a client's own session is left alone; they just cannot see this page
        whoami.textContent = "Not an admin account";
        whoami.title = user.email || "";
        if (logoutBtn) logoutBtn.style.display = "none";
        if (loginOverlay.style.display !== "flex") showLogin("This account is not an admin. Sign in with your admin email.");
        return null;
      }

      whoami.textContent = "Signed in: " + user.email;
      whoami.title = user.email;
      if (logoutBtn) logoutBtn.style.display = "inline-flex";
      hideLogin();
      return user;
    }

    let current = null;

    function setText(id, value) {
      document.getElementById(id).textContent = value || "-";
    }
    // email and phone are links on every device (a phone calls or writes straight from here); built as nodes, never HTML
    function setLink(id, value, href) {
      const el = document.getElementById(id);
      if (!value) { el.textContent = "-"; return; }
      const a = document.createElement("a");
      a.href = href;
      a.textContent = value;
      el.replaceChildren(a);
    }
    function titleCase(v) {
      const t = String(v || "");
      return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
    }

    async function loadInquiry() {
      clearErr();
      content.style.display = "none";

      const user = await requireAdminSession();
      if (!user) return;

      if (!inquiryId) {
        showErr("No inquiry selected: this link has no inquiry id. Open an inquiry from the inquiries list.");
        return;
      }
      if (!UUID_RE.test(inquiryId)) {
        showErr("This link does not point to an inquiry. Open the inquiry from the inquiries list.");
        return;
      }

      const { data, error } = await sb
        .from("inquiries")
        .select("*")
        .eq("id", inquiryId)
        .single();

      if (error || !data) {
        showErr("This inquiry could not be loaded. It may have been deleted; go back to the inquiries list, or use Refresh to try again.");
        return;
      }

      // Populate internal notes (NOW data exists)
      const notesBoxEl = document.getElementById("notesBox");
      if (notesBoxEl) notesBoxEl.value = data.notes || "";


      current = data;

      setText("createdAt", fmtDate(data.created_at));
      setText("status", titleCase(data.status || "assigned"));
      setText("priority", ({ red: "High", yellow: "Medium", green: "Low" })[data.priority_flag] || "None");   // priority in words; the stored value is unchanged

      setText("contactName", data.contact_name);
      setText("businessName", data.business_name);
      setLink("email", data.email, "mailto:" + (data.email || ""));
      setLink("phone", data.phone, "tel:" + String(data.phone || "").replace(/[^+\d]/g, ""));

      setText("location", data.location);
      setText("companySize", data.company_size);

      const c = await commonP;
      const services = c ? c.serviceLabels(data.services) : (Array.isArray(data.services) ? data.services.join(", ") : (data.services || ""));
      setText("services", services);

      setText("currentSetup", data.current_setup);
      setText("goals", data.goals);

      setText("budget", c ? c.budgetLabel(data.budget) : data.budget);       // the form's own labels, not its codes
      setText("timeline", c ? c.timelineLabel(data.timeline) : data.timeline);

      setText("extraNotes", data.extra_notes);

      content.style.display = "block";
    }

    // status / priority: the buttons wait while the change saves (no double send), and a failure is said
    // next to them, where the admin is looking, not at the top of the page
    const actBtns = () => document.querySelectorAll(".iv-actions .p-btn");
    const actErr = document.getElementById("actErr");
    let updating = false;
    function showActErr(msg) {
      if (!actErr) { showErr(msg); errEl.scrollIntoView({ block: "center" }); return; }
      actErr.style.display = "block";
      actErr.textContent = msg;
    }
    async function updateInquiry(patch) {
      if (updating) return;
      // locked before the session check: that check goes to the network, and a second tap must not slip past
      updating = true;
      actBtns().forEach(b => b.disabled = true);
      clearErr();
      if (actErr) { actErr.style.display = "none"; actErr.textContent = ""; }
      try {
        const user = await requireAdminSession();
        if (!user) return;
        const { error } = await sb.from("inquiries").update(patch).eq("id", inquiryId);
        if (error) { showActErr(await friendly(error)); return; }
        await loadInquiry();
      } catch (e) {
        showActErr(await friendly(e));
      } finally {
        updating = false;
        actBtns().forEach(b => b.disabled = false);
      }
    }

    async function deleteInquiry() {
      clearErr();
      const user = await requireAdminSession();
      if (!user) return;

      const ok = confirm("Delete this inquiry? This cannot be undone.");
      if (!ok) return;

      const { error } = await sb.from("inquiries").delete().eq("id", inquiryId);
      if (error) { showActErr("Delete failed. " + await friendly(error)); return; }

      location.href = "/sns-admin/";
    }

    document.getElementById("markWorkingBtn").addEventListener("click", () => updateInquiry({ status: "working" }));
    document.getElementById("markCompletedBtn").addEventListener("click", () => updateInquiry({ status: "completed" }));
    document.getElementById("resetAssignedBtn").addEventListener("click", () => updateInquiry({ status: "assigned" }));

    document.getElementById("flagRedBtn").addEventListener("click", () => updateInquiry({ priority_flag: "red" }));
    document.getElementById("flagYellowBtn").addEventListener("click", () => updateInquiry({ priority_flag: "yellow" }));
    document.getElementById("flagGreenBtn").addEventListener("click", () => updateInquiry({ priority_flag: "green" }));
    document.getElementById("flagClearBtn").addEventListener("click", () => updateInquiry({ priority_flag: "none" }));


    document.getElementById("refreshBtn").addEventListener("click", loadInquiry);

// Only enable delete if you actually added <button id="deleteBtn">
const del = document.getElementById("deleteBtn");
if (del) del.addEventListener("click", deleteInquiry);

const notesBoxEl = document.getElementById("notesBox");
const saveNotesBtn = document.getElementById("saveNotesBtn");
const notesOk = document.getElementById("okBox");
const notesErr = document.getElementById("errBox");

function notesShowErr(msg){
  if (!notesErr) return;
  notesErr.style.display = "block";
  notesErr.textContent = msg;
}
function notesClearErr(){
  if (!notesErr) return;
  notesErr.style.display = "none";
  notesErr.textContent = "";
}
function notesShowOk(msg){
  if (!notesOk) return;
  notesOk.style.display = "block";
  notesOk.textContent = msg;
  setTimeout(() => (notesOk.style.display = "none"), 1400);
}

if (saveNotesBtn && notesBoxEl) {
  saveNotesBtn.addEventListener("click", async () => {
    notesClearErr();

    const user = await requireAdminSession();
    if (!user) return;

    if (!inquiryId) { notesShowErr("Missing inquiry id."); return; }

    saveNotesBtn.disabled = true;
    saveNotesBtn.style.opacity = "0.6";

    const newNotes = notesBoxEl.value || "";

    const { data, error } = await sb
      .from("inquiries")
      .update({ notes: newNotes })
      .eq("id", inquiryId)
      .select("notes")
      .single();

    saveNotesBtn.disabled = false;
    saveNotesBtn.style.opacity = "1";

    if (error) {
      notesShowErr("Save notes failed. " + await friendly(error));
      return;
    }

    // keep textarea consistent with DB response
    notesBoxEl.value = data?.notes || "";
    notesShowOk("Notes saved.");
  });
}


    let signingIn = false;
    async function doSignIn() {
      if (signingIn) return;
      loginErr.style.display = "none";
      loginErr.textContent = "";
      const email = loginEmail.value.trim();
      const password = loginPass.value;
      const fail = (m, el) => { loginErr.style.display = "block"; loginErr.textContent = m; if (el) el.focus(); };
      if (!email || !password) return fail("Enter your email and password.", !email ? loginEmail : loginPass);
      signingIn = true;
      loginBtn.disabled = true;
      try {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        await loadInquiry();
      } catch (e) {
        fail(/invalid login credentials/i.test(e?.message || "") ? "That email and password don't match. Check them and try again." : await friendly(e, "Sign-in failed. Try again."));
      } finally {
        signingIn = false;
        loginBtn.disabled = false;
      }
    }
    // Enter in either field (the phone keyboard's Go key) signs in
    loginBtn.addEventListener("click", doSignIn);
    [loginEmail, loginPass].forEach(el => el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSignIn(); } }));
    loginEmail.setAttribute("enterkeyhint", "next");
    loginPass.setAttribute("enterkeyhint", "go");

    // Log out: same as the inquiries list (sign out, then the page re-checks and shows the sign-in box)
    if (logoutBtn) logoutBtn.addEventListener("click", async () => {
  document.querySelector(".p-drawer.open .p-drawer__head .p-iconbtn")?.click();   // phone: close the menu first
      const { error } = await sb.auth.signOut();
      if (error) await sb.auth.signOut({ scope: "local" });   // server unreachable: still end the session on this device
      logoutBtn.style.display = "none";
      whoami.textContent = "Not signed in";
      content.style.display = "none";
      showLogin("Signed out. Sign in to view this inquiry.");
    });

    sb.auth.onAuthStateChange(() => { loadInquiry(); });

    loadInquiry();
