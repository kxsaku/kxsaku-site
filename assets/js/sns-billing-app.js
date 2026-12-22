// Clients page (desktop + phone): one-time work invoices.
//   "Bill job" (per client, or for someone without an account) -> admin-invoice-create
//   Invoices list (billing_invoices, admin-only under RLS) with Open / Mark paid / Void.
// Stripe does the emailing and the payment page; Brandon never needs the Stripe dashboard.
(function () {
  "use strict";
  const SUPABASE_URL = "https://api.kxsaku.com";
  const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
  if (!window.supabase) return;
  // reuse the page's client (two GoTrue clients on one storage key race each other's token refreshes)
  const sb = window.__snsSb = window.__snsSb || window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const $ = (id) => document.getElementById(id);
  const panel = $("billPanel"), listEl = $("billList"), errEl = $("billErr"), subEl = $("billSub");
  const modal = $("billModal"), form = $("billForm"), linesEl = $("billLines");
  const stepEdit = $("billStepEdit"), stepConfirm = $("billStepConfirm");
  const goBtn = $("billGo"), backBtn = $("billBack"), totalEl = $("billTotal"), msgEl = $("billMsg");
  const actModal = $("billActModal"), actForm = $("billActForm");
  if (!panel || !modal || !actModal) return;

  const taxEl = $("billTax"), addrEl = $("billAddr");
  const pickup = () => form.querySelector('input[name="billPlace"]:checked')?.value === "pickup";

  const RATE = 7500;   // cents per hour
  const esc = (s) => String(s ?? "").replace(/[&<>"'`]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" }[c]));
  const usd = (c) => `$${(Number(c || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtDay = (iso) => { try { return iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—"; } catch { return "—"; } };
  const billable = (min) => Math.max(60, Math.ceil(Math.max(0, min) / 15) * 15) / 60;
  const SNSx = () => window.SNS || null;
  const btnState = (b, s, label) => { const k = SNSx(); if (k && k.btn) k.btn(b, s, label); else b.disabled = s === "busy"; };

  async function callEdge(fn, payload) {
    const { data: s } = await sb.auth.getSession();
    const token = s?.session?.access_token;
    if (!token) throw new Error("Please sign in again.");
    let res;
    try {
      res = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload || {}),
      });
    } catch { throw new Error("Could not reach the server. Check the connection and try again."); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j?.error || j?.message || `Request failed (${res.status}).`);
    return j;
  }

  // ---------- dialogs ----------
  let opener = null, release = null;
  function openDlg(m, focusEl) {
    opener = document.activeElement;
    m.classList.add("open");
    m.setAttribute("aria-hidden", "false");
    const k = SNSx();
    if (k && k.trap) { if (release) release(); release = k.trap(m); }
    (focusEl || m.querySelector("input,select,button")).focus();
  }
  function closeDlg(m) {
    if (!m.classList.contains("open")) return;
    m.classList.remove("open");
    m.setAttribute("aria-hidden", "true");
    if (release) { release(); release = null; }
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  }
  modal.addEventListener("click", (e) => { if (e.target === modal || e.target.closest("[data-bill-close]")) closeDlg(modal); });
  actModal.addEventListener("click", (e) => { if (e.target === actModal || e.target.closest("[data-act-close]")) closeDlg(actModal); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (actModal.classList.contains("open")) closeDlg(actModal);
    else if (modal.classList.contains("open")) closeDlg(modal);
  });

  // ---------- Bill job ----------
  let target = null;      // { user_id, email, business, name } or null = someone without an account
  let jobId = "";
  let lineSeq = 0;
  let taxed = null;       // { tax_cents, total_cents, tax } shown on the confirm step, or null (no parts)
  let opened = 0;         // counts dialog openings: an answer that arrives for an earlier one is dropped

  function newJobId() {
    const r = new Uint8Array(6); crypto.getRandomValues(r);
    return `job-${new Date().toISOString().slice(0, 10)}-${[...r].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
  }

  function lineRow(kind) {
    const n = ++lineSeq;
    const row = document.createElement("div");
    row.className = "bill-line";
    row.dataset.kind = kind;
    const label = kind === "labour" ? "Labour" : kind === "parts" ? "Parts" : "Fee";
    row.innerHTML = kind === "labour" ? `
      <span class="bill-line__kind">${label}</span>
      <div class="p-field bill-line__desc"><label class="p-label" for="bl-d${n}">What was done <span class="p-opt">(optional)</span></label>
        <input class="p-input" id="bl-d${n}" data-f="desc" maxlength="200" autocomplete="off" /></div>
      <div class="p-field bill-line__num"><label class="p-label" for="bl-m${n}">Minutes worked</label>
        <input class="p-input" id="bl-m${n}" data-f="minutes" inputmode="numeric" maxlength="4" autocomplete="off" /></div>
      <span class="bill-line__amt" data-f="amt">$0.00</span>
      <button class="p-btn p-btn--sm p-btn--ghost bill-line__rm" type="button" data-rm aria-label="Remove this labour line">Remove</button>` : `
      <span class="bill-line__kind">${label}</span>
      <div class="p-field bill-line__desc"><label class="p-label" for="bl-d${n}">Description</label>
        <input class="p-input" id="bl-d${n}" data-f="desc" maxlength="200" autocomplete="off" /></div>
      <div class="p-field bill-line__num"><label class="p-label" for="bl-a${n}">Amount ($)</label>
        <input class="p-input" id="bl-a${n}" data-f="amount" inputmode="decimal" maxlength="10" autocomplete="off" /></div>
      <span class="bill-line__amt" data-f="amt">$0.00</span>
      <button class="p-btn p-btn--sm p-btn--ghost bill-line__rm" type="button" data-rm aria-label="Remove this ${label.toLowerCase()} line">Remove</button>`;
    return row;
  }

  function readLines() {
    return [...linesEl.querySelectorAll(".bill-line")].map((row) => {
      const kind = row.dataset.kind;
      const desc = row.querySelector('[data-f="desc"]').value.trim();
      if (kind === "labour") {
        const minutes = parseInt(row.querySelector('[data-f="minutes"]').value.replace(/\D/g, ""), 10) || 0;
        const hours = minutes ? billable(minutes) : 0;
        return { row, kind, desc, minutes, hours, cents: Math.round(hours * RATE) };
      }
      const v = row.querySelector('[data-f="amount"]').value.replace(/[$,\s]/g, "");
      const cents = /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(parseFloat(v) * 100) : 0;
      return { row, kind, desc, cents };
    });
  }

  function refreshTotal() {
    const ls = readLines();
    for (const l of ls) {
      const amt = l.row.querySelector('[data-f="amt"]');
      amt.textContent = l.kind === "labour" && l.minutes ? `${l.hours} h, ${usd(l.cents)}` : usd(l.cents);
    }
    const total = ls.reduce((s, l) => s + l.cents, 0);
    const taxed = ls.some((l) => l.kind === "parts");
    taxEl.hidden = !taxed;
    addrEl.hidden = pickup();
    totalEl.textContent = `Total ${usd(total)}${taxed ? " + sales tax on parts" : ""}`;
    return { ls, total };
  }

  linesEl.addEventListener("input", refreshTotal);
  taxEl.addEventListener("change", refreshTotal);
  linesEl.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-rm]");
    if (!rm) return;
    const row = rm.closest(".bill-line");
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    refreshTotal();
    (next?.querySelector("input") || form.querySelector("[data-add]")).focus();
  });
  form.querySelectorAll("[data-add]").forEach((b) => b.addEventListener("click", () => {
    const row = lineRow(b.dataset.add);
    linesEl.appendChild(row);
    refreshTotal();
    row.querySelector(b.dataset.add === "labour" ? '[data-f="minutes"]' : '[data-f="desc"]').focus();
  }));

  function showStep(confirm) {
    stepEdit.hidden = confirm;
    stepConfirm.hidden = !confirm;
    backBtn.hidden = !confirm;
    goBtn.textContent = confirm ? "Email invoice" : "Review";
    msgEl.textContent = "";
  }

  async function openBill(userId) {
    target = null;
    taxed = null;
    const mine = ++opened;
    jobId = newJobId();
    lineSeq = 0;
    form.reset();
    linesEl.innerHTML = "";
    linesEl.appendChild(lineRow("labour"));
    refreshTotal();
    showStep(false);
    btnState(goBtn, "idle");
    $("billNoAccount").hidden = Boolean(userId);
    $("billWho").textContent = userId ? "Loading the client…" : "Someone without a portal account";
    openDlg(modal, userId ? $("billDesc") : $("billEmail"));
    if (userId) {
      const { data, error } = await sb.from("client_profiles").select("user_id,email,business_name,contact_name").eq("user_id", userId).maybeSingle();
      if (mine !== opened) return;
      if (error || !data) { $("billWho").textContent = "Could not load this client."; return; }
      target = { user_id: data.user_id, email: data.email || "", business: data.business_name || "", name: data.contact_name || "" };
      $("billWho").textContent = `${target.business || "No business name"} (${target.email || "no email"})`;
      if (!target.business) msgEl.textContent = "This client has no business name on file. Invoices are for business clients only.";
    }
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-bill]");
    if (b && b.getAttribute("data-bill")) { e.preventDefault(); openBill(b.getAttribute("data-bill")); }
  });
  $("billNewBtn").addEventListener("click", () => openBill(null));
  backBtn.addEventListener("click", () => { showStep(false); refreshTotal(); $("billDesc").focus(); });

  function validate() {
    const { ls, total } = refreshTotal();
    const desc = $("billDesc").value.trim();
    let email = target?.email || "", business = target?.business || "";
    if (!target) {
      email = $("billEmail").value.trim();
      business = $("billBiz").value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { err: "Enter the email to send the invoice to.", el: $("billEmail") };
      if (!business) return { err: "Add the business name. Invoices are for business clients only.", el: $("billBiz") };
    } else if (!target.business) {
      return { err: "This client has no business name on file. Invoices are for business clients only." };
    }
    if (!desc) return { err: "Say what the job was.", el: $("billDesc") };
    if (!ls.length) return { err: "Add at least one line." };
    for (const l of ls) {
      if (l.kind === "labour" && !l.minutes) return { err: "Enter the minutes worked.", el: l.row.querySelector('[data-f="minutes"]') };
      if (l.kind !== "labour" && !l.desc) return { err: "Each parts or fee line needs a description.", el: l.row.querySelector('[data-f="desc"]') };
      if (l.kind !== "labour" && !l.cents) return { err: "Enter an amount like 45.99.", el: l.row.querySelector('[data-f="amount"]') };
    }
    if (total > 2000000) return { err: "That total is over $20,000. Split it or check the amounts." };
    const place = {};
    if (ls.some((l) => l.kind === "parts")) {
      if (pickup()) place.pickup = true;
      else {
        const line1 = $("billLine1").value.trim(), city = $("billCity").value.trim(), zip = $("billZip").value.trim();
        if (!/^\d+\S*\s+\S/.test(line1)) return { err: "Enter the house number and street where the parts go.", el: $("billLine1") };
        if (!city) return { err: "Enter the city where the parts go.", el: $("billCity") };
        if (!/^\d{5}(-\d{4})?$/.test(zip)) return { err: "Enter a 5-digit ZIP code.", el: $("billZip") };
        place.job_address = { line1, city, zip };
      }
    }
    return { ls, total, desc, email, business, place };
  }
  const payloadLines = (ls) => ls.map((l) => l.kind === "labour"
    ? { kind: "labour", minutes: l.minutes, description: l.desc }
    : { kind: l.kind, amount_cents: l.cents, description: l.desc });

  // Works out the sales tax on the server (nothing is created), then shows exactly what will be sent.
  async function review(v, note) {
    taxed = null;
    showStep(false);   // back to the first step until there is a fresh tax figure to confirm
    if (v.place.pickup || v.place.job_address) {
      const mine = opened;
      btnState(goBtn, "busy");
      msgEl.textContent = "";
      try {
        const r = await callEdge("admin-invoice-create", { preview: true, lines: payloadLines(v.ls), ...v.place });
        if (mine !== opened || !modal.classList.contains("open")) return;
        taxed = r;
      } catch (err) {
        if (mine === opened) msgEl.textContent = err?.message || "The sales tax could not be worked out. Try again.";
        return;
      } finally {
        if (mine === opened) btnState(goBtn, "idle");
      }
      // changed while the tax was being worked out: review again rather than show an old total
      const now = validate();
      if (now.err || JSON.stringify([payloadLines(now.ls), now.place]) !== JSON.stringify([payloadLines(v.ls), v.place])) {
        taxed = null;
        msgEl.textContent = "The bill changed while the tax was being worked out. Review it again.";
        return;
      }
      v = now;
    }
    const total = taxed ? taxed.total_cents : v.total;
    $("billConfirmText").textContent = `Email a ${usd(total)} invoice for "${v.desc}" to ${v.email} (${v.business})?`;
    const rows = v.ls.map((l) => [l.kind === "labour"
      ? `Labour${l.desc ? `: ${l.desc}` : ""} (${l.minutes} min, billed ${l.hours} h)`
      : `${l.kind === "parts" ? "Parts" : "Fee"}: ${l.desc}`, l.cents]);
    if (taxed) rows.push([`Sales tax on parts (${taxed.tax.percent}%, ${taxed.tax.jurisdiction})`, taxed.tax_cents]);
    $("billConfirmLines").innerHTML = rows.map(([what, c]) => `<li><span>${esc(what)}</span><span>${usd(c)}</span></li>`).join("");
    showStep(true);
    totalEl.textContent = `Total ${usd(total)}`;
    if (note) msgEl.textContent = note;
    goBtn.focus();
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = validate();
    if (v.err) { msgEl.textContent = v.err; if (v.el) v.el.focus(); return; }

    if (stepConfirm.hidden) {
      await review(v);
      return;
    }

    if ((v.place.pickup || v.place.job_address) && !taxed) { await review(v); return; }   // never send parts without a confirmed tax
    totalEl.textContent = `Total ${usd(taxed ? taxed.total_cents : v.total)}`;   // validate() rewrote it without the tax
    btnState(goBtn, "busy");
    msgEl.textContent = "";
    try {
      const payload = {
        job_id: jobId,
        description: v.desc,
        lines: payloadLines(v.ls),
        ...v.place,
      };
      if (taxed) payload.expected_tax_cents = taxed.tax_cents;   // the server refuses if the tax is no longer what was shown
      if (target) payload.user_id = target.user_id;
      else { payload.email = v.email; payload.business_name = v.business; }
      const r = await callEdge("admin-invoice-create", payload);
      btnState(goBtn, "done", "Sent");
      setTimeout(() => closeDlg(modal), 700);
      subEl.textContent = `Invoice ${r?.invoice?.number || ""} emailed: ${usd(r?.invoice?.amount_due ?? v.total)}.`.replace("  ", " ");
      loadInvoices();
    } catch (err) {
      btnState(goBtn, "idle");
      if (err?.message === "tax_changed") { await review(v, "The sales tax changed since you reviewed it. Nothing was sent; check the new total."); return; }
      msgEl.textContent = err?.message || "The invoice was not sent. Try again.";
    }
  });

  // ---------- invoice list ----------
  let invoices = [];
  const STATUS = {
    open: ["Unpaid", "p-chip--warn"], paid: ["Paid", "p-chip--ok"], void: ["Void", "p-chip--muted"], uncollectible: ["Written off", "p-chip--muted"],
  };
  function chip(inv) {
    let [label, cls] = STATUS[inv.status] || [inv.status, "p-chip--muted"];
    if (inv.status === "open" && inv.due_date && new Date(inv.due_date) < new Date()) { label = "Overdue"; cls = "p-chip--danger"; }
    if (inv.status === "paid" && inv.paid_out_of_band) label = "Paid (outside Stripe)";
    return `<span class="p-chip ${cls}">${esc(label)}</span>`;
  }
  function render() {
    if (!invoices.length) {
      listEl.innerHTML = `<div class="p-empty bill-empty"><p class="p-empty__title">No invoices yet</p>
        <p class="p-empty__text">Use Bill job on a client, or the button above for someone without an account. Stripe emails the invoice and this list keeps itself up to date.</p></div>`;
      return;
    }
    const outstanding = invoices.filter((i) => i.status === "open").reduce((s, i) => s + (i.amount_remaining || 0), 0);
    subEl.textContent = outstanding ? `${usd(outstanding)} unpaid across ${invoices.filter((i) => i.status === "open").length} invoice(s).` : "Nothing unpaid.";
    listEl.innerHTML = `<ul class="bill-rows">${invoices.map((i) => `
      <li class="bill-row">
        <div class="bill-row__main">
          <p class="bill-row__who">${esc(i.customer_name || i.customer_email || "Unknown client")}${i.user_id ? "" : ' <span class="bill-row__tag">no portal account</span>'}</p>
          <p class="bill-row__what">${esc(i.number ? `${i.number}: ` : "")}${esc(i.description || "Invoice")}</p>
          ${i.payment_note ? `<p class="bill-row__note">Paid by ${esc(i.payment_note)}</p>` : ""}
        </div>
        <div class="bill-row__state">${chip(i)}<span class="bill-row__amt">${usd(i.amount_due)}</span>
          <span class="bill-row__due">${i.status === "paid" ? `Paid ${fmtDay(i.paid_at)}` : i.status === "open" ? `Due ${fmtDay(i.due_date)}` : fmtDay(i.voided_at || i.created_at)}</span></div>
        <div class="bill-row__actions">
          ${i.hosted_invoice_url ? `<a class="p-btn p-btn--sm" href="${esc(i.hosted_invoice_url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}
          ${i.status === "open" ? `<button class="p-btn p-btn--sm" type="button" data-paid="${esc(i.id)}">Mark paid</button>
          <button class="p-btn p-btn--sm p-btn--ghost" type="button" data-void="${esc(i.id)}">Void</button>` : ""}
        </div>
      </li>`).join("")}</ul>`;
  }
  async function loadInvoices() {
    errEl.textContent = "";
    const { data, error } = await sb.from("billing_invoices")
      .select("id,user_id,customer_email,customer_name,number,description,amount_due,amount_remaining,status,paid_out_of_band,payment_note,due_date,hosted_invoice_url,paid_at,voided_at,created_at")
      .order("created_at", { ascending: false }).limit(60);
    if (error) { errEl.textContent = "Invoices could not be loaded. Refresh to try again."; listEl.innerHTML = ""; return; }
    invoices = data || [];
    render();
  }

  // ---------- Mark paid / Void ----------
  let act = null;   // { kind: "paid"|"void", inv }
  listEl.addEventListener("click", (e) => {
    const p = e.target.closest("[data-paid]"), v = e.target.closest("[data-void]");
    if (!p && !v) return;
    const inv = invoices.find((i) => i.id === (p || v).getAttribute(p ? "data-paid" : "data-void"));
    if (!inv) return;
    act = { kind: p ? "paid" : "void", inv };
    const who = inv.customer_name || inv.customer_email || "this client";
    $("billActTitle").textContent = p ? "Mark paid" : "Void invoice";
    $("billActText").textContent = p
      ? `Record that ${who} paid ${usd(inv.amount_remaining || inv.amount_due)} outside Stripe. No card is charged.`
      : `Cancel the ${usd(inv.amount_due)} invoice to ${who}? Its payment link stops working. This can't be undone; bill again if needed.`;
    $("billPaidFields").hidden = !p;
    $("billActMsg").textContent = "";
    const go = $("billActGo");
    go.textContent = p ? "Mark paid" : "Void invoice";
    go.classList.toggle("p-btn--danger", !p);
    btnState(go, "idle");
    actForm.reset();
    openDlg(actModal, p ? $("billMethod") : go);
  });
  actForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!act) return;
    const go = $("billActGo");
    btnState(go, "busy");
    $("billActMsg").textContent = "";
    try {
      if (act.kind === "paid") await callEdge("admin-invoice-mark-paid", { invoice_id: act.inv.id, method: $("billMethod").value, note: $("billNote").value.trim() });
      else await callEdge("admin-invoice-void", { invoice_id: act.inv.id });
      btnState(go, "done", act.kind === "paid" ? "Marked paid" : "Voided");
      setTimeout(() => closeDlg(actModal), 600);
      loadInvoices();
    } catch (err) {
      btnState(go, "idle");
      $("billActMsg").textContent = err?.message || "Nothing changed. Try again.";
    }
  });

  // ---------- start: admins only ----------
  async function start() {
    const { data: s } = await sb.auth.getSession();
    const uid = s?.session?.user?.id;
    if (!uid) return;
    const { data } = await sb.from("user_profiles").select("is_admin").eq("user_id", uid).maybeSingle();
    if (data?.is_admin !== true) return;
    panel.hidden = false;
    loadInvoices();
  }
  start();
  sb.auth.onAuthStateChange((ev) => {
    if (ev === "SIGNED_OUT") panel.hidden = true;
    else if (ev === "SIGNED_IN" && panel.hidden) setTimeout(start, 0);
  });
})();
