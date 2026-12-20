import { createClient } from "/vendor/supabase-esm.js";
import { friendlyError, serviceLabels, budgetLabel, timelineLabel, signOutSafely } from "/assets/js/sns-portal-common.js";

// One script for both layouts: index.html (desktop) and mobile.html (phone, drawer menu).

const SUPABASE_URL = "https://api.kxsaku.com";
const SUPABASE_ANON_KEY = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
const FN_BASE = `${SUPABASE_URL}/functions/v1`;

const who = document.getElementById("who");
const logoutBtn = document.getElementById("logout");

const inqStatus = document.getElementById("inqStatus");
const inqBox = document.getElementById("inqBox");
const viewHistory = document.getElementById("viewHistory");

const subState = document.getElementById("subState");
const subscribeBtn = document.getElementById("subscribeBtn");
const manageBtn = document.getElementById("manageBtn");
const elSubStatus  = document.getElementById("subStatus");
const elPayStatus  = document.getElementById("payStatus");
const elPeriodEnd  = document.getElementById("periodEnd");
const elPaidAmount = document.getElementById("paidAmount");

// --------------------
// Client Chat elements
// --------------------
const chatState = document.getElementById("chatState");
const chatBody = document.getElementById("chatBody");
const chatInput = document.getElementById("chatInput");
const chatSend = document.getElementById("chatSend");
const chatRefresh = document.getElementById("chatRefresh");
const chatSearch = document.getElementById("chatSearch");
const chatHint = document.getElementById("chatHint");
const chatTyping = document.getElementById("chatTyping");
const chatFile = document.getElementById("chatFile");
const chatAttachBtn = document.getElementById("chatAttachBtn");
const chatAttachTray = document.getElementById("chatAttachTray");
const chatDrop = document.getElementById("chatDrop");

let chatPendingFiles = []; // { storage_path, original_name, mime_type, size_bytes }


let chatTypingHideTimer = null;
let chatTypingSendTimer = null;
let chatTypingOn = false;


const chatOnlineDot = document.getElementById("chatOnlineDot");
const chatOnlineText = document.getElementById("chatOnlineText");
const chatUnreadDot = document.getElementById("chatUnreadDot");
const chatUnreadText = document.getElementById("chatUnreadText");

const chatJump = document.getElementById("chatJump");
const chatJumpBtn = document.getElementById("chatJumpBtn");

let chatThreadId = null;
let chatMessages = [];
let chatRealtimeSub = null;
let chatSearchQ = "";

// Motion and jump-button state. Messages that arrive after the first load rise into place; the ones that were
// already there never animate again on a re-render (search, edit, receipt).
const chatSeen = new Set();
let chatPrimed = false;
let chatViewLen = 0;     // messages shown by the last render (the jump button only appears when there are some)
let chatNewCount = 0;    // messages that arrived while you were reading further up
const SNSkit = () => window.SNS || null;   // site.js toolkit; every call below also works without it



async function requireUser() {
  const { data: { session } } = await sb.auth.getSession();
  const user = session?.user;

  if (!user) {
    window.location.href = "/sns-login/";
    return null;
  }

  // the admin account has no client dashboard: the one login page can land it here from an old link
  const { data: prof } = await sb.from("user_profiles").select("is_admin").eq("user_id", user.id).maybeSingle();
  if (prof?.is_admin === true) { window.location.replace("/sns-admin/"); return null; }

  if (who) { who.textContent = user.email; who.title = user.email; }
  // the public pages' account button (site.js) shows this account's name and links here
  sb.from("client_profiles").select("contact_name").eq("user_id", user.id).maybeSingle().then(({ data }) => {
    try { localStorage.setItem("sns-account", JSON.stringify({ uid: user.id, role: "client", name: data?.contact_name || "" })); } catch {}
  }, () => {});
  return user;
}

async function doLogout(){
  await signOutSafely(sb);
  window.location.href = "/sns-login/";
}
logoutBtn?.addEventListener("click", doLogout);
document.getElementById("logoutMenu")?.addEventListener("click", doLogout);   // phone drawer

function fmtDate(iso){
  try { return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); } catch { return iso || ""; }
}

async function loadInquiry(email){
  const { data, error } = await sb
    .from("inquiries")
    .select("created_at,contact_name,business_name,location,services,timeline,budget,goals,phone")
    .eq("email", email)
    .order("created_at", { ascending:false })
    .limit(1);

  if (error) {
    inqStatus.textContent = "Error: could not load inquiry.";
    inqBox.innerHTML = "";
    return;
  }

  if (!data || !data[0]) {
    inqStatus.textContent = "None yet";
    inqBox.innerHTML = `
      <div class="p-empty dash-empty">
        <p class="p-empty__text">No inquiries yet. Inquiries you send from the website appear here with their details.</p>
        <a class="p-btn p-btn--primary" href="/sns-inquiry/">Start an inquiry</a>
      </div>
    `;
    SNSkit()?.replay(inqBox, "fadeIn");
    return;
  }

  const r = data[0];
  inqStatus.textContent = `Submitted ${fmtDate(r.created_at)}`;
  inqBox.innerHTML = `
    <dl class="p-kv dash-kv">
      <div><dt>Contact</dt><dd>${esc(r.contact_name) || "—"}</dd></div>
      <div><dt>Business</dt><dd>${esc(r.business_name) || "—"}</dd></div>
      <div><dt>Location</dt><dd>${esc(r.location) || "—"}</dd></div>
      <div><dt>Phone</dt><dd>${esc(r.phone) || "—"}</dd></div>
      <div><dt>Services</dt><dd>${esc(serviceLabels(r.services)) || "—"}</dd></div>
      <div><dt>Timeline</dt><dd>${esc(timelineLabel(r.timeline)) || "—"}</dd></div>
      <div><dt>Budget</dt><dd>${esc(budgetLabel(r.budget)) || "—"}</dd></div>
    </dl>
  `;

  inqBox.classList.remove("fadeIn");
  void inqBox.offsetWidth;
  inqBox.classList.add("fadeIn");


}

// desktop: a button; phone: a plain link
if (viewHistory && viewHistory.tagName === "BUTTON") {
  viewHistory.addEventListener("click", () => { window.location.href = "/sns-inquiry-history/"; });
}

async function loadSubscription() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.access_token) return; // not logged in; requireUser() handles redirect

  const { data: resp, error } = await sb.functions.invoke("get-billing-status", {
    headers: { Authorization: `Bearer ${session.access_token}` }
  });

  if (error) {
    subState.innerHTML = `<div>Error: could not load subscription.</div>`;
    console.error("get-billing-status error:", error);
    subLed("");
    return;
  }

  const sub = resp?.subscription ?? null;

  if (!sub) {
    subState.innerHTML = `<div>No subscription record found yet.</div>`;
    elSubStatus.textContent = "—";
    elPayStatus.textContent = "—";
    elPaidAmount.textContent = "—";
    elPeriodEnd.textContent = "—";
    manageBtn.style.display = "none";
    subLoaded = true;   // known: no plan yet
    subLed("");
    return;
  }

  const statusRaw = (sub.status || "unknown").toString();
  const statusPretty = statusRaw === "trialing" ? "Active" : statusRaw.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

  const paymentRaw = (sub.last_payment_status || "unknown").toString();
  const paymentPretty = paymentRaw.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

  const paid = (sub.last_payment_amount != null)
    ? `$${Number(sub.last_payment_amount).toFixed(2)}`
    : "—";

  const periodEnd = sub.current_period_end
    ? new Date(sub.current_period_end).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
    : "—";

  elSubStatus.textContent = statusPretty;
  elPayStatus.textContent = paymentPretty;
  elPaidAmount.textContent = paid;
  elPeriodEnd.textContent = periodEnd;

  // the plan "links up": the four values crossfade in and the Status LED goes amber, then settles green (warn = amber)
  subLed(["active","trialing"].includes(statusRaw) ? "on" : ["past_due","unpaid"].includes(statusRaw) ? "warn" : "");
  const kit = SNSkit();
  if (kit) [elSubStatus, elPayStatus, elPaidAmount, elPeriodEnd].forEach(el => kit.replay(el.closest("dd"), "p-in"));

  const activeish = ["active","trialing","past_due","unpaid","incomplete"].includes(statusRaw);
  manageBtn.style.display = activeish ? "inline-flex" : "none";
  subscribeBtn.style.display = activeish ? "none" : "";   // a plan already exists: no second checkout
  subActive = activeish;
  subLoaded = true;

  subState.innerHTML = `<div>${
    statusRaw === "active" ? "Subscription is active."
    : statusRaw === "trialing" ? "Subscription is active. The setup payment covers your first month."
    : statusRaw === "past_due" ? "Payment is past due. Update billing in Manage subscription to restore service."
    : "No active subscription."
  }</div>`;
}



function subLed(state){
  const led = document.getElementById("subLed");
  if (!led) return;
  const kit = SNSkit();
  if (kit) { kit.led(led, state); return; }
  led.classList.toggle("is-on", state === "on");
  led.classList.toggle("is-warn", state === "warn");
}

async function callFn(name, body) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session?.access_token) throw new Error("Not logged in.");

  const { data, error } = await sb.functions.invoke(name, {
    body: body || {},
    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },
  });

  if (error) throw new Error(await friendlyError(error));
  return data;
}

// ---------- Text messages: the client's own consent (saved by client-sms-consent, append-only log) ----------
const smsToggle = document.getElementById("smsToggle");
const smsState = document.getElementById("smsState");
const smsMsg = document.getElementById("smsMsg");
function fmtPhone(e164){
  const d = String(e164 || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}` : "";
}
function smsShow(r){
  if (!smsToggle || !smsState) return;
  if (!r?.phone_e164){
    smsToggle.checked = false;
    smsToggle.disabled = true;
    smsState.textContent = "No mobile number on your account. Send one in Messages to get texts.";
    return;
  }
  smsToggle.disabled = false;
  smsToggle.checked = Boolean(r.consent);
  smsState.textContent = r.consent ? `On for ${fmtPhone(r.phone_e164)}` : `Off. Number on file: ${fmtPhone(r.phone_e164)}`;
}
async function loadSmsConsent(){
  if (!smsToggle) return;
  try { smsShow(await callFn("client-sms-consent", { action: "get" })); }
  catch (e) { console.error(e); smsState.textContent = "Could not load this setting."; }
}
smsToggle?.addEventListener("change", async () => {
  const want = smsToggle.checked;
  smsToggle.disabled = true;
  if (smsMsg) smsMsg.textContent = "";
  try {
    smsShow(await callFn("client-sms-consent", { action: "set", consent: want, version: smsToggle.value }));
  } catch (e) {
    smsToggle.checked = !want;
    smsToggle.disabled = false;
    if (smsMsg) smsMsg.textContent = e?.message || "Could not save. Try again.";
  }
});

// Subscribe / Manage problems show next to the buttons, not in a browser alert
let subActive = false;
let subLoaded = false;   // true only once the plan state came back; ?subscribe=1 waits for it
const subMsg = document.getElementById("subMsg");
function showSubMsg(text){
  if (!subMsg) return;
  subMsg.textContent = text || "";
}

function chatStopRealtime(){
  try{
    if (chatRealtimeSub){
      sb.removeChannel(chatRealtimeSub);
      chatRealtimeSub = null;
    }
  }catch(_){}
}

let chatMarkReadCooldown = false;

async function chatMarkRead(){
  if (!chatThreadId) return;
  if (document.visibilityState !== "visible") return;

  // simple throttle to avoid spamming updates
  if (chatMarkReadCooldown) return;
  chatMarkReadCooldown = true;
  setTimeout(() => { chatMarkReadCooldown = false; }, 900);

  try{
    await callFn("client-chat-mark-read", { thread_id: chatThreadId });

    // Tell admin chat to refresh receipts immediately
    try{
      if (chatThreadId && chatRealtimeSub) {
        await chatRealtimeSub.send({
          type: "broadcast",
          event: "read",
          payload: { role: "client", thread_id: chatThreadId, at: new Date().toISOString() }
        });
      }
    }catch(_){}
  }catch(_){
    // silent on purpose (read receipts should never break chat UI)
  }
}

// ---------------------
// Sound (client side)
// ---------------------
let audioCtx = null;
let audioUnlocked = false;

function ensureAudio(){
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

// Call once after any user gesture so sounds can play (autoplay restriction)
function unlockAudioOnce(){
  if (audioUnlocked) return;
  audioUnlocked = true;
  try {
    const ctx = ensureAudio();
    if (ctx.state === "suspended") ctx.resume();
  } catch(_) {}
}

window.addEventListener("pointerdown", unlockAudioOnce, { once: true });
window.addEventListener("keydown", unlockAudioOnce, { once: true });

function playTone(type){
  // type: "incoming" (admin->client), later we'll add "outgoing"
  try {
    const ctx = ensureAudio();
    if (ctx.state === "suspended") return;

    const now = ctx.currentTime;
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const g = ctx.createGain();

    // Modern, soft two-oscillator chime
    if (type === "incoming"){
      o1.frequency.value = 523.25;  // C5
      o2.frequency.value = 783.99;  // G5
    } else {
      o1.frequency.value = 440;     // A4
      o2.frequency.value = 659.25;  // E5
    }

    o1.type = "sine";
    o2.type = "sine";

    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    o1.connect(g);
    o2.connect(g);
    g.connect(ctx.destination);

    o1.start(now);
    o2.start(now);
    o1.stop(now + 0.36);
    o2.stop(now + 0.36);
  } catch(_) {}
}

// 7-day cooldown per thread+direction
function shouldPlayIncomingSound(threadId){
  if (!threadId) return false;
  const key = `sns_chat_sound_incoming_${threadId}`;
  const last = Number(localStorage.getItem(key) || "0");
  const now = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  if (now - last < sevenDaysMs) return false;
  localStorage.setItem(key, String(now));
  return true;
}



function chatStartRealtime(){
  chatStopRealtime();
  if (!chatThreadId) return;

  chatRealtimeSub = sb
    .channel(`chat:${chatThreadId}`)
    .on("postgres_changes", {
      event: "INSERT",
      schema: "public",
      table: "chat_messages",
      filter: `thread_id=eq.${chatThreadId}`,
    }, (payload) => {
      const m = payload.new;
      if (!m?.id) return;
      if (isSealed(m.body) || !m.body){
        if (chatMessages.some(x => x.id === m.id)) return;
        if (m.sender_role === "admin" && document.visibilityState === "visible" && shouldPlayIncomingSound(chatThreadId)) playTone("incoming");
        chatSyncFromServer();
        return;
      }

      const msg = {
        id: m.id,
        sender_role: m.sender_role,
        body: m.body,
        created_at: m.created_at,
        edited: !!m.edited_at,
        deleted: !!m.deleted_at,
        reply_to_message_id: m.reply_to_message_id ?? null,
      };

      if (chatMessages.some(x => x.id === msg.id)) return;

      // IMPORTANT: Realtime INSERT does not include joined attachments.
      // If this is an attachment-only message (body empty), reload history to fetch attachments + signed URLs.
      if (!msg.body) {
        chatLoadHistory().catch(() => {});
        return;
      }

      const wasNear = chatNearBottom();
      if (!wasNear) chatNewCount++;

      chatMessages.push(msg);

      // Play incoming sound when admin sends a message to the client (7-day cooldown)
      if (msg.sender_role === "admin" && document.visibilityState === "visible"){
        if (shouldPlayIncomingSound(chatThreadId)) playTone("incoming");
      }


      chatRender();

      if (wasNear){
        requestAnimationFrame(() => { chatBody.scrollTop = chatBody.scrollHeight; });
      } else {
        setUnread(true);
      }

      // If an admin message arrived and the client is viewing the chat, mark read
      if (msg.sender_role === "admin" && wasNear) {
        chatMarkRead();
      }

    })
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "chat_messages",
      filter: `thread_id=eq.${chatThreadId}`,
    }, (payload) => {
      const m = payload.new;
      if (!m?.id) return;

      const idx = chatMessages.findIndex(x => x.id === m.id);
      if (idx === -1) return;
      if (isSealed(m.body)){ chatSyncFromServer(); return; }

      chatMessages[idx] = {
        ...chatMessages[idx],
        body: m.body,
        edited: !!m.edited_at,
        deleted: !!m.deleted_at,
      };

      chatRender();
    })
    .on("broadcast", { event: "typing" }, (payload) => {
      const p = payload?.payload || {};
      if (p.role !== "admin") return;

      // the typing line keeps its row (dashboard.css), so showing it never resizes the message list
      chatTyping.classList.toggle("on", !!p.on);

      clearTimeout(chatTypingHideTimer);
      chatTypingHideTimer = setTimeout(() => {
        chatTyping.classList.remove("on");
      }, 1600);
    })
    .subscribe();
}

function chatSendTyping(on){
  if (!chatRealtimeSub) return;
  if (chatTypingOn === on) return;
  chatTypingOn = on;

  chatRealtimeSub.send({
    type: "broadcast",
    event: "typing",
    payload: { role: "client", on: !!on },
  });
}


// --------------------
// Client Chat helpers
// --------------------
function esc(s){
  return String(s ?? "")
    .replaceAll("&","&amp;")
    .replaceAll("<","&lt;")
    .replaceAll(">","&gt;")
    .replaceAll('"',"&quot;")
    .replaceAll("'","&#039;");
}

function chatAttsHTML(m){
    const atts = Array.isArray(m?.attachments) ? m.attachments : [];
    if (!atts.length) return "";

    const items = atts.map(a => {
      const url = a?.url || a?.signed_url || "";
      const name = a?.file_name || a?.original_name || "Attachment";
      const mime = (a?.mime_type || "").toLowerCase();

      if (mime.startsWith("image/") && url){
        return `<a class="chatImgLink" href="${esc(url)}" target="_blank" rel="noopener"><img class="chatImg p-att-img" src="${esc(url)}" alt="${esc(name)}" loading="lazy" /></a>`;
      }
      if (!url) return `<span class="chatFile p-att is-missing"><span class="p-att__name">${esc(name)}</span><span class="p-att__size">Link unavailable</span></span>`;
      return `<a class="chatFile p-att" href="${esc(url)}" target="_blank" rel="noopener"><span class="p-att__name">${esc(name)}</span><span class="p-att__size">Download</span></a>`;
    }).join("");

    return `<div class="chatAtts">${items}</div>`;
  }


function chatFmt(iso){
  try { return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); } catch { return iso || ""; }
}

function chatNearBottom(){
  return (chatBody.scrollHeight - chatBody.scrollTop - chatBody.clientHeight) < 120;
}

function chatJumpLabel(){
  chatJumpBtn.textContent = chatNewCount ? (chatNewCount === 1 ? "1 new message" : `${chatNewCount} new messages`) : "Jump to newest";
}

function chatUpdateJump(){
  const near = chatNearBottom();
  if (near && chatNewCount) { chatNewCount = 0; chatJumpLabel(); }
  chatJump.classList.toggle("on", !near && chatViewLen > 0);
}

let chatPinned = true;   // the reader is at the newest message (set by scrolling, not by content growing)
chatBody.addEventListener("scroll", () => { chatPinned = chatNearBottom(); chatUpdateJump(); }, { passive: true });
chatJumpBtn.addEventListener("click", () => {
  chatNewCount = 0;
  chatJumpLabel();
  const kit = SNSkit();
  chatBody.scrollTo({ top: chatBody.scrollHeight, behavior: kit && !kit.reduce ? "smooth" : "auto" });
});

function chatRender(){
  const q = (chatSearchQ || "").trim().toLowerCase();
  const view = !q ? chatMessages : chatMessages.filter(m => (m.body || "").toLowerCase().includes(q));

  // keep the jump button usable
  const wasNear = chatNearBottom();

  // Empty the list but keep the jump button element (its click handler, label and shown state survive the render;
  // the scroll listener is bound once, above, so renders no longer add listeners)
  chatBody.textContent = "";
  chatBody.appendChild(chatJump);
  chatViewLen = view.length;
  chatJumpLabel();

  if (!view.length){
    const empty = document.createElement("div");
    empty.className = "dash-chat__empty";
    empty.textContent = q ? "No messages match that search. Clear the search box to see the whole chat." : "No messages yet. Write below to start the conversation.";
    chatBody.appendChild(empty);
    chatMessages.forEach(x => x.id && chatSeen.add(x.id));
    chatUpdateJump();
    return;
  }

  view.forEach(m => {
    const div = document.createElement("div");
    const who = m.sender_role === "client" ? "me" : "them";
    const isDeleted = !!m.deleted;

    div.className = `chatMsg ${who} ${isDeleted ? "deleted is-deleted" : ""} p-msg ${who === "me" ? "p-msg--client p-msg--mine" : "p-msg--admin"}`;
    if (chatPrimed && m.id && !chatSeen.has(m.id) && !q) div.classList.add("is-new");   // rises in (dashboard.css)

    const body = isDeleted ? "Message deleted" : (m.body || "");
    const atts = Array.isArray(m.attachments) ? m.attachments : [];

    const attHtml = atts.length ? `
      <div class="chatAtts">
        ${atts.map(a => {
          const name = esc(a.file_name || "attachment");
          const size = (typeof a.size_bytes === "number") ? `${Math.max(1, Math.round(a.size_bytes/1024))} KB` : "";
          const url = a.signed_url ? esc(a.signed_url) : "";
          const isImg = (a.mime_type || "").startsWith("image/");
          if (isImg && url) {
            return `
              <div class="chatAtt">
                <a href="${url}" target="_blank" rel="noreferrer">
                  <img class="chatImg" src="${url}" alt="${name}">
                </a>
                <div class="chatAttMeta">${name}${size ? ` · ${size}` : ""}</div>
              </div>
            `;
          }
          return `
            <div class="chatAtt">
              <div class="chatAttMeta">${name}${size ? ` · ${size}` : ""}</div>
              ${url ? `<a class="chatAttLink" href="${url}" target="_blank" rel="noreferrer">Download</a>` : `<span class="mutedSm">Link unavailable</span>`}
            </div>
          `;
        }).join("")}
      </div>
    ` : "";

    const hasText = !!String(body).trim();
    div.innerHTML = `
      <div class="p-msg__bubble">${hasText ? `<div class="chatText">${esc(body)}</div>` : ""}${isDeleted ? "" : chatAttsHTML(m)}</div>
      <div class="chatFoot p-msg__meta">
        <span class="p-msg__who">${who === "me" ? "You" : "Saku Network Solutions"}</span>
        <span>${esc(chatFmt(m.created_at))}${m.edited ? " · Edited" : ""}</span>
        <span class="chatTools p-msg__actions">
          <button class="chatMiniBtn" type="button" data-act="reply" data-id="${esc(m.id)}">Reply</button>
          ${m.sender_role === "client" && !isDeleted ? `<button class="chatMiniBtn" type="button" data-act="edit" data-id="${esc(m.id)}">Edit</button>` : ``}
          ${m.sender_role === "client" && !isDeleted ? `<button class="chatMiniBtn" type="button" data-act="delete" data-id="${esc(m.id)}">Delete</button>` : ``}
        </span>
      </div>
    `;
    chatBody.appendChild(div);
  });
  chatMessages.forEach(x => x.id && chatSeen.add(x.id));

  // Restore scroll position behavior
  if (wasNear) {
    requestAnimationFrame(() => { chatBody.scrollTop = chatBody.scrollHeight; chatUpdateJump(); });
  } else {
    chatUpdateJump();
  }

  // Pictures and videos grow after they load: stay on the newest message if the reader was there
  chatBody.querySelectorAll("img, video").forEach(el => {
    if (el.dataset.pinWatch || (el.tagName === "IMG" ? el.complete : el.readyState >= 1)) return;
    el.dataset.pinWatch = "1";
    const keep = () => { if (chatPinned) { chatBody.scrollTop = chatBody.scrollHeight; chatUpdateJump(); } };
    el.addEventListener(el.tagName === "IMG" ? "load" : "loadedmetadata", keep, { once: true });
  });
}

// Chat problems in plain words: what did not happen and what to do. A reason only replaces the sentence when
// trying again will not help (signed out, not allowed, too many tries). The technical detail goes to the console.
function chatFail(e, text){
  console.error(e);
  const m = String(e?.message || "");
  chatHint.textContent = /session has ended|not allowed|too many tries/i.test(m) ? m : text;
}

let replyToId = null;

function fmtBytes(n){
  const v = Number(n || 0);
  if (!v) return "0 B";
  const u = ["B","KB","MB","GB"];
  let i = 0, x = v;
  while (x >= 1024 && i < u.length-1){ x/=1024; i++; }
  return `${x.toFixed(i === 0 ? 0 : 1)} ${u[i]}`;
}

function renderAttachTray(){
  if (!chatPendingFiles.length){
    chatAttachTray.style.display = "none";
    chatAttachTray.innerHTML = "";
    return;
  }
  chatAttachTray.style.display = "flex";
  chatAttachTray.innerHTML = chatPendingFiles.map((a, idx) => `
    <span class="chatChip p-attach">
      <span class="chatChipName p-attach__name">${esc(a.original_name)}</span>
      <span class="p-attach__size">${esc(fmtBytes(a.size_bytes))}</span>
      <button class="chatChipX p-attach__x" type="button" data-att-x="${idx}" aria-label="Remove ${esc(a.original_name)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </span>
  `).join("");
}

chatAttachTray.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-att-x]");
  if (!b) return;
  const idx = Number(b.getAttribute("data-att-x"));
  if (!Number.isFinite(idx)) return;
  chatPendingFiles.splice(idx, 1);
  renderAttachTray();
});

chatAttachBtn.addEventListener("click", () => chatFile.click());

chatFile.addEventListener("change", async () => {
  const files = Array.from(chatFile.files || []);
  chatFile.value = "";
  if (!files.length) return;
  await chatHandleFiles(files);
});

async function chatHandleFiles(files){
  // Ensure thread exists (client-chat-history creates it if missing)
  if (!chatThreadId){
    await chatLoadHistory();
    if (!chatThreadId) throw new Error("No thread id yet.");
  }

  chatHint.textContent = "Uploading attachments…";
  chatSend.disabled = true;

  try{
    for (const f of files){
      await chatUploadOne(f);
    }
    chatHint.textContent = "";
  }catch(e){
    console.error(e);
    chatHint.textContent = await friendlyError(e, "Files could not be attached. Try again.");
  }finally{
    chatSend.disabled = false;
    renderAttachTray();
  }
}

async function chatUploadOne(file){
  const mime = (file.type || "application/octet-stream").trim();

  // 1) Ask Edge Function for a signed upload URL + token
  const j = await callFn("chat-attachment-upload-url", {
    thread_id: chatThreadId,
    file_name: file.name,
    mime_type: mime,
    size_bytes: file.size,
  });

  if (!j?.upload?.signed_upload_url || !j?.upload?.token || !j?.upload?.path || !j?.upload?.attachment_id){
    throw new Error("Upload URL generation failed.");
  }

  // 2) Upload file to the signed URL using supabase-js helper
  const bucket = j.upload.bucket || "chat-attachments";
  const path = j.upload.path;
  const token = j.upload.token;

  const up = await sb.storage
    .from(bucket)
    .uploadToSignedUrl(path, token, file, { contentType: mime });

  if (up.error) throw new Error(await friendlyError(up.error, "The file did not upload. Try again."));

  // 3) Add to pending list (will be linked to the message on send)
  chatPendingFiles.push({
    attachment_id: j.upload.attachment_id,
    storage_path: path,
    original_name: file.name,
    mime_type: mime,
    size_bytes: file.size,
  });
}

// Drag & drop (drop onto the chat card)
const chatCard = chatBody.closest(".chatWrap") || chatBody;
window.addEventListener("dragover", (e) => {
  if (!e.dataTransfer) return;
  e.preventDefault();
  chatDrop.style.display = "flex";
});
window.addEventListener("dragleave", (e) => {
  // Only hide when leaving the window
  if (e.relatedTarget == null) chatDrop.style.display = "none";
});
window.addEventListener("drop", async (e) => {
  if (!e.dataTransfer) return;
  e.preventDefault();
  chatDrop.style.display = "none";

  const files = Array.from(e.dataTransfer.files || []);
  if (!files.length) return;
  await chatHandleFiles(files);
});


chatBody.addEventListener("click", async (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) {
    // touch screens: Reply / Edit / Delete show for the tapped message only (dashboard.css)
    if (e.target.closest("a")) return;
    const msg = e.target.closest(".p-msg");
    chatBody.querySelectorAll(".p-msg.is-open").forEach(m => { if (m !== msg) m.classList.remove("is-open"); });
    if (msg) msg.classList.toggle("is-open");
    return;
  }

  const act = btn.getAttribute("data-act");
  const id = btn.getAttribute("data-id");

  if (act === "reply") {
    replyToId = id;
    const rm = chatMessages.find(x => x.id === id);
    const rText = String(rm?.body || "").replace(/\s+/g, " ").trim();
    chatHint.textContent = rText ? `Replying to: "${rText.length > 80 ? rText.slice(0, 80) + "…" : rText}". Send to post your reply.` : "Replying to a message. Send to post your reply.";
    chatInput.focus();
    return;
  }

  if (act === "edit") {
    const m = chatMessages.find(x => x.id === id);
    if (!m || m.deleted) return;

    const next = prompt("Edit your message:", m.body || "");
    if (next == null) return;

    try {
      const j = await callFn("client-chat-edit", { message_id: id, body: next });
      if (j?.message) {
        const idx = chatMessages.findIndex(x => x.id === id);
        if (idx !== -1) chatMessages[idx] = { ...chatMessages[idx], ...j.message, edited: true };
        chatRender();
      } else {
        await chatLoadHistory();
      }
    } catch (e2) {
      chatFail(e2, "The change was not saved. Try again.");
    }
    return;
  }

  if (act === "delete") {
    const kit = SNSkit();
    const ok = kit
      ? await kit.confirm({ title: "Delete this message?", body: "It stays in the conversation as \u201cMessage deleted\u201d.", yes: "Delete", no: "Keep it" })
      : confirm("Delete this message? It will show as 'Message deleted'.");
    if (!ok) return;

    try {
      const j = await callFn("client-chat-delete", { message_id: id });
      if (j?.message) {
        const idx = chatMessages.findIndex(x => x.id === id);
        if (idx !== -1) chatMessages[idx] = { ...chatMessages[idx], ...j.message, deleted: true, body: "Deleted Message" };
        chatRender();
      } else {
        await chatLoadHistory();
      }
    } catch (e2) {
      chatFail(e2, "The message was not deleted. Try again.");
    }
    return;
  }
});

// Realtime rows carry the stored (encrypted) text; the history function returns it readable.
function isSealed(t){ return typeof t === "string" && t.startsWith("enc:"); }
let chatSyncTimer = null;
// A file message is saved a moment before its file is linked: if one comes back empty, look again shortly.
function chatSyncFromServer(tries = 0){
  clearTimeout(chatSyncTimer);
  chatSyncTimer = setTimeout(async () => {
    try{
      const j = await callFn("client-chat-history", { limit: 200 });
      if (!Array.isArray(j?.messages)) return;
      const wasNear = chatNearBottom();
      const byId = new Map(j.messages.map(x => [x.id, x]));
      let addedAdmin = false;
      chatMessages = chatMessages.map(x => byId.has(x.id) ? { ...x, ...byId.get(x.id) } : x);
      for (const x of j.messages){
        if (!chatMessages.some(y => y.id === x.id)){ chatMessages.push(x); if (x.sender_role === "admin") addedAdmin = true; }
      }
      chatMessages.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
      chatRender();
      if (wasNear){
        requestAnimationFrame(() => { chatBody.scrollTop = chatBody.scrollHeight; });
        if (addedAdmin) chatMarkRead();
      } else if (addedAdmin){
        chatNewCount++;
        setUnread(true);
      }
      if (tries < 4 && chatMessages.some(x => !x.deleted && !x.deleted_at && !x.body && !(Array.isArray(x.attachments) && x.attachments.length))) chatSyncFromServer(tries + 1);
    }catch(e){ console.error(e); }
  }, tries ? 900 : 120);
}

async function chatLoadHistory(){
  chatState.textContent = "Loading…";
  try{
    const j = await callFn("client-chat-history", { limit: 200 });
    chatThreadId = j.thread_id || null;
    chatMessages = Array.isArray(j.messages) ? j.messages : [];
    chatState.textContent = "";
    chatRender();
    chatPrimed = true;   // from here on, a message that was not in this list rises in
    chatStartRealtime();
    requestAnimationFrame(() => { chatBody.scrollTop = chatBody.scrollHeight; });
    chatMarkRead();

  }catch(e){
    chatState.textContent = "Error: chat unavailable.";
    chatFail(e, "Messages could not load. Use Refresh to try again.");
  }
}

let chatSending = false;   // Enter while a send is still running must not post the message twice
async function chatSendMsg(){
  if (chatSending) return;
  const text = (chatInput.value || "").trim();
  if (!text && chatPendingFiles.length === 0) return;

  chatSending = true;
  chatSend.disabled = true;
  const sentFiles = chatPendingFiles.length > 0;
  try{
    const j = await callFn("client-chat-send", {
      body: text,
      reply_to_message_id: replyToId,
      attachment_ids: chatPendingFiles.map(f => f.attachment_id),
    });
    replyToId = null;
    chatHint.textContent = "";
    chatInput.value = "";
    chatFitInput();
    chatSendTyping(false);
    chatPendingFiles = [];
    renderAttachTray();


    if (j?.message) {
      // De-dupe in case realtime INSERT arrived first
      if (!chatMessages.some(x => x.id === j.message.id)) {
        chatMessages.push(j.message);
      }
      chatRender();
      requestAnimationFrame(() => { chatBody.scrollTop = chatBody.scrollHeight; });
      // the send reply has no file details: fetch the saved copy so the picture shows right away
      if (sentFiles) chatSyncFromServer();
    } else {
      await chatLoadHistory();
    }

  }catch(e){
    chatFail(e, "Not sent. Your message is still in the box; press Send to try again.");
  }finally{
    chatSending = false;
    chatSend.disabled = false;
  }
}

// The message box grows with what you type (up to its max-height in portal.css). Browsers with CSS
// field-sizing do it in dashboard.css; this is the fallback for the others (Firefox, older Safari).
const chatFitsByCss = !!(window.CSS && CSS.supports && CSS.supports("field-sizing", "content"));
function chatFitInput(){
  if (chatFitsByCss) return;
  const near = chatNearBottom();
  chatInput.style.height = "";
  if (chatInput.value) chatInput.style.height = Math.ceil(chatInput.scrollHeight + 3) + "px";   // + the 1.5px borders
  if (near) chatBody.scrollTop = chatBody.scrollHeight;
}
chatInput.addEventListener("input", chatFitInput);

chatBody.addEventListener("scroll", () => {
  if (chatNearBottom()){
    if (chatUnreadDot.classList.contains("new")) setUnread(false);
    chatMarkRead();
  }
});

window.addEventListener("focus", () => {
  if (chatNearBottom()) chatMarkRead();
});

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && chatNearBottom()) chatMarkRead();
});


const fineInput = window.matchMedia("(hover:hover) and (pointer:fine)");
function enterSends(){ return fineInput.matches; }
chatSend.addEventListener("click", chatSendMsg);
chatInput.addEventListener("keydown", (e) => {
  chatSendTyping(true);
  clearTimeout(chatTypingSendTimer);
  chatTypingSendTimer = setTimeout(() => chatSendTyping(false), 900);

  // Enter sends only with a real keyboard and mouse; on a phone Return adds a new line and Send sends
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && enterSends()){
    e.preventDefault();
    chatSendTyping(false);
    chatSendMsg();
  }
});


chatRefresh.addEventListener("click", chatLoadHistory);
chatSearch.addEventListener("input", () => {
  chatSearchQ = chatSearch.value || "";
  chatRender();
});

// Presence indicators (client-side: shows only if YOU are online)
// Admin-only view of client online is on the admin chat page.
function setClientOnline(on){
  chatOnlineDot.classList.toggle("on", !!on);
  chatOnlineText.textContent = on ? "Online" : "Offline";
}

// Unread indicator (client-side: "new" just for UI feedback)
function setUnread(hasNew){
  chatUnreadDot.classList.toggle("new", !!hasNew);
  chatUnreadText.textContent = hasNew ? "New message" : "No new messages";
}




function btnState(b, state){
  const kit = SNSkit();
  if (kit) kit.btn(b, state);
  else b.disabled = state === "busy";
}
// Back/Forward from Stripe: site.js puts the buttons back to idle; the page's own send flag goes with them
SNSkit()?.onRestore?.(() => { chatSending = false; });

async function startSubscribe(){
  if (subscribeBtn.disabled) return;
  showSubMsg("");
  btnState(subscribeBtn, "busy");
  try {
    const j = await callFn("create-checkout-session");
    if (!j?.url) throw new Error("Checkout did not open. Try again in a minute.");
    window.location.href = j.url;   // stays busy while the browser leaves; Back resets it (site.js pageshow)
  } catch (e) {
    console.error(e);
    showSubMsg(e?.message || String(e));
    btnState(subscribeBtn, "idle");
  }
}
async function openManage(){
  if (manageBtn.disabled) return;
  showSubMsg("");
  btnState(manageBtn, "busy");
  try {
    const j = await callFn("create-portal-session");
    if (!j?.url) throw new Error("Billing did not open. Try again in a minute.");
    window.location.href = j.url;
  } catch (e) {
    console.error(e);
    showSubMsg(e?.message || String(e));
    btnState(manageBtn, "idle");
  }
}
subscribeBtn.addEventListener("click", startSubscribe);
manageBtn.addEventListener("click", openManage);

const user = await requireUser();
if (user) {
  await loadInquiry(user.email);
  loadSmsConsent();

  try {
    await loadSubscription(user.id);
  } catch (e) {
    console.error("loadSubscription failed:", e);

    // Hard-fail UI so it doesn't sit on Loading forever
    subState.innerHTML = `<div>Error: subscription unavailable.</div>`;
    subLed("");
    elSubStatus.textContent = "Unknown";
    elPayStatus.textContent = "—";
    elPaidAmount.textContent = "—";
    elPeriodEnd.textContent = "—";
    manageBtn.style.display = "none";
  }
  // Links from /sns-subscribe-success/ (?manage=1) and /sns-subscribe-cancel/ (?subscribe=1)
  const qp = new URLSearchParams(location.search);
  if (qp.has("manage") || qp.has("subscribe")) {
    history.replaceState(null, "", location.pathname + location.hash);
    if (qp.has("manage") && subActive) openManage();
    else if (qp.has("subscribe") && subLoaded && !subActive) startSubscribe();
  }

  // Init chat
  setClientOnline(true);
  await chatLoadHistory();
}


