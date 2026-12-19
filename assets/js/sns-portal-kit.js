/* Portal component kit (/sns-portal-kit/): the live examples in "Feedback and motion".
   Review page only. Uses the toolkit in site.js (window.SNS) inside handlers, so it loads before site.js. */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var on = function (id, fn) { var el = $(id); if (el) el.addEventListener("click", fn); };

  // buttons: busy -> done -> idle, busy -> idle (a small text button and a priority button), done on a text button
  on("kitSave", async function (e) {
    var b = e.currentTarget; if (!window.SNS || b.disabled) return;
    SNS.btn(b, "busy"); await wait(1200); SNS.btn(b, "done", "Saved", 1800);
  });
  ["kitWork", "kitFlag"].forEach(function (id) {
    on(id, async function (e) {
      var b = e.currentTarget; if (!window.SNS || b.disabled) return;
      SNS.btn(b, "busy"); await wait(900); SNS.btn(b, "idle");
    });
  });
  on("kitCopy", function (e) { if (window.SNS && !e.currentTarget.disabled) SNS.btn(e.currentTarget, "done", "Copied", 1800); });

  // LED: off -> on links up (amber, then green); on -> off
  on("kitLink", function (e) {
    var led = $("kitLed"), word = $("kitLedWord"), b = e.currentTarget;
    if (!window.SNS || !led) return;
    var lit = led.getAttribute("data-led") === "on";
    SNS.led(led, lit ? "" : "on");
    word.textContent = lit ? "Off" : "Linked";
    b.textContent = lit ? "Turn on" : "Turn off";
  });

  // a changed row flashes green once and its chip blinks amber; Delete fades the row, the rest glide up
  var rowsEl = $("kitRows");
  var seed = [
    { id: "1", wo: "WO-000001", st: "Working", chip: "p-chip--progress", who: "Jordan Lee" },
    { id: "2", wo: "WO-000002", st: "Assigned", chip: "p-chip--info", who: "Sam Ortega" },
    { id: "3", wo: "WO-000003", st: "Assigned", chip: "p-chip--info", who: "Riley Chen" },
    { id: "4", wo: "WO-000004", st: "Completed", chip: "p-chip--ok", who: "Ana Park" }
  ];
  var rows = [];
  function esc(t) { return String(t).replace(/[&<>"']/g, function (m) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[m]; }); }
  function render() {
    if (!rowsEl) return;
    rowsEl.innerHTML = rows.map(function (r) {
      return '<tr data-rowid="' + esc(r.id) + '"><td data-label="Work order"><span class="p-code">' + esc(r.wo) + '</span></td>' +
        '<td data-label="Status"><span class="p-chip ' + esc(r.chip) + '">' + esc(r.st) + '</span></td>' +
        '<td data-label="Contact">' + esc(r.who) + '</td>' +
        '<td class="p-actions"><button class="p-btn p-btn--sm p-btn--danger-quiet" type="button" data-kit-del="' + esc(r.id) + '">Delete</button></td></tr>';
    }).join("");
  }
  function reset() { rows = seed.map(function (r) { return Object.assign({}, r); }); render(); }
  reset();
  on("kitRowsReset", reset);
  on("kitSet", function () {
    var r = rows.find(function (x) { return x.id === "2"; }); if (!r) return;
    r.st = "Completed"; r.chip = "p-chip--ok"; render();
    var tr = rowsEl.querySelector('tr[data-rowid="2"]');
    if (window.SNS && tr) { SNS.replay(tr, "is-flash"); SNS.replay(tr.querySelector(".p-chip"), "is-set"); }
  });
  if (rowsEl) rowsEl.addEventListener("click", async function (e) {
    var b = e.target.closest("[data-kit-del]"); if (!b) return;
    var id = b.getAttribute("data-kit-del"), r = rows.find(function (x) { return x.id === id; });
    var ok = window.SNS ? await SNS.confirm({ title: "Delete 1 inquiry?", body: (r ? r.wo + " from " + r.who + ". " : "") + "This is only the example table.", yes: "Delete 1 inquiry", no: "Keep it" }) : confirm("Delete this row?");
    if (!ok) return;
    var tr = rowsEl.querySelector('tr[data-rowid="' + id + '"]');
    if (tr) tr.classList.add("is-leaving");
    await wait(window.SNS && !SNS.reduce ? 140 : 0);
    rows = rows.filter(function (x) { return x.id !== id; });
    if (window.SNS) SNS.flip(rowsEl, render); else render();
  });

  // code slots: the same drawing as the inquiry's phone check (six slots over one real input)
  var otp = $("kitOtp"), slotsBox = otp && otp.closest(".otp-slots"), slots = slotsBox ? [].slice.call(slotsBox.querySelectorAll("i")) : [];
  function paint() {
    var v = (otp.value || "").replace(/\D/g, "").slice(0, 6);
    if (otp.value !== v) otp.value = v;
    slotsBox.classList.remove("is-ok", "is-bad");
    slots.forEach(function (s, i) {
      s.classList.toggle("is-filled", i < v.length);
      s.classList.toggle("is-next", i === v.length);
      if (s.textContent !== (v[i] || "")) {
        s.textContent = "";
        if (v[i]) { var d = document.createElement("span"); d.textContent = v[i]; s.appendChild(d); }
      }
    });
    if (v.length === 6) slotsBox.classList.add(v === "123456" ? "is-ok" : "is-bad");
  }
  if (otp && slotsBox) { otp.addEventListener("input", paint); paint(); }

  // the styled confirm (plain, and one that asks for a word first)
  var out = $("kitConfirmOut");
  on("kitConfirm", async function () {
    if (!window.SNS) return;
    var v = await SNS.confirm({ title: "Delete this inquiry?", body: "This cannot be undone.", yes: "Delete inquiry", no: "Keep it" });
    if (out) out.textContent = v ? "You chose Delete inquiry." : "You kept it.";
  });
  on("kitConfirmType", async function () {
    if (!window.SNS) return;
    var v = await SNS.confirm({ title: "Reset all work order numbers?", body: "Every inquiry gets a new work order number. This cannot be undone.", yes: "Reset numbers", no: "Cancel", typeText: "RESET" });
    if (out) out.textContent = v ? "You typed RESET and chose Reset numbers." : "Nothing was reset.";
  });
})();
