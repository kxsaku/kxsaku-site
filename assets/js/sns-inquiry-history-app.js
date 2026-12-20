    import { createClient } from "/vendor/supabase-esm.js";
    import { friendlyError, serviceLabels, fmtWO, signOutSafely } from "/assets/js/sns-portal-common.js";
    // One script for both layouts: index.html (desktop) and mobile.html (phone, drawer menu).

    // MUST MATCH YOUR OTHER PAGES
    const SUPABASE_URL = "https://api.kxsaku.com";
    const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";

    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    const who = document.getElementById("who");
    const whoMenu = document.getElementById("whoMenu");            // phone drawer: "Signed in as ..."
    const whoMenuLine = document.getElementById("whoMenuLine");
    const rows = document.getElementById("rows");
    const empty = document.getElementById("empty");
    const warn = document.getElementById("warn");

    const backBtn = document.getElementById("backBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    const logoutBtnMenu = document.getElementById("logoutBtnMenu");   // phone drawer

    if (backBtn && backBtn.tagName === "BUTTON") backBtn.addEventListener("click", () => window.location.href = "/sns-dashboard/");
    async function doLogout(){
      await signOutSafely(sb);
      window.location.href = "/sns-login/";
    }
    logoutBtn?.addEventListener("click", doLogout);
    logoutBtnMenu?.addEventListener("click", doLogout);

    function showWarn(msg) {
      warn.style.display = "block";
      warn.textContent = "Error: " + msg;
    }

    function fmtDate(iso) {
      try {
        const d = new Date(iso);
        return d.toLocaleString(undefined, { year:"numeric", month:"short", day:"2-digit", hour:"2-digit", minute:"2-digit" });
      } catch {
        return iso ?? "";
      }
    }

    function pill(text) {
      const span = document.createElement("span");
      const v = String(text ?? "").trim().toLowerCase();
      const tone = v === "completed" ? " p-chip--ok" : v === "working" ? " p-chip--progress" : v === "assigned" ? " p-chip--info" : "";
      span.className = "pill p-chip" + tone;
      const t = String(text ?? "—");
      span.textContent = t.charAt(0).toUpperCase() + t.slice(1);
      return span;
    }

    function svcText(v) {
      if (Array.isArray(v)) return v.filter(Boolean).join(", ");
      return v || "";
    }

    // IMPORTANT: Wait for session restore before deciding "not signed in"
    async function getUserWithRetry() {
      // 1) session first
      const { data: s1 } = await sb.auth.getSession();
      if (s1?.session?.user) return s1.session.user;

      // 2) tiny wait, try again (session can restore async)
      await new Promise(r => setTimeout(r, 250));
      const { data: s2 } = await sb.auth.getSession();
      if (s2?.session?.user) return s2.session.user;

      // 3) final: getUser() (can trigger refresh internally)
      const { data: u3 } = await sb.auth.getUser();
      if (u3?.user) return u3.user;

      return null;
    }

    async function load() {
      const user = await getUserWithRetry();

      if (!user) {
        who.textContent = "Not signed in";
        warn.style.display = "block";
        warn.innerHTML = 'You are signed out. <a href="/sns-login/?next=%2Fsns-inquiry-history%2F">Log in</a> to see your inquiry history.';
        if (logoutBtn) logoutBtn.style.display = "none";
        if (logoutBtnMenu) logoutBtnMenu.style.display = "none";
        if (whoMenuLine) whoMenuLine.hidden = true;
        // Do NOT bounce back to dashboard. Just stop here.
        return;
      }
      // the admin account has no inquiry history of its own: its inquiries live in the admin portal
      const { data: prof } = await sb.from("user_profiles").select("is_admin").eq("user_id", user.id).maybeSingle();
      if (prof?.is_admin === true) { location.replace("/sns-admin/"); return; }

      who.textContent = user.email;
      who.title = user.email;
      if (whoMenu) whoMenu.textContent = user.email;

      const { data, error } = await sb
        .from("inquiries")
        .select("created_at, work_order, services, status")
        .eq("email", user.email)
        .order("created_at", { ascending: false });

      if (error) {
        warn.style.display = "block";
        warn.textContent = "Your inquiries did not load. " + await friendlyError(error);
        return;
      }

      rows.innerHTML = "";
      if (!data || data.length === 0) {
        empty.style.display = "block";
        return;
      }

      empty.style.display = "none";

      for (const r of data) {
        const tr = document.createElement("tr");
        tr.className = "sns-row";

        const tdDate = document.createElement("td");
        tdDate.setAttribute("data-label", "Date");
        tdDate.textContent = fmtDate(r.created_at);

        const tdWO = document.createElement("td");
        tdWO.setAttribute("data-label", "Work order");
        tdWO.className = "p-table__primary";
        const wo = document.createElement("span");   // slashed zeros for the number
        wo.className = "p-code";
        wo.textContent = fmtWO(r.work_order) || "—";
        tdWO.appendChild(wo);

        const tdSvc = document.createElement("td");
        tdSvc.setAttribute("data-label", "Services");
        tdSvc.className = "muted";
        tdSvc.textContent = serviceLabels(r.services) || "—";

        const tdStatus = document.createElement("td");
        tdStatus.setAttribute("data-label", "Status");
        tdStatus.appendChild(pill((r.status || "unknown").toString().replaceAll("_", " ")));

        tr.appendChild(tdDate);
        tr.appendChild(tdWO);
        tr.appendChild(tdSvc);
        tr.appendChild(tdStatus);

        rows.appendChild(tr);
      }
      // the list arrives as one list: rows fade in top to bottom (portal.css .p-rows-in; the page never re-renders)
      rows.classList.add("p-rows-in");
    }

    load();
