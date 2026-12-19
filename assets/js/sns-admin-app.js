/**************************************************************
 * REQUIRED: Paste your Supabase details below
 **************************************************************/
const SUPABASE_URL = "https://api.kxsaku.com";
const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
/**************************************************************/

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
// One script for both layouts: index.html (desktop) and mobile.html (phone: drawer, bottom bar for ticked rows).

// shared helpers (plain-words errors, service labels); the page works without them if the import fails
const commonP = import("/assets/js/sns-portal-common.js").catch(() => null);
async function friendly(e, fallback){
  const c = await commonP;
  return c ? c.friendlyError(e, fallback) : (e?.message || fallback || "Something went wrong. Try again.");
}
let svcLabels = (v) => Array.isArray(v) ? v.join(", ") : (v || "");
commonP.then(c => { if (c) { svcLabels = c.serviceLabels; if (allInquiries.length) applySearchAndRender(); } });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;   // same rule as the inquiry form

async function checkIsAdmin(userId) {
  const { data } = await sb.from("user_profiles").select("is_admin").eq("user_id", userId).maybeSingle();
  return data?.is_admin === true;
}

const inviteEmailEl = document.getElementById("inviteEmail");
const inviteBtn = document.getElementById("inviteBtn");
const inviteMsg = document.getElementById("inviteMsg");

async function callEdge(fnName, payload = {}) {
  const { data: sess } = await sb.auth.getSession();
  const token = sess?.session?.access_token;
  if (!token) throw new Error("Not logged in.");

  const res = await fetch(`${SUPABASE_URL}/functions/v1/${fnName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const j = await res.json().catch(() => null);
  if (!res.ok || !j) {
    if (j && j.error) throw new Error(j.error);
    throw new Error(res.status === 429 ? "Too many tries. Wait a minute, then try again." : "The server had a problem. Try again in a minute.");
  }
  return j;
}

async function sendInvite(){
  if (inviteBtn.disabled) return;
  inviteMsg.textContent = "";
  const email = (inviteEmailEl.value || "").trim().toLowerCase();
  if (!email) { inviteMsg.textContent = "Error: Enter an email."; inviteEmailEl.focus(); return; }
  if (!EMAIL_RE.test(email)) { inviteMsg.textContent = "Error: Check the email address. It should look like name@company.com."; inviteEmailEl.focus(); return; }

  inviteBtn.disabled = true;
  try {
    await callEdge("admin-invite", { email });
    inviteMsg.textContent = `Invite sent to ${email}`;
    inviteEmailEl.value = "";
  } catch (e) {
    inviteMsg.textContent = "Error: " + await friendly(e, "The invite was not sent. Try again.");
  } finally {
    inviteBtn.disabled = false;
  }
}
inviteBtn?.addEventListener("click", sendInvite);
inviteEmailEl?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sendInvite(); } });
inviteEmailEl?.setAttribute("enterkeyhint", "send");


const searchBox = document.getElementById("searchBox");



let allInquiries = [];
let filteredInquiries = [];


function fmtWO(n){
  if (n == null) return "";
  return "WO-" + String(n).padStart(6, "0");
}

function includesCI(haystack, needle){
  return (haystack || "").toString().toLowerCase().includes((needle || "").toString().toLowerCase());
}
const rowsEl = document.getElementById("rows");
const errBox = document.getElementById("errBox");
const okBox = document.getElementById("okBox");
const whoami = document.getElementById("whoami");
const logoutBtn = document.getElementById("logoutBtn");
const loginCloseBtn = document.getElementById("loginCloseBtn");

const loginOverlay = document.getElementById("loginOverlay");
const loginBtn = document.getElementById("loginBtn");
const loginEmail = document.getElementById("loginEmail");
const loginPass = document.getElementById("loginPass");
const loginErr = document.getElementById("loginErr");
const loginHint = document.getElementById("loginHint");

const selectAll = document.getElementById("selectAll");
const refreshBtn = document.getElementById("refreshBtn");
const resetWorkOrdersBtn = document.getElementById("resetWorkOrdersBtn");

// The result line sits above the list: when it appears (or its height changes) the list below glides to its new place
// instead of jumping under the admin's eyes. Transform only; nothing that holds a fixed element is moved.
function glideBelowMsgs(mutate) {
  const box = okBox.closest(".adm-msgs");
  const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!box || reduce || !Element.prototype.animate) { mutate(); return; }
  const y0 = box.getBoundingClientRect().bottom;
  mutate();
  const dy = y0 - box.getBoundingClientRect().bottom;
  if (Math.abs(dy) < 1) return;
  for (let n = box.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.matches(".adm-bulk, .adm-ql") || n.querySelector(".adm-bulk, .adm-ql")) continue;
    n.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 320, easing: "cubic-bezier(.16,1,.3,1)" });
  }
}

function showErr(msg) {
  glideBelowMsgs(() => {
    okBox.style.display = "none";
    errBox.style.display = "block"; errBox.textContent = msg;
  });
  // the toolbar or the phone's bottom bar may be far from the message: bring it into view
  const r = errBox.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight) errBox.scrollIntoView({ block: "center", behavior: "smooth" });
}
function clearErr() { errBox.style.display = "none"; errBox.textContent = ""; }
function staleOk() { if (okBox.style.display === "block") okBox.classList.add("is-stale"); }
function clearOk() { okBox.style.display = "none"; okBox.textContent = ""; okBox.classList.remove("is-stale"); }
// The result line stays until the next result replaces it (an error takes its place): it used to vanish after 2 s and
// the table jumped up under the rows that had just changed. A new message comes in where the old one was.
// Once the admin ticks or unticks rows the line is about an earlier selection: it dims in place (no jump under the
// pointer) and goes when Refresh is pressed or the search changes (both redraw the list anyway).
function showOk(msg) {
  const was = okBox.style.display === "block";
  okBox.classList.remove("is-stale");
  glideBelowMsgs(() => {
    errBox.style.display = "none";
    okBox.style.display = "block"; okBox.textContent = msg;
  });
  if (was) { okBox.style.animation = "none"; void okBox.offsetWidth; okBox.style.animation = ""; }   // replay the alert entrance (portal.css)
}

const adminCard = document.getElementById("adminCard");

function getEmail(r){
  return (r?.contact_email ?? r?.email ?? r?.contactEmail ?? r?.contact_email_address ?? r?.contactEmailAddress ?? "");
}
function getPhone(r){
  return (r?.contact_phone ?? r?.phone ?? r?.contactPhone ?? r?.contact_phone_number ?? r?.contactPhoneNumber ?? "");
}

function setLocked(isLocked){
if (isLocked){
    adminCard.style.display = "none";   // nothing visible behind overlay
} else {
    adminCard.style.display = "block";
  }
}

function applySearchAndRender(){
  const q = (searchBox?.value || "").trim().toLowerCase();

  filteredInquiries = !q ? allInquiries : allInquiries.filter(r => {
    const wo = fmtWO(r.work_order);
    const services = (Array.isArray(r.services) ? r.services.join(", ") : (r.services || "")) + " " + svcLabels(r.services);
    return (
      includesCI(r.contact_name, q) ||
      includesCI(getEmail(r), q) ||
      includesCI(getPhone(r), q) ||
      includesCI(r.business_name, q) ||
      includesCI(services, q) ||
      includesCI(wo, q) ||
      includesCI(r.work_order, q)
    );
  });

  if (!filteredInquiries.length) {
    rowsEl.innerHTML = `<tr class="adm-empty-row"><td colspan="9"><div class="p-empty">
      <p class="p-empty__title">No inquiries match "${sanitize(q)}"</p>
      <p class="p-empty__text">Search looks at name, email, phone, business, services and work order number. Clear the search box to see every inquiry.</p>
    </div></td></tr>`;
    selectAll.checked = false;
    updateBulkCount();
    return;
  }

  rowsEl.innerHTML = filteredInquiries.map(r => `
    <tr data-rowid="${sanitize(r.id)}">
      <td class="p-check-cell" data-label="Select"><label class="adm-check"><input type="checkbox" data-id="${sanitize(r.id)}" aria-label="Select ${sanitize(fmtWO(r.work_order) || "inquiry")}"></label></td>
      <td data-label="Date" class="adm-date">${sanitize(fmtDate(r.created_at))}</td>
      <td data-label="Work order" class="p-table__primary p-nowrap"><span class="p-code">${sanitize(fmtWO(r.work_order))}</span></td>
      <td data-label="Priority"><span class="p-flag ${flagClass(r.priority_flag)}">${sanitize(priorityLabel(r.priority_flag))}</span></td>
      <td data-label="Status" class="status ${statusClass(r.status)}"><span class="p-chip ${statusChip(r.status)}">${sanitize(titleCase(r.status || "assigned"))}</span></td>
      <td data-label="Contact">${sanitize(r.contact_name || "")}</td>
      <td data-label="Business">${sanitize(r.business_name || "")}</td>
      <td data-label="Services" class="adm-services">${sanitize(svcLabels(r.services))}</td>
      <td class="p-actions">
        <button class="p-btn p-btn--sm p-btn--icon adm-eye" data-eye="${sanitize(r.id)}" type="button" aria-label="Quick look" title="Quick look"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button>
        <button class="p-btn p-btn--sm" data-view="${sanitize(r.id)}" type="button">View</button>
        <button class="p-btn p-btn--sm p-btn--danger-quiet" data-del="${sanitize(r.id)}" type="button">Delete</button>
      </td>
    </tr>
  `).join("");

  // keep "select all" sane after rerender
  selectAll.checked = false;
  updateBulkCount();
}

// phone page: the bar of status / priority / delete buttons appears once a row is ticked, with the count.
// Desktop: the count sits in the list head (#selCount), and the buttons that act on ticked rows look unavailable
// until one is ticked (aria-disabled is the look only: a click still says "Select at least one inquiry.")
const bulkCount = document.getElementById("bulkCount");
const selCount = document.getElementById("selCount");
function updateBulkCount(){
  const n = getSelectedIds().length;
  const words = n ? n + (n === 1 ? " inquiry selected" : " inquiries selected") : "";
  if (bulkCount) bulkCount.textContent = words;
  if (selCount) selCount.textContent = n ? n + " selected" : "";
  document.querySelectorAll("[data-needs-selection]").forEach(b => {
    b.setAttribute("aria-disabled", n ? "false" : "true");
    if (n) b.removeAttribute("title"); else b.title = "Tick rows first";
  });
}
// re-render the list and keep whatever rows were ticked (delete, background re-sync)
function retick(ids){
  ids.forEach(id => { const cb = rowsEl.querySelector(`input[data-id="${CSS.escape(String(id))}"]`); if (cb) cb.checked = true; });
  updateBulkCount();
}
rowsEl.addEventListener("change", (e) => {
  if (e.target && e.target.matches && e.target.matches("input[data-id]")) staleOk();
  updateBulkCount();
  keepTickedRowInView(e.target);
});
// the bar rises from the bottom of the screen; if it now covers the row just ticked, move the page up so that row stays in sight
const bulkBar = document.getElementById("bulkBar");
function keepTickedRowInView(cb){
  if (!bulkBar || !cb || !cb.matches || !cb.matches("input[data-id]") || !cb.checked) return;
  const row = cb.closest("tr");
  if (!row || getComputedStyle(bulkBar).position !== "fixed") return;
  // the bar is still sliding in (transform), so its resting top is worked out from its height, not its current box
  const rowBox = row.getBoundingClientRect(), barTop = document.documentElement.clientHeight - bulkBar.offsetHeight;
  if (rowBox.bottom > barTop) {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollBy({ top: rowBox.bottom - barTop + 12, behavior: still ? "auto" : "smooth" });
  }
}


if (resetWorkOrdersBtn) {
  resetWorkOrdersBtn.addEventListener("click", async () => {
    clearErr();

    const user = await requireAdminSession();
    if (!user) return;

    // one styled confirm that asks for the word RESET (the two browser confirms are the fallback without the toolkit)
    const ok = window.SNS && SNS.confirm
      ? await SNS.confirm({ title: "Reset all work order numbers?", body: "Every inquiry gets a new work order number. This cannot be undone.", yes: "Reset numbers", no: "Cancel", typeText: "RESET" })
      : (confirm("Reset all work order numbers? Every inquiry gets a new work order number.") && confirm("This cannot be undone. Reset the numbers?"));
    if (!ok) return;

    if (window.SNS) SNS.btn(resetWorkOrdersBtn, "busy"); else resetWorkOrdersBtn.disabled = true;

    const { error } = await sb.rpc("reset_work_orders");

    if (window.SNS) SNS.btn(resetWorkOrdersBtn, "idle"); else resetWorkOrdersBtn.disabled = false;

    if (error) {
      showErr("Reset failed. " + await friendly(error));
      return;
    }

    showOk("Work order numbers reset.");
    await loadInquiries({ quiet: true });
  });
}

loginCloseBtn.addEventListener("click", () => {
hideLogin();

// Go back to the page you were on before clicking Admin (best UX)
if (history.length > 1) history.back();
else window.location.href = "/"; // fallback
});



function showLogin(msg) {
// Hide the admin UI entirely (no blurred "leak" behind the modal)
if (adminCard) adminCard.style.display = "none";

loginOverlay.style.display = "flex";
loginErr.style.display = "none";
loginErr.textContent = "";
loginHint.textContent = msg || "";

// DO NOT prefill email
loginEmail.value = "";
loginPass.value = "";
}

function hideLogin() {
  loginOverlay.style.display = "none";
  loginErr.style.display = "none";
  loginErr.textContent = "";
  loginHint.textContent = "";
}

function sanitize(s) {
  return (s ?? "").toString().replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;" }[m]));
}

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleString(undefined, { year:"numeric", month:"short", day:"2-digit", hour:"2-digit", minute:"2-digit" });
}

function flagClass(v) {
  if (v === "red") return "f-red p-flag--red";
  if (v === "yellow") return "f-yellow p-flag--yellow";
  if (v === "green") return "f-green p-flag--green";
  return "f-none";
}

function statusClass(v) {
  if (v === "working") return "s-working";
  if (v === "completed") return "s-completed";
  return "s-assigned";
}

// status chip colour (the word is always shown too)
function statusChip(v) {
  if (v === "working") return "p-chip--progress";
  if (v === "completed") return "p-chip--ok";
  if (!v || v === "assigned") return "p-chip--info";
  return "p-chip--muted";
}

// priority in words: the stored values stay red / yellow / green / none, only the label changes
function priorityLabel(v) {
  return ({ red: "High", yellow: "Medium", green: "Low" })[v] || "None";
}

function titleCase(v) {
  const t = (v ?? "").toString();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function getSelectedIds() {
  return Array.from(document.querySelectorAll("input[data-id]:checked")).map(x => x.getAttribute("data-id"));
}

async function requireAdminSession() {
  const { data: { user } } = await sb.auth.getUser();

  if (!user) {
    whoami.textContent = "Not signed in";
    logoutBtn.style.display = "none";
    setLocked(true);
    showLogin("Sign in to load inquiries.");
    return null;
  }

  if (!(await checkIsAdmin(user.id))) {
    // A client who followed the footer's Admin login link: leave their own session alone
    whoami.textContent = "Not an admin account";
    whoami.title = user.email || "";
    logoutBtn.style.display = "none";
    setLocked(true);
    if (loginOverlay.style.display !== "flex") showLogin("This account is not an admin. Sign in with your admin email.");
    return null;
  }

  whoami.textContent = "Signed in: " + user.email;
  whoami.title = user.email;
  logoutBtn.style.display = "inline-flex";
  setLocked(false);
  hideLogin();
  if (adminCard) adminCard.style.display = "block";
  return user;
}

// Prevent overlapping renders (this fixes the duplicates/refresh weirdness)
let loadNonce = 0;

// quiet: a background re-sync (after a delete or a status change) that nobody asked for with Refresh, so Refresh does not
// spin; the button that was pressed has already shown busy. Every load ends by re-enabling Refresh, so a quiet load that
// replaces a Refresh still in flight cannot leave the spinner on.
async function loadInquiries(opts) {
  const myNonce = ++loadNonce;
  clearErr();

  if (!(opts && opts.quiet)) refreshBtn.disabled = true;   // .p-btn--async: disabled shows the spinner

  // Require admin first
  const user = await requireAdminSession();
  if (!user) {
    refreshBtn.disabled = false;
    return;
  }

  // Query
  const { data, error } = await sb
    .from("inquiries")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);


  // If another load started after this one, ignore this result
  if (myNonce !== loadNonce) return;

  refreshBtn.disabled = false;

  if (error) {
    rowsEl.innerHTML = "";
    updateBulkCount();
    showErr("Could not load inquiries. " + await friendly(error));
    return;
  }

  if (!data || data.length === 0) {
    rowsEl.innerHTML = `<tr class="adm-empty-row"><td colspan="9"><div class="p-empty">
      <p class="p-empty__title">No inquiries yet</p>
      <p class="p-empty__text">New inquiries from the inquiry form show up here. Use Refresh to check again.</p>
    </div></td></tr>`;
    allInquiries = [];
    updateBulkCount();
    return;
  }


  // Build rows once (avoids duplicate append behavior). The first arrival replaces the loading rows with one plain fade.
  const first = !!rowsEl.querySelector(".adm-loading");
  allInquiries = data;
  applySearchAndRender();
  if (first && window.SNS) SNS.replay(rowsEl, "p-in");



  selectAll.checked = false;
}

const writeBtns = () => document.querySelectorAll("#markWorkingBtn,#markCompletedBtn,#resetAssignedBtn,#flagRedBtn,#flagYellowBtn,#flagGreenBtn,#flagNoneBtn,#deleteSelectedBtn");
let writing = false;
// btn: the button that was pressed (it shows the spinner while the change saves). After a change the same rows stay
// ticked, their cells flash green once and the changed chip or flag blinks amber, and the line above says what changed.
async function updateMany(patch, btn) {
  if (writing) return;
  clearErr();
  const ids = getSelectedIds();
  if (ids.length === 0) { showErr("Select at least one inquiry."); return; }

  writing = true;
  const hadFocus = !!btn && document.activeElement === btn;   // disabling drops keyboard focus: it comes back below
  if (window.SNS && btn) SNS.btn(btn, "busy");
  writeBtns().forEach(b => b.disabled = true);
  let saved = false;
  try {
    const { error } = await sb.from("inquiries").update(patch).in("id", ids);
    if (error) { showErr(await friendly(error)); return; }   // the selection is left as it was
    saved = true;
  } catch (e) {
    showErr(await friendly(e));
  } finally {
    writing = false;
    if (window.SNS && btn) SNS.btn(btn, "idle");
    writeBtns().forEach(b => b.disabled = false);
    if (hadFocus && (!document.activeElement || document.activeElement === document.body)) btn.focus({ preventScroll: true });
  }
  if (!saved) return;
  await loadInquiries({ quiet: true });
  retick(ids);   // all ticks first, so the phone's bar never sees an empty selection (it would slide in again)
  if (window.SNS) ids.forEach(id => {
    const tr = rowsEl.querySelector(`tr[data-rowid="${CSS.escape(String(id))}"]`); if (!tr) return;
    SNS.replay(tr, "is-flash");
    SNS.replay(tr.querySelector(patch.status ? ".p-chip" : ".p-flag"), "is-set");
  });
  const n = ids.length, noun = n === 1 ? "inquiry" : "inquiries";
  showOk(patch.status ? `Set ${n} ${noun} to ${titleCase(patch.status)}.` : `Set priority to ${priorityLabel(patch.priority_flag)} on ${n} ${noun}.`);
}

let deleting = false;
async function deleteMany(ids, btn) {
  if (deleting) return;
  clearErr();
  if (!ids || ids.length === 0) { showErr("Select at least one inquiry."); return; }

  const n = ids.length, noun = n === 1 ? "inquiry" : "inquiries";
  const rowOf = (id) => rowsEl.querySelector(`tr[data-rowid="${CSS.escape(String(id))}"]`);
  // one inquiry: name it, so the right row is deleted
  const one = n === 1 ? allInquiries.find(r => String(r.id) === String(ids[0])) : null;
  const body = one ? `${fmtWO(one.work_order) || "This inquiry"}${one.contact_name ? " from " + one.contact_name : ""}. This cannot be undone.` : "This cannot be undone.";
  const ok = window.SNS && SNS.confirm
    ? await SNS.confirm({ title: `Delete ${n} ${noun}?`, body, yes: `Delete ${n} ${noun}`, no: n === 1 ? "Keep it" : "Keep them" })
    : confirm(`Delete ${n} ${noun}? This cannot be undone.`);
  if (!ok) return;
  const opener = document.activeElement;   // a disabled button drops focus: it comes back below
  deleting = true;
  if (window.SNS && btn && btn.isConnected) SNS.btn(btn, "busy");
  try {

  const { error, count } = await sb
    .from("inquiries")
    .delete({ count: "exact" })
    .in("id", ids);

  if (error) {
    showErr("Delete failed. " + await friendly(error));
    return;
  }

  if (!count || count === 0) {
    showErr("Nothing was deleted. This account may not be allowed to delete inquiries.");
    return;
  }

  // the deleted rows fade out, then the rows below glide up into the gap; rows still ticked stay ticked
  const gone = new Set(ids.map(String));
  const rows = Array.from(rowsEl.querySelectorAll("tr[data-rowid]"));
  const at = rows.findIndex(tr => gone.has(tr.getAttribute("data-rowid")));
  const hadFocus = rows.some(tr => gone.has(tr.getAttribute("data-rowid")) && tr.contains(opener));
  ids.forEach(id => rowOf(id)?.classList.add("is-leaving"));
  await new Promise(r => setTimeout(r, window.SNS && !SNS.reduce ? 140 : 0));
  const kept = getSelectedIds().filter(id => !gone.has(String(id)));
  allInquiries = allInquiries.filter(r => !gone.has(String(r.id)));
  const rerender = () => { applySearchAndRender(); retick(kept); };
  if (window.SNS) SNS.flip(rowsEl, rerender); else rerender();
  // keyboard focus was on a deleted row: put it on the row that took its place (or the search box)
  if (hadFocus) {
    const left = rowsEl.querySelectorAll("tr[data-rowid]");
    const next = left.length ? left[Math.min(Math.max(at, 0), left.length - 1)].querySelector("[data-view]") : searchBox;
    try { next?.focus({ preventScroll: true }); } catch { next?.focus(); }
  }
  showOk(`${count} ${count === 1 ? "inquiry" : "inquiries"} deleted.`);
  // re-sync with the server once the rows have settled (same rows: no motion); ticks are kept
  setTimeout(async () => { const t = getSelectedIds(); await loadInquiries({ quiet: true }); retick(t); }, 400);
  } catch (e) {
    showErr("Delete failed. " + await friendly(e));
  } finally {
    deleting = false;
    if (window.SNS && btn) SNS.btn(btn, "idle");
    if (btn && btn.isConnected && opener === btn && (!document.activeElement || document.activeElement === document.body)) btn.focus({ preventScroll: true });
  }
}



// Toolbar events

// --- Tooltip helpers (global floating tooltip; not clipped) ---
const qlTooltip = document.getElementById("qlTooltip");

function showTooltip(html, x, y) {
  qlTooltip.innerHTML = html;
  qlTooltip.style.display = "block";

  const pad = 14;
  // Force layout so rect is accurate after innerHTML change
  const rect = qlTooltip.getBoundingClientRect();

  let left = x + 14;
  let top  = y + 14;

  if (left + rect.width + pad > window.innerWidth) left = window.innerWidth - rect.width - pad;
  if (top + rect.height + pad > window.innerHeight) top = window.innerHeight - rect.height - pad;

  qlTooltip.style.left = left + "px";
  qlTooltip.style.top  = top + "px";
}

function hideTooltip() {
  qlTooltip.style.display = "none";
  qlTooltip.innerHTML = "";
}

// --- Row-level actions + tooltip (event delegation) ---



document.addEventListener("click", async (e) => {
  const viewBtn = e.target.closest("[data-view]");
  if (viewBtn) {
    const id = viewBtn.getAttribute("data-view");
    window.location.href = `/sns-inquiry-view/?id=${encodeURIComponent(id)}`;
    return;
  }

  const delBtn = e.target.closest("[data-del]");
  if (delBtn) {
    const id = delBtn.getAttribute("data-del");
    await deleteMany([id], delBtn);
    return;
  }
});

// Quick look goes away when the page scrolls (it would point at the wrong row) or on Escape
window.addEventListener("scroll", () => { if (qlTooltip.style.display === "block") hideTooltip(); }, { passive: true });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && qlTooltip.style.display === "block") hideTooltip(); });

// Keep tooltip near cursor when visible
// Quick look needs a pointer that hovers; a tap on a touch screen would leave the card stuck over the table
const canHover = window.matchMedia("(hover:hover)");
document.addEventListener("mousemove", (e) => {
  if (!canHover.matches) return;
  if (qlTooltip.style.display === "block") {
    showTooltip(qlTooltip.innerHTML, e.clientX, e.clientY);
  }
});

// IMPORTANT: use mouseover/mouseout (mouseenter doesn't bubble reliably for delegation)
document.addEventListener("mouseover", (e) => {
  if (!canHover.matches) return;
  const eyeBtn = e.target.closest("[data-eye]");
  if (!eyeBtn) return;

  const row = eyeBtn.closest("tr");
  if (!row) return;

  const tds = row.querySelectorAll("td");
  const date     = tds[1]?.textContent?.trim() || "";
  const workOrder= tds[2]?.textContent?.trim() || "";
  const priority = tds[3]?.textContent?.trim() || "";
  const status   = tds[4]?.textContent?.trim() || "";
  const contact  = tds[5]?.textContent?.trim() || "";
  const business = tds[6]?.textContent?.trim() || "";
  const services = tds[7]?.textContent?.trim() || "";

  const html = `
    <p class="adm-ql__title">Quick look</p>
    <dl class="adm-ql__list">
      <div><dt>Date</dt><dd>${sanitize(date)}</dd></div>
      <div><dt>Work order</dt><dd><span class="p-code">${sanitize(workOrder)}</span></dd></div>
      <div><dt>Status</dt><dd>${sanitize(status)}</dd></div>
      <div><dt>Priority</dt><dd>${sanitize(priority)}</dd></div>
      <div><dt>Contact</dt><dd>${sanitize(contact)}</dd></div>
      <div><dt>Business</dt><dd>${sanitize(business)}</dd></div>
      <div><dt>Services</dt><dd>${sanitize(services)}</dd></div>
    </dl>
  `;

  showTooltip(html, e.clientX, e.clientY);
});

// Search
searchBox.addEventListener("input", () => { clearOk(); applySearchAndRender(); });




document.addEventListener("mouseout", (e) => {
  const eyeBtn = e.target.closest("[data-eye]");
  if (!eyeBtn) return;

  // If you're still inside the same eye button, ignore
  if (e.relatedTarget && eyeBtn.contains(e.relatedTarget)) return;

  hideTooltip();
});

document.getElementById("refreshBtn").addEventListener("click", () => { clearOk(); loadInquiries(); });
document.getElementById("markWorkingBtn").addEventListener("click", (e) => updateMany({ status: "working" }, e.currentTarget));
document.getElementById("markCompletedBtn").addEventListener("click", (e) => updateMany({ status: "completed" }, e.currentTarget));
document.getElementById("resetAssignedBtn").addEventListener("click", (e) => updateMany({ status: "assigned" }, e.currentTarget));

document.getElementById("flagRedBtn").addEventListener("click", (e) => updateMany({ priority_flag: "red" }, e.currentTarget));
document.getElementById("flagYellowBtn").addEventListener("click", (e) => updateMany({ priority_flag: "yellow" }, e.currentTarget));
document.getElementById("flagGreenBtn").addEventListener("click", (e) => updateMany({ priority_flag: "green" }, e.currentTarget));
document.getElementById("flagNoneBtn").addEventListener("click", (e) => updateMany({ priority_flag: "none" }, e.currentTarget));


document.getElementById("deleteSelectedBtn").addEventListener("click", (e) => deleteMany(getSelectedIds(), e.currentTarget));




selectAll.addEventListener("change", (e) => {
  staleOk();
  document.querySelectorAll("input[data-id]").forEach(cb => cb.checked = e.target.checked);
  updateBulkCount();
});

// Row-level delete (event delegation)

logoutBtn.addEventListener("click", async () => {
  const c = await commonP;  document.querySelector(".p-drawer.open .p-drawer__head .p-iconbtn")?.click();   // phone: close the menu first

  if (c) await c.signOutSafely(sb); else await sb.auth.signOut();
  showOk("Signed out.");
  await loadInquiries();
});

let signingIn = false;
async function doSignIn(){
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
    await loadInquiries();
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

// Important: This can fire during session restore. With nonce guard above, it won't duplicate rows.
sb.auth.onAuthStateChange(() => { loadInquiries(); });

loadInquiries();
