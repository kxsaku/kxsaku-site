// Admin Texts (/sns-texts/, desktop + phone). Reads the Saku Texts tables straight from the database
// (admin-only under RLS) and writes only what the database lets an admin write:
//   - a new outgoing text: INSERT sms_messages (thread_id, body, idempotency_key); a trigger makes it
//     direction=out, status=queued, origin=portal, and the texting service sends it after its checks
//   - pause the assistant on a thread (un-pausing is only in the Face ID Texts app)
//   - link / unlink a contact to a portal client
//   - open a conversation with a number: rpc sms_portal_open_thread
// Live updates: realtime on sms_events (ids only), then the thread is read again.
// Every piece of text from the database is written with textContent, never as HTML.
(function () {
  "use strict";
  const SUPABASE_URL = "https://api.kxsaku.com";
  const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
  if (!window.supabase) return;
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const $ = (id) => document.getElementById(id);
  const gate = $("txGate"), card = $("txCard"), chat = $("txChat");
  const listEl = $("txList"), searchEl = $("txSearch"), msgsEl = $("txMsgs");
  const titleEl = $("txTitle"), subEl = $("txSub"), stateEl = $("txState"), footEl = $("txFoot");
  const form = $("txForm"), bodyEl = $("txBody"), sendBtn = $("txSend");
  const pauseBtn = $("txPauseBtn"), linkBtn = $("txLinkBtn");
  const modal = $("txModal"), mForm = $("txModalForm");
  const whoami = $("whoami"), logoutBtn = $("logoutBtn");

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const SNSx = () => window.SNS || null;
  const btnState = (b, s, label) => { const k = SNSx(); if (k && k.btn) k.btn(b, s, label); else b.disabled = s === "busy"; };
  function fmtPhone(e164) {
    const d = String(e164 || "").replace(/\D/g, "");
    if (d.length === 11 && d[0] === "1") return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
    return e164 || "";
  }
  function toE164(v) {
    let d = String(v || "").replace(/\D/g, "");
    if (d.length === 11 && d[0] === "1") d = d.slice(1);
    return /^[2-9]\d{9}$/.test(d) ? `+1${d}` : null;
  }
  const fmtTime = (iso) => { try { return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
  const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); } catch { return ""; } };
  function fmtWhen(iso) {
    if (!iso) return "";
    const d = new Date(iso), now = new Date();
    return d.toDateString() === now.toDateString() ? fmtTime(iso) : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  function friendly(err, fallback) {
    const m = String(err?.message || err || "");
    if (/use the Face ID Texts app/i.test(m)) return "Only the Face ID Texts app can do that.";
    if (/admin only/i.test(m)) return "Admins only. Log in again with the admin account.";
    if (/bad number/i.test(m)) return "That doesn't look like a mobile number.";
    if (/unknown thread/i.test(m)) return "That conversation no longer exists. Refresh.";
    if (/duplicate key/i.test(m)) return "That text was already sent.";
    if (/JWT|token|session/i.test(m)) return "Your session ended. Refresh the page to log in again.";
    return fallback || "Something went wrong. Try again.";
  }

  const STATUS = {
    queued: ["Queued", "wait"], draft: ["Draft, waiting for approval", "wait"], approved: ["Approved", "wait"], sending: ["Sending", "wait"],
    sent: ["Sent", ""], delivered: ["Delivered", ""], failed: ["Not delivered", "bad"], received: ["", ""],
    blocked: ["Held back", "bad"], canceled: ["Canceled", "bad"], expired: ["Expired", "bad"],
  };
  const ORIGIN = { worker: "Assistant", app: "You (app)", portal: "You", claude_session: "Claude", system: "Automatic", inbound: "" };

  // ---------- state ----------
  let threads = [], clients = new Map(), lastByThread = new Map();
  let active = null, messages = [];

  function contactName(t) {
    const c = t.contact || {};
    const cl = c.client_user_id ? clients.get(c.client_user_id) : null;
    return c.display_name || cl?.business_name || cl?.contact_name || fmtPhone(c.e164) || "Unknown";
  }

  // ---------- list ----------
  function renderList() {
    const q = searchEl.value.trim().toLowerCase();
    const qd = q.replace(/\D/g, "");
    const shown = threads.filter((t) => {
      if (!q) return true;
      const c = t.contact || {};
      return contactName(t).toLowerCase().includes(q) || (qd.length >= 3 && String(c.e164 || "").includes(qd));
    });
    listEl.replaceChildren();
    if (!shown.length) {
      listEl.append(el("p", "tx-listempty", threads.length ? "No conversation matches." : "No texts yet. Start one with New text."));
      return;
    }
    for (const t of shown) {
      const b = el("button", "p-thread" + (active && active.id === t.id ? " is-active" : ""));
      b.type = "button";
      b.dataset.id = String(t.id);
      const last = lastByThread.get(t.id);
      b.append(el("span", "p-thread__name", contactName(t)), el("span", "p-thread__time", fmtWhen(t.last_message_at || last?.created_at)));
      const pv = last ? `${last.direction === "out" ? (last.origin === "worker" ? "Assistant: " : "You: ") : ""}${last.body || (last.media?.length ? "Picture" : "")}` : fmtPhone(t.contact?.e164);
      b.append(el("span", "p-thread__preview", pv));
      const tags = el("span", "tx-thread__tags");
      if (t.paused) tags.append(el("span", "p-chip p-chip--warn", "Assistant paused"));
      if (!t.contact?.client_user_id && t.link_suggested_user_id) tags.append(el("span", "p-chip p-chip--info", "Link suggested"));
      if (t.channel === "mac") tags.append(el("span", "p-chip p-chip--plain", "Personal"));
      if (tags.childElementCount) b.append(tags);
      if (active && active.id === t.id) b.setAttribute("aria-current", "true");
      listEl.append(b);
    }
  }

  async function loadThreads() {
    const { data, error } = await sb.from("sms_threads")
      .select("id,channel,autonomy,paused,takeover_at,last_message_at,link_suggested_user_id,contact:sms_contacts(id,e164,display_name,client_user_id,is_business)")
      .order("last_message_at", { ascending: false, nullsFirst: false }).limit(200);
    if (error) { listEl.replaceChildren(el("p", "tx-listempty", "Conversations could not be loaded. Refresh to try again.")); return; }
    threads = data || [];
    const ids = threads.map((t) => t.id);
    lastByThread = new Map();
    if (ids.length) {
      const { data: recent } = await sb.from("sms_messages").select("thread_id,direction,origin,body,media,created_at")
        .in("thread_id", ids).order("created_at", { ascending: false }).limit(400);
      for (const m of recent || []) if (!lastByThread.has(m.thread_id)) lastByThread.set(m.thread_id, m);
    }
    if (active) active = threads.find((t) => t.id === active.id) || active;
    renderList();
    if (active) renderHead();
  }

  async function loadClients() {
    const { data } = await sb.from("client_profiles").select("user_id,business_name,contact_name,phone,email").limit(500);
    clients = new Map((data || []).map((c) => [c.user_id, c]));
  }

  listEl.addEventListener("click", (e) => {
    const b = e.target.closest(".p-thread");
    if (b) openThread(Number(b.dataset.id));
  });
  searchEl.addEventListener("input", renderList);

  // ---------- conversation ----------
  function renderHead() {
    const t = active;
    titleEl.textContent = contactName(t);
    const c = t.contact || {};
    const cl = c.client_user_id ? clients.get(c.client_user_id) : null;
    const bits = [fmtPhone(c.e164)];
    if (cl) bits.push(`Portal client: ${cl.business_name || cl.contact_name || cl.email || "linked"}`);
    bits.push(t.channel === "mac" ? "Personal number" : "Business number");
    subEl.textContent = bits.filter(Boolean).join(". ");
    pauseBtn.hidden = Boolean(t.paused);
    linkBtn.hidden = false;
    linkBtn.textContent = c.client_user_id ? "Change client link" : "Link client";
    if (t.paused) {
      stateEl.hidden = false;
      stateEl.textContent = "The assistant is paused here: it won't reply on its own. Turn it back on in the Face ID Texts app.";
    } else if (t.autonomy !== "draft") {
      stateEl.hidden = false;
      stateEl.textContent = t.autonomy === "task" ? "The assistant is working on a task in this conversation." : "The assistant can answer routine questions here.";
    } else {
      stateEl.hidden = true;
    }
    bodyEl.disabled = false;
    sendBtn.disabled = !bodyEl.value.trim();
  }

  const urlCache = new Map();
  async function signMedia(paths) {
    const need = paths.filter((p) => !urlCache.has(p));
    if (need.length) {
      const { data } = await sb.storage.from("sms-media").createSignedUrls(need, 3600);
      for (const r of data || []) if (r.signedUrl) urlCache.set(r.path, r.signedUrl);
    }
  }

  async function renderMessages(keepScroll) {
    const near = msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 140;
    const paths = messages.flatMap((m) => (Array.isArray(m.media) ? m.media : []).map((x) => x?.storage_path).filter(Boolean));
    if (paths.length) { try { await signMedia(paths); } catch (e) { console.error(e); } }
    msgsEl.replaceChildren();
    if (!messages.length) {
      const empty = el("div", "p-empty tx-empty");
      empty.append(el("p", "p-empty__text", "No texts here yet. What you send appears here with its status."));
      msgsEl.append(empty);
    }
    let day = "";
    for (const m of messages) {
      const d = fmtDay(m.created_at);
      if (d !== day) { msgsEl.append(el("p", "tx-day", d)); day = d; }
      const out = m.direction === "out";
      const row = el("div", `p-msg ${out ? "p-msg--mine p-msg--admin" : "p-msg--client"}`);
      const bubble = el("div", "p-msg__bubble");
      if (m.body) bubble.append(document.createTextNode(m.body));
      const media = (Array.isArray(m.media) ? m.media : []).filter((x) => x?.storage_path);
      if (media.length) {
        const wrap = el("div", "tx-msg__media");
        for (const x of media) {
          const url = urlCache.get(x.storage_path);
          if (url && /^image\//.test(x.content_type || "")) {
            const img = el("img");
            img.src = url; img.alt = "Picture"; img.loading = "lazy";
            img.addEventListener("load", () => { if (near) msgsEl.scrollTop = msgsEl.scrollHeight; });
            wrap.append(img);
          } else if (url) {
            const a = el("a", null, "Open attachment");
            a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
            wrap.append(a);
          } else {
            wrap.append(el("span", null, "Picture (not available)"));
          }
        }
        bubble.append(wrap);
      }
      row.append(bubble);
      const meta = el("div", "p-msg__meta");
      const who = out ? (ORIGIN[m.origin] ?? "") : "";
      if (who) meta.append(el("span", "p-msg__who", who));
      meta.append(el("span", null, fmtTime(m.created_at)));
      const [label, tone] = STATUS[m.status] || [m.status, ""];
      if (label) meta.append(el("span", `tx-status${tone ? ` tx-status--${tone}` : ""}`, label));
      if (m.status === "blocked" && m.guard?.reason_code) meta.append(el("span", null, `Reason: ${String(m.guard.reason_code).slice(0, 60)}`));
      if (m.status === "failed" && m.error) meta.append(el("span", null, String(m.error).slice(0, 120)));
      row.append(meta);
      msgsEl.append(row);
    }
    if (!keepScroll || near) msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  async function loadMessages(keepScroll) {
    if (!active) return;
    const id = active.id;
    const { data, error } = await sb.from("sms_messages")
      .select("id,direction,body,media,status,origin,guard,error,created_at")
      .eq("thread_id", id).order("created_at", { ascending: false }).limit(300);
    if (!active || active.id !== id) return;
    if (error) { footEl.textContent = "Texts could not be loaded. Refresh to try again."; return; }
    messages = (data || []).reverse();
    await renderMessages(keepScroll);
  }

  async function openThread(id) {
    const t = threads.find((x) => x.id === id);
    if (!t) return;
    active = t;
    chat.classList.add("is-convo");
    footEl.textContent = "";
    renderList();
    renderHead();
    msgsEl.replaceChildren();
    try { history.replaceState(null, "", `${location.pathname}?t=${id}`); } catch {}
    await loadMessages(false);
    if (matchMedia("(min-width: 901px)").matches) bodyEl.focus();
  }
  $("txBack").addEventListener("click", () => {
    chat.classList.remove("is-convo");
    const b = listEl.querySelector(`[data-id="${active?.id}"]`);
    if (b) b.focus();
  });

  // ---------- send ----------
  function grow() { bodyEl.style.height = "auto"; bodyEl.style.height = `${Math.min(bodyEl.scrollHeight, 160)}px`; }
  bodyEl.addEventListener("input", () => {
    grow();
    sendBtn.disabled = !bodyEl.value.trim() || !active;
    const n = bodyEl.value.length;
    footEl.textContent = n > 140 ? `${n} / 1600 characters${n > 160 ? `, about ${Math.ceil(n / 153)} text segments` : ""}` : "";
  });
  bodyEl.addEventListener("keydown", (e) => {
    const desk = matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (desk && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = bodyEl.value.trim();
    if (!active || !text) return;
    btnState(sendBtn, "busy");
    const key = `portal-${crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(16).slice(2)}`;
    const { error } = await sb.from("sms_messages").insert({ thread_id: active.id, body: text, idempotency_key: key });
    if (error) {
      btnState(sendBtn, "idle");
      footEl.textContent = friendly(error, "The text was not queued. Try again.");
      return;
    }
    bodyEl.value = "";
    grow();
    btnState(sendBtn, "idle");
    sendBtn.disabled = true;
    footEl.textContent = "Queued. The texting service sends it after its checks, usually within a minute.";
    await loadMessages(false);
    loadThreads();
  });

  // ---------- dialog: New text / Link client / Pause ----------
  let mode = null, opener = null, release = null;
  function openModal(kind) {
    mode = kind;
    mForm.reset();
    $("txModalMsg").textContent = "";
    const go = $("txModalGo");
    btnState(go, "idle");
    go.classList.remove("p-btn--danger");
    const sel = $("txClient");
    sel.replaceChildren(el("option", null, kind === "link" ? "Not linked to a client" : "Not a portal client"));
    sel.firstChild.value = "";
    [...clients.values()].sort((a, b) => String(a.business_name || a.contact_name || "").localeCompare(String(b.business_name || b.contact_name || "")))
      .forEach((c) => { const o = el("option", null, `${c.business_name || "No business name"}${c.contact_name ? ` (${c.contact_name})` : ""}`); o.value = c.user_id; sel.append(o); });
    $("txFNumber").hidden = kind !== "new";
    $("txFClient").hidden = kind === "pause";
    $("txFName").hidden = kind === "pause";
    if (kind === "new") {
      $("txModalTitle").textContent = "New text";
      $("txModalText").textContent = "Opens a conversation with this number. Nothing is sent until you write a text, and the texting service still checks consent before sending.";
      go.textContent = "Open conversation";
    } else if (kind === "link") {
      $("txModalTitle").textContent = "Link to a portal client";
      $("txModalText").textContent = `Link ${fmtPhone(active.contact?.e164)} to a client account, so their texts show with the client.`;
      sel.value = active.contact?.client_user_id || active.link_suggested_user_id || "";
      $("txName").value = active.contact?.display_name || "";
      go.textContent = "Save";
    } else {
      $("txModalTitle").textContent = "Pause the assistant";
      $("txModalText").textContent = `The assistant stops replying on its own to ${contactName(active)}. Only the Face ID Texts app can turn it back on.`;
      go.textContent = "Pause assistant";
      go.classList.add("p-btn--danger");
    }
    opener = document.activeElement;
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    const k = SNSx(); if (k && k.trap) { if (release) release(); release = k.trap(modal); }
    (kind === "new" ? $("txNumber") : kind === "link" ? sel : go).focus();
  }
  function closeModal() {
    if (!modal.classList.contains("open")) return;
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    if (release) { release(); release = null; }
    if (opener && document.contains(opener)) opener.focus();
  }
  modal.addEventListener("click", (e) => { if (e.target === modal || e.target.closest("[data-tx-close]")) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("open")) closeModal(); });
  $("txNewBtn").addEventListener("click", () => openModal("new"));
  linkBtn.addEventListener("click", () => { if (active) openModal("link"); });
  pauseBtn.addEventListener("click", () => { if (active) openModal("pause"); });

  $("txClient").addEventListener("change", () => {
    if (mode !== "new") return;
    const c = clients.get($("txClient").value);
    if (c && !$("txNumber").value.trim() && c.phone) $("txNumber").value = c.phone;
  });

  mForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const go = $("txModalGo"), msg = $("txModalMsg");
    msg.textContent = "";
    try {
      if (mode === "new") {
        const e164 = toE164($("txNumber").value);
        if (!e164) { msg.textContent = "Enter a 10-digit US mobile number."; $("txNumber").focus(); return; }
        btnState(go, "busy");
        const { data, error } = await sb.rpc("sms_portal_open_thread", {
          p_e164: e164, p_user_id: $("txClient").value || null, p_display_name: $("txName").value.trim() || null,
        });
        if (error) throw error;
        closeModal();
        await loadThreads();
        await openThread(Number(data));
      } else if (mode === "link") {
        btnState(go, "busy");
        const patch = { client_user_id: $("txClient").value || null };
        const name = $("txName").value.trim();
        if (name !== (active.contact?.display_name || "")) patch.display_name = name || null;
        const { error } = await sb.from("sms_contacts").update(patch).eq("id", active.contact.id);
        if (error) throw error;
        btnState(go, "done", "Saved");
        setTimeout(closeModal, 500);
        await loadThreads();
      } else if (mode === "pause") {
        btnState(go, "busy");
        const { error } = await sb.from("sms_threads").update({ paused: true }).eq("id", active.id);
        if (error) throw error;
        btnState(go, "done", "Paused");
        setTimeout(closeModal, 500);
        await loadThreads();
      }
    } catch (err) {
      btnState(go, "idle");
      msg.textContent = friendly(err);
    }
  });

  // ---------- live updates ----------
  let tList = null, channel = null;
  function startRealtime() {
    if (channel) return;
    channel = sb.channel("sms-events")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "sms_events" }, (p) => {
        const tid = p?.new?.thread_id;
        if (active && tid === active.id) loadMessages(true);
        clearTimeout(tList);
        tList = setTimeout(loadThreads, 400);
      })
      .subscribe();
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden && card && !card.hidden) { loadThreads(); loadMessages(true); } });

  // ---------- start: admins only ----------
  async function start() {
    const { data: s } = await sb.auth.getSession();
    const user = s?.session?.user;
    // one login page for clients and the admin: come back here after signing in
    const toLogin = (why) => location.replace("/sns-login/?next=" + encodeURIComponent(location.pathname + location.search) + (why ? "&why=" + why : ""));
    if (!user) { toLogin(); return; }
    const { data: prof, error: profErr } = await sb.from("user_profiles").select("is_admin").eq("user_id", user.id).maybeSingle();
    if (profErr) { gate.hidden = false; gate.textContent = "Could not check your account. Refresh to try again."; return; }
    if (prof?.is_admin !== true) { toLogin("notadmin"); return; }
    if (whoami) whoami.textContent = `Signed in: ${user.email || ""}`;
    if (logoutBtn) logoutBtn.style.display = "";
    card.hidden = false;
    await loadClients();
    await loadThreads();
    const want = Number(new URLSearchParams(location.search).get("t"));
    if (want && threads.some((t) => t.id === want)) openThread(want);
    startRealtime();
  }
  logoutBtn?.addEventListener("click", async () => {
    const { error } = await sb.auth.signOut();
    if (error) await sb.auth.signOut({ scope: "local" });   // server unreachable: still end the session on this device
    location.replace("/sns-login/");
  });
  start();
})();
