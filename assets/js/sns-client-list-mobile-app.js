    /**************************************************************
     * Supabase (matches your other SNS pages)
     **************************************************************/
    const SUPABASE_URL = "https://api.kxsaku.com";
    const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
    /**************************************************************/

    const sb = window.__snsSb = window.__snsSb || window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);   // shared with sns-billing-app.js: one auth client per page
    const commonP = import("/assets/js/sns-portal-common.js").catch(() => null);
    async function friendly(e, fallback){
      const c = await commonP;
      return c ? c.friendlyError(e, fallback) : (e?.message || fallback || "Something went wrong. Try again.");
    }
    const telHref = (v) => "tel:" + String(v || "").replace(/[^+\d]/g, "");

    async function checkIsAdmin(userId) {
      const { data } = await sb.from("user_profiles").select("is_admin").eq("user_id", userId).maybeSingle();
      return data?.is_admin === true;
    }

    const whoami = document.getElementById("whoami");
    const logoutBtn = document.getElementById("logoutBtn");
    const refreshBtn = document.getElementById("refreshBtn");
    const errBox = document.getElementById("errBox");
    const okBox = document.getElementById("okBox");
    const summaryPill = document.getElementById("summaryPill");
    const listEl = document.getElementById("list");
    const searchBox = document.getElementById("searchBox");
    const chips = document.getElementById("chips");

    const sheet = document.getElementById("sheet");
    const sheetClose = document.getElementById("sheetClose");
    const closeBtn2 = document.getElementById("closeBtn2");
    const sheetSub = document.getElementById("sheetSub");
    const sheetGrid = document.getElementById("sheetGrid");
    const copyJsonBtn = document.getElementById("copyJsonBtn");

    const loginOverlay = document.getElementById("loginOverlay");
    const loginBtn = document.getElementById("loginBtn");
    const loginEmail = document.getElementById("loginEmail");
    const loginPass = document.getElementById("loginPass");
    const loginErr = document.getElementById("loginErr");
    const loginHint = document.getElementById("loginHint");
    const loginCloseBtn = document.getElementById("loginCloseBtn");

    let allClients = [];
    let activeFilter = "all";
    let selectedClient = null;

    function showErr(msg){ errBox.style.display="block"; errBox.textContent = msg; }
    function clearErr(){ errBox.style.display="none"; errBox.textContent = ""; }
    function showOk(msg){ okBox.style.display="block"; okBox.textContent = msg; setTimeout(() => okBox.style.display="none", 1800); }

    function sanitize(str){
      return String(str ?? "")
        .replaceAll("&","&amp;")
        .replaceAll("<","&lt;")
        .replaceAll(">","&gt;")
        .replaceAll('"',"&quot;")
        .replaceAll("'","&#039;");
    }
    function includesCI(hay, needle){
      return (hay ?? "").toString().toLowerCase().includes((needle ?? "").toString().toLowerCase());
    }

    function fmtDateTime(ts){
      if (!ts) return "—";
      try{ return new Date(ts).toLocaleString(); }catch{ return "—"; }
    }
    function fmtMoneyCents(cents, currency){
      if (cents == null) return "—";
      const cur = (currency || "usd").toUpperCase();
      const dollars = Number(cents) / 100;
      try{ return new Intl.NumberFormat(undefined, { style:"currency", currency: cur }).format(dollars); }
      catch{ return `${dollars.toFixed(2)} ${cur}`; }
    }

    function dotClass(cat){
      if (cat === "active") return "dot-green";
      if (cat === "trialing") return "dot-blue";
      if (cat === "inactive") return "dot-yellow";
      if (cat === "never") return "dot-gray";
      return "dot-gray";
    }
    function labelCat(cat){
      if (cat === "active") return "Active";
      if (cat === "trialing") return "Trialing";
      if (cat === "inactive") return "Inactive";
      if (cat === "never") return "Never purchased";
      const t = (cat || "unknown").toString();
      return t.charAt(0).toUpperCase() + t.slice(1);
    }
    // status chip (colour plus the word)
    function chipClass(cat){
      if (cat === "active") return "p-chip--ok";
      if (cat === "trialing") return "p-chip--info";
      if (cat === "inactive") return "p-chip--warn";
      return "p-chip--muted";
    }

    async function callEdge(fnName, payload = {}){
      const { data: sess } = await sb.auth.getSession();
      const token = sess?.session?.access_token;
      if (!token) throw new Error("Not logged in.");

      let res;
      try{
        res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
          method: "POST",
          headers: { "Content-Type":"application/json", "Authorization": `Bearer ${token}` },
          body: JSON.stringify(payload),
        });
      }catch(fetchErr){
        throw new Error(await friendly(fetchErr));
      }

      const j = await res.json().catch(() => null);
      if (!res.ok || !j) throw new Error((j && j.error) || (res.status === 429 ? "Too many tries. Wait a minute, then try again." : "The server had a problem. Try again in a minute."));
      return j;
    }

    function lock(isLocked, hintMsg){
      if (isLocked){
        loginOverlay.style.display = "flex";
        loginErr.style.display = "none";
        loginErr.textContent = "";
        loginHint.textContent = hintMsg || "";
        document.getElementById("mainCard").style.display = "none";
      } else {
        loginOverlay.style.display = "none";
        document.getElementById("mainCard").style.display = "block";
      }
    }

    async function ensureAdminOrShowLogin(){
      const { data: sess } = await sb.auth.getSession();
      const session = sess?.session;

      if (!session){
        logoutBtn.style.display = "none";
        lock(true);
        return;
      }

      whoami.textContent = `Signed in: ${session.user?.email || "—"}`;
      whoami.title = session.user?.email || "";

      if (!(await checkIsAdmin(session.user.id))){
        // a client's own session is left alone; they just cannot see this page
        whoami.textContent = "Not an admin account";
        logoutBtn.style.display = "none";
        lock(true, "This account is not an admin. Sign in with your admin email.");
        return;
      }
      logoutBtn.style.display = "";

      lock(false);
    }

    async function login(){
      loginErr.style.display = "none";
      loginErr.textContent = "";

      const email = (loginEmail.value || "").trim();
      const pass = (loginPass.value || "").trim();
      if (!email || !pass){
        loginErr.style.display = "block";
        loginErr.textContent = "Enter email and password.";
        return;
      }

      loginBtn.disabled = true;
      try{
        const { error } = await sb.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;

        await ensureAdminOrShowLogin();
        if (loginOverlay.style.display === "none"){
          await loadClients();
          showOk("Signed in.");
        }
      }catch(e){
        loginErr.style.display = "block";
        loginErr.textContent = /invalid login credentials/i.test(e?.message || "") ? "That email and password don't match. Check them and try again." : await friendly(e, "Sign-in failed. Try again.");
      }finally{
        loginBtn.disabled = false;
      }
    }

    async function logout(){
      document.getElementById("closeMenu")?.click();   // the menu closes; the sign-in box takes over
      const { error } = await sb.auth.signOut();
      if (error) await sb.auth.signOut({ scope: "local" });   // offline: still end the session on this phone
      whoami.textContent = "Not signed in";
      logoutBtn.style.display = "none";
      allClients = [];
      render();
      lock(true);
    }

    // Refresh shows a spinner (its width held), then says Updated for a moment. The first load says nothing: a
    // "Refreshed." line that came and went 1.8 s later moved the whole list twice.
    let loadingClients = false;
    async function loadClients(e){
      if (loadingClients) return;
      loadingClients = true;
      const manual = !!(e && e.type === "click");
      clearErr();
      const kit = window.SNS;   // decided once: the first load can start before site.js has run
      if (kit) SNS.btn(refreshBtn, "busy");
      else { refreshBtn.disabled = true; refreshBtn.textContent = "Refreshing…"; }
      let ok = false;
      try{
        const data = await callEdge("admin-client-list", {});
        allClients = Array.isArray(data?.clients) ? data.clients : [];
        render();
        ok = true;
        if (manual && !kit) showOk("Refreshed.");
      }catch(e){
        showErr("Clients did not load. " + (e?.message || String(e)));
      }finally{
        loadingClients = false;
        if (kit) {
          if (ok && manual) SNS.btn(refreshBtn, "done", "Updated", 1500); else SNS.btn(refreshBtn, "idle");
        } else { refreshBtn.disabled = false; refreshBtn.textContent = "Refresh"; }
      }
    }

    function applyFilters(){
      const q = (searchBox.value || "").trim().toLowerCase();

      let items = allClients.map(x => ({
        profile: x?.profile || {},
        subscription: x?.subscription || {},
        raw: x
      }));

      if (activeFilter !== "all"){
        items = items.filter(x => (x.subscription?.category || "unknown") === activeFilter);
      }

      if (q){
        items = items.filter(x => {
          const p = x.profile || {};
          const s = x.subscription || {};
          return (
            includesCI(p.full_name, q) ||
            includesCI(p.name, q) ||
            includesCI(p.business_name, q) ||
            includesCI(p.phone, q) ||
            includesCI(p.email, q) ||
            includesCI(s.category, q) ||
            includesCI(s.status, q)
          );
        });
      }

      return items;
    }

    function render(){
      const items = applyFilters();
      summaryPill.textContent = `${items.length} client${items.length === 1 ? "" : "s"}`;

      if (!items.length){
        listEl.innerHTML = allClients.length ? `
          <div class="p-empty">
            <p class="p-empty__title">No clients match</p>
            <p class="p-empty__text">${searchBox.value.trim() ? "Nobody fits this subscription filter and search. Choose All or clear the search box." : "Nobody fits this subscription filter. Choose All."}</p>
          </div>
        ` : `
          <div class="p-empty">
            <p class="p-empty__title">No client accounts yet</p>
            <p class="p-empty__text">Clients appear here once they accept an invite. Send invites from the Inquiries page.</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = items.map((x, idx) => {
        const p = x.profile || {};
        const s = x.subscription || {};
        const name = p.full_name || p.name || "—";
        const biz = p.business_name || "—";
        const phone = p.phone || "—";
        const cat = s.category || "unknown";

        const tag = `<span class="p-chip ${chipClass(cat)}">${sanitize(labelCat(cat))}</span>`;

        return `
          <article class="p-card cl-card">
            <div class="cl-card__top">
              <div>
                <h3 class="cl-card__name">${sanitize(name)}</h3>
                <p class="cl-card__line">${sanitize(biz)}</p>
                <p class="cl-card__line">${p.phone ? `<a href="${sanitize(telHref(p.phone))}">${sanitize(phone)}</a>` : sanitize(phone)}</p>
              </div>
              <div>${tag}</div>
            </div>

            <div class="cl-card__actions">
              <button class="p-btn p-btn--sm" type="button" data-view="${idx}">View details</button>
              <button class="p-btn p-btn--sm" type="button" data-copy="${idx}">Copy JSON</button>
              <button class="p-btn p-btn--sm" type="button" data-bill="${sanitize(p.user_id || x.user_id || "")}">Bill job</button>
            </div>
          </article>
        `;
      }).join("");
    }

    function openSheet(clientObj){
      selectedClient = clientObj;
      const p = clientObj?.profile || {};
      const s = clientObj?.subscription || {};

      const titleName = p.full_name || p.name || "Client";
      const titleBiz = p.business_name ? ` – ${p.business_name}` : "";
      const cat = s.category || "unknown";

      sheetSub.innerHTML =
        `<span class="p-chip ${chipClass(cat)}">${sanitize(labelCat(cat))}</span>
         <span>${sanitize(titleName)}${sanitize(titleBiz)}</span>`;

      const kv = [];

      kv.push(["Full name", p.full_name || p.name]);
      kv.push(["Email", p.email]);
      kv.push(["Phone", p.phone]);
      kv.push(["Business name", p.business_name]);

      kv.push(["Business location", p.business_location || p.location || p.city || ""]);
      kv.push(["Address", p.address || p.street_address || ""]);
      kv.push(["Address line 2", p.address2 || p.street_address_2 || ""]);
      kv.push(["City", p.city || ""]);
      kv.push(["State", p.state || ""]);
      kv.push(["ZIP", p.zip || p.postal_code || ""]);

      kv.push(["Stripe status", s.status]);
      kv.push(["Subscription category", s.category ? labelCat(s.category) : ""]);
      kv.push(["Subscription started", fmtDateTime(s.subscription_created_ts)]);
      kv.push(["Next payment due", fmtDateTime(s.current_period_end_ts)]);
      kv.push(["Lifetime paid", fmtMoneyCents(s.total_paid_cents, s.currency)]);
      kv.push(["First paid", fmtDateTime(s.first_paid_ts)]);
      kv.push(["Stripe customer ID", s.stripe_customer_id]);
      kv.push(["Stripe subscription ID", s.stripe_subscription_id]);

      kv.push(["User ID", p.user_id || p.id || s.user_id]);
      kv.push(["Profile created", fmtDateTime(p.created_at)]);
      kv.push(["Profile updated", fmtDateTime(p.updated_at)]);

      // email and phone open the mail and phone apps
      const linkFor = (k, v) => k === "Email" ? `<a href="mailto:${sanitize(v)}">${sanitize(v)}</a>`
        : k === "Phone" ? `<a href="${sanitize(telHref(v))}">${sanitize(v)}</a>` : sanitize(v);
      sheetGrid.innerHTML = kv
        .filter(([k, v]) => v != null && String(v).trim() !== "")
        .map(([k,v]) => `
          <div>
            <dt>${sanitize(k)}</dt>
            <dd>${linkFor(k, v)}</dd>
          </div>
        `).join("") || `
          <div>
            <dt>No details</dt>
            <dd>No stored fields found for this client.</dd>
          </div>
        `;

      sheetOpener = document.activeElement;
      sheet.classList.add("open");
      document.body.style.overflow = "hidden";   // the list behind does not scroll under the sheet
      sheetClose.focus();
    }

    let sheetOpener = null;
    function closeSheet(){
      if (!sheet.classList.contains("open")) return;
      sheet.classList.remove("open");
      document.body.style.overflow = "";
      selectedClient = null;
      if (window.SNS) SNS.btn(copyJsonBtn, "idle");
      if (copyMsg) copyMsg.textContent = "";
      if (sheetOpener && document.contains(sheetOpener)) sheetOpener.focus();
      sheetOpener = null;
    }
    document.addEventListener("keydown", (e) => {
      if (!sheet.classList.contains("open")) return;
      if (e.key === "Escape") { e.preventDefault(); closeSheet(); return; }
      if (e.key === "Tab") {   // keep focus inside the sheet
        const f = [...sheet.querySelectorAll("a[href], button:not([disabled])")].filter(el => el.offsetParent !== null);
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    });

    // btn: the Copy JSON button that was pressed; it says Copied for 1.8 s (the message line can be off screen or behind the sheet)
    const copyMsg = document.getElementById("copyMsg");
    async function copyClient(clientObj, btn){
      const raw = clientObj?.raw ?? clientObj;
      const text = JSON.stringify(raw, null, 2);
      const inSheet = btn === copyJsonBtn && copyMsg;
      if (inSheet) copyMsg.textContent = "";
      try {
        if (!navigator.clipboard) throw new Error("no clipboard");
        await navigator.clipboard.writeText(text);
        if (window.SNS && btn) {
          SNS.btn(btn, "done", "Copied", 1800);
          if (inSheet) { copyMsg.classList.add("p-sr"); copyMsg.textContent = "Client JSON copied."; } else showOk("Copied.");
        } else showOk("Copied.");
      } catch {
        if (inSheet) { copyMsg.classList.remove("p-sr"); copyMsg.textContent = "Not copied. The browser blocked the clipboard."; }
        else showErr("Not copied. The browser blocked the clipboard.");
      }
    }

    refreshBtn.addEventListener("click", loadClients);
    searchBox.addEventListener("input", () => render());

    chips.addEventListener("click", (e) => {
      const btn = e.target.closest(".chip");
      if (!btn) return;
      const f = btn.getAttribute("data-filter") || "all";
      activeFilter = f;

      [...chips.querySelectorAll(".chip")].forEach(b => { b.classList.toggle("active", b === btn); b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
      render();
      // the filtered list changes as one (a short fade); the count fades with it. Search typing never does this.
      if (window.SNS && !SNS.reduce && listEl.animate) { listEl.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 180, easing: "linear" }); SNS.replay(summaryPill, "p-in"); }
    });

    listEl.addEventListener("click", (e) => {
      const v = e.target.closest("[data-view]");
      const c = e.target.closest("[data-copy]");
      if (!v && !c) return;

      const items = applyFilters();
      const idx = Number((v || c).getAttribute(v ? "data-view" : "data-copy"));
      const clientObj = items[idx];
      if (!clientObj) return;

      if (v) openSheet(clientObj);
      if (c) copyClient(clientObj, c);
    });

    sheetClose.addEventListener("click", closeSheet);
    closeBtn2.addEventListener("click", closeSheet);
    sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });

    copyJsonBtn.addEventListener("click", () => {
      if (!selectedClient) return;
      copyClient(selectedClient, copyJsonBtn);
    });

    logoutBtn.addEventListener("click", logout);

    loginBtn.addEventListener("click", login);
    loginPass.addEventListener("keydown", (e) => { if (e.key === "Enter") login(); });
    loginEmail.setAttribute("enterkeyhint", "next");
    loginPass.setAttribute("enterkeyhint", "go");
    loginEmail.addEventListener("keydown", (e) => { if (e.key === "Enter") login(); });

    loginCloseBtn.addEventListener("click", () => { window.location.href = "/sns/"; });

    (async function init(){
      await ensureAdminOrShowLogin();
      const { data: sess } = await sb.auth.getSession();
      if (sess?.session){
        if (await checkIsAdmin(sess.session.user.id)){
          await loadClients();
        }
      }
    })();
