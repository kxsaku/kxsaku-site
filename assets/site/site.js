/* Saku Network Solutions: public site behaviour (Dec 2026). No dependencies.
   Everything here is progressive: without JS the pages are complete and static. */
(function () {
  "use strict";
  var doc = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(pointer: fine)").matches;
  doc.classList.add("motion");

  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var returning = doc.classList.contains("returning");

  /* ---------------- smooth wheel scrolling ---------------- */
  var lenis = null;
  if (!reduce && fine && window.Lenis) {
    lenis = new window.Lenis({ autoRaf: true, lerp: 0.09, wheelMultiplier: 1, anchors: { offset: -80 }, allowNestedScroll: true, stopInertiaOnNavigate: true });
  }

  /* ---------------- moving between pages ---------------- */
  // Browsers with cross-page view transitions do this in CSS. Others get the same glide in script.
  if (doc.classList.contains("pt")) {
    if (doc.classList.contains("pt-enter")) {
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        doc.classList.add("pt-enter-go");
        setTimeout(function () { doc.classList.remove("pt-enter", "pt-enter-go"); }, 700);
      }); });
    }
    document.addEventListener("click", function (ev) {
      var a = ev.target.closest && ev.target.closest("a[href]");
      if (!a || ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      if (a.target && a.target !== "_self") return;
      if (a.hasAttribute("download")) return;
      var url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.hash) return;   // in-page anchor
      ev.preventDefault();
      doc.classList.add("pt-leave");
      setTimeout(function () { location.href = url.href; }, 200);
    });
    window.addEventListener("pageshow", function (e) { if (e.persisted) doc.classList.remove("pt-leave", "pt-enter", "pt-enter-go"); });
  }

  /* ---------------- first view of the visit: the hero settles in ---------------- */
  requestAnimationFrame(function () { requestAnimationFrame(function () {
    $$(".hero, .page-hero").forEach(function (h) { h.classList.add("ready"); });
  }); });

  /* ---------------- reveal on entering the viewport ---------------- */
  function tag(sel, cls, stagger) {
    $$(sel).forEach(function (el) {
      el.classList.add(cls);
      if (stagger) {
        var sib = Array.prototype.indexOf.call(el.parentNode.children, el);
        el.style.setProperty("--i", sib);
      }
    });
  }
  tag(".section-head .tape, h2.tape", "rv-tape");
  tag(".port", "rv-port", true);
  tag(".price-tag", "rv-swing");
  tag(".photo", "rv-photo");
  tag(".plate, .panel, .prices, .spec, .faq details, .rack, .stats", "rv-plate");
  tag(".note", "rv-note", true);
  tag(".close", "rv-close");
  var targets = $$(".rv-tape, .rv-port, .rv-swing, .rv-photo, .rv-plate, .rv-note, .rv-close");
  // anything already on screen when the page appears is simply there: no fade-in after a page switch
  var vh0 = window.innerHeight;
  targets = targets.filter(function (t) {
    var r = (t.classList.contains("rv-tape") ? t.parentElement : t).getBoundingClientRect();
    if (r.top < vh0 * 0.94 && r.bottom > 0) { t.classList.add("in", "at-once"); return false; }
    return true;
  });
  requestAnimationFrame(function () { requestAnimationFrame(function () { $$(".at-once").forEach(function (t) { t.classList.remove("at-once"); }); }); });
  if ("IntersectionObserver" in window) {
    // clip-path hides an element from IntersectionObserver, so clipped reveals are watched through their parent
    var proxy = new Map();
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        if (targets.indexOf(e.target) !== -1) e.target.classList.add("in");
        (proxy.get(e.target) || []).forEach(function (t) { t.classList.add("in"); });
        io.unobserve(e.target);
      });
    }, { threshold: 0, rootMargin: "0px 0px -6% 0px" });
    var ioClose = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); ioClose.unobserve(e.target); } });
    }, { threshold: 0, rootMargin: "0px 0px 8% 0px" });
    targets.forEach(function (t) {
      var w = t.classList.contains("rv-tape") ? t.parentElement : t;
      if (w !== t) { var l = proxy.get(w) || []; l.push(t); proxy.set(w, l); }
      if (t.classList.contains("rv-close")) ioClose.observe(t); else io.observe(w);
    });
  } else {
    targets.forEach(function (t) { t.classList.add("in"); });
  }

  /* ---------------- the orange run ---------------- */
  var boards = $$(".board");
  var ties = $$(".tie");
  var lit = $$(".step, .job");
  var top = document.querySelector(".top");
  var heroText = document.querySelector(".hero .hero-grid > div, .page-hero .wrap");
  var bundleSvg = document.getElementById("bundle");
  // the run ends in a jack on the closing panel
  $$(".board .close").forEach(function (c) {
    var j = document.createElement("span"); j.className = "close-jack"; j.setAttribute("aria-hidden", "true");
    j.appendChild(document.createElement("i")); c.appendChild(j);
  });
  // a packet of light runs down the cable to a tie when the run reaches it
  function packet(run, toY, done) {
    if (reduce || !run) { done(); return; }
    var from = Math.max(0, toY - 520), dist = toY - from;
    var p = document.createElement("span"); p.className = "pkt"; run.appendChild(p);
    var dur = Math.max(260, dist / 0.75); // ~750 px/s
    var a = p.animate([{ transform: "translateY(" + (from - 40) + "px)", opacity: 0 }, { opacity: 1, offset: 0.15 },
                       { transform: "translateY(" + (toY - 30) + "px)", opacity: 1 }], { duration: dur, easing: "cubic-bezier(.3,0,.2,1)" });
    a.onfinish = function () { p.remove(); done(); };
  }
  var ticking = false;
  function update() {
    ticking = false;
    var vh = window.innerHeight, line = vh * 0.62, y = window.scrollY;
    var maxY = doc.scrollHeight - vh, remain = Math.max(0, maxY - y);
    // over the last screen of scrolling the reading line slides to the bottom, so the run always completes
    if (remain < vh) line = line + (vh - line) * (1 - remain / vh) + 40;
    boards.forEach(function (b) {
      var run = b.querySelector(".run"); if (!run) return;
      var close = b.querySelector(".close");
      if (close) {
        var br = b.getBoundingClientRect(), cr = close.getBoundingClientRect();
        b.style.setProperty("--run-bottom", Math.max(0, br.bottom - (cr.top + cr.height / 2) - 3).toFixed(0) + "px");
      }
      var r = run.getBoundingClientRect();
      var done = Math.max(0, Math.min(1, (line - r.top) / Math.max(1, r.height)));
      done = Math.max(done, b._doneMax || 0); b._doneMax = done;  // a pulled run stays pulled
      b.style.setProperty("--done", Math.max(done, 0.03).toFixed(4));
      if (close && done > 0.995 && !close.classList.contains("linked")) close.classList.add("linked");
    });
    ties.forEach(function (t) {
      var reached = t.getBoundingClientRect().top < line;
      if (reached && !t._reached) {
        t._reached = true;
        var run = t.closest(".board") && t.closest(".board").querySelector(".run");
        var toY = run ? t.getBoundingClientRect().top - run.getBoundingClientRect().top + 12 : 0;
        packet(run, toY, function () { if (t._reached) { t.classList.add("is-done", "blink"); } });
      }
    });
    lit.forEach(function (s) { s.classList.toggle("lit", s.getBoundingClientRect().top < line + 40); });
    if (top) top.classList.toggle("scrolled", y > 12);
    if (!reduce && y < vh * 1.2) {
      if (bundleSvg) bundleSvg.style.transform = "translate3d(0," + (y * -0.12).toFixed(1) + "px,0)";
      if (heroText) heroText.style.transform = "translate3d(0," + (y * 0.06).toFixed(1) + "px,0)";
    }
    if (window.__snsLink) window.__snsLink();
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  update();

  /* ================= display spaces ================= */
  var SVGNS = "http://www.w3.org/2000/svg";
  function el(tag, attrs, parent) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  // run a frame loop only while the element is on screen
  function liveWhileVisible(node, frame) {
    if (reduce) { frame(performance.now(), true); return; }
    var on = false, raf = 0;
    function tick(ts) { if (!on) return; frame(ts); raf = requestAnimationFrame(tick); }
    new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting && !on) { on = true; raf = requestAnimationFrame(tick); }
        else if (!e.isIntersecting && on) { on = false; cancelAnimationFrame(raf); }
      });
    }, { rootMargin: "80px 0px" }).observe(node);
  }
  function onEnter(node, cb, margin) {
    new IntersectionObserver(function (es, o) {
      es.forEach(function (e) { if (e.isIntersecting) { o.disconnect(); cb(); } });
    }, { rootMargin: margin || "0px 0px -10% 0px" }).observe(node);
  }

  // numbers count up once
  $$(".count").forEach(function (c) {
    var to = +c.getAttribute("data-to"), pre = c.getAttribute("data-prefix") || "";
    if (reduce || to < 2) return;
    c.textContent = pre + "0";
    onEnter(c, function () {
      var t0 = performance.now(), D = 1300;
      (function f(ts) {
        var x = Math.min(1, (ts - t0) / D), e = 1 - Math.pow(1 - x, 4);
        c.textContent = pre + Math.round(to * e);
        if (x < 1) requestAnimationFrame(f);
      })(t0);
    });
  });

  // assessment: a sweep across the floor plan finds the devices
  $$("svg.scan").forEach(function (sv) {
    var g = sv.querySelector(".devs"), sweep = sv.querySelector(".sweep"), out = sv.parentNode.querySelector(".found");
    var spots = [[40,40],[95,60],[60,75],[200,40],[230,62],[285,35],[280,70],[45,120],[100,150],[70,170],[150,165],[215,120],[260,150],[290,170]];
    var dots = spots.map(function (p) {
      var ring = el("circle", { class: "ring", cx: p[0], cy: p[1], r: 3, opacity: 0 }, g);
      var dot = el("circle", { cx: p[0], cy: p[1], r: 3, opacity: 0.12 }, g);
      var a = (Math.atan2(p[1] - 100, p[0] - 160) * 180 / Math.PI + 90 + 360) % 360;
      return { dot: dot, ring: ring, a: a, lit: -1e9 };
    });
    var last = null, ang = 0, found = 0;
    liveWhileVisible(sv, function (ts, still) {
      if (still) { dots.forEach(function (d) { d.dot.setAttribute("opacity", 1); }); out.textContent = dots.length; return; }
      var dt = last === null ? 16 : Math.min(50, ts - last); last = ts;
      var prev = ang; ang = (ang + dt * 0.075) % 360;
      if (ang < prev) found = 0;
      sweep.setAttribute("transform", "rotate(" + ang.toFixed(2) + " 160 100)");
      dots.forEach(function (d) {
        var passed = prev <= ang ? (d.a > prev && d.a <= ang) : (d.a > prev || d.a <= ang);
        if (passed) { d.lit = ts; found++; }
        var age = (ts - d.lit) / 1000;
        d.dot.setAttribute("opacity", Math.max(0.14, 1 - age / 4.2).toFixed(3));
        var rp = Math.min(1, age / 0.9);
        d.ring.setAttribute("r", (3 + rp * 11).toFixed(1));
        d.ring.setAttribute("opacity", (age < 0.9 ? (1 - rp) * 0.8 : 0).toFixed(3));
      });
      out.textContent = found;
    });
  });

  // Wi-Fi: a live signal, ragged before the tuning and steady after
  $$("svg.wave").forEach(function (sv) {
    var b = sv.querySelector(".before"), a = sv.querySelector(".after");
    function n(x, t) { return Math.sin(x * 0.11 + t * 2.1) * 9 + Math.sin(x * 0.27 - t * 3.3) * 6 + Math.sin(x * 0.05 + t * 0.7) * 12; }
    liveWhileVisible(sv, function (ts) {
      var t = ts / 1000, db = "", da = "";
      for (var x = 6; x <= 158; x += 3) {
        var drop = Math.sin(x * 0.09 - t * 1.6) > 0.86 ? 64 : 0;
        var y = Math.min(178, 96 + n(x, t) + drop);
        db += (x === 6 ? "M" : "L") + x + " " + y.toFixed(1);
      }
      for (var x2 = 162; x2 <= 314; x2 += 3) {
        var y2 = 58 + Math.sin(x2 * 0.08 - t * 1.4) * 2.2 + Math.sin(x2 * 0.21 + t * 2) * 1.2;
        da += (x2 === 162 ? "M" : "L") + x2 + " " + y2.toFixed(1);
      }
      b.setAttribute("d", db); a.setAttribute("d", da);
    });
  });

  // support: a status strip, one bar per check, always filling
  $$(".uptime").forEach(function (u) {
    for (var i = 0; i < 30; i++) { var bar = document.createElement("i"); if (i === 9 || i === 22) bar.className = "chg"; u.appendChild(bar); }
    if (reduce) return;
    var next = 0;
    liveWhileVisible(u, function (ts) {
      if (ts < next) return;
      next = ts + 1300;
      u.removeChild(u.firstChild);
      var nb = document.createElement("i"); nb.className = "new" + (Math.random() < 0.08 ? " chg" : "");
      u.appendChild(nb);
    });
  });

  // segmentation: every device's traffic goes to its own lane
  $$("svg.topo").forEach(function (sv) {
    var L = sv.querySelector(".links"), N = sv.querySelector(".nodes"), P = sv.querySelector(".pkts");
    var devs = ["Staff laptops", "Phones", "Printers", "Cameras", "Guests"];
    var lanes = [{ t: "Staff network", c: "#1f5bd0" }, { t: "Camera network", c: "#c4910d" }, { t: "Guest Wi-Fi", s: "internet only", c: "#2c8a4c" }];
    var route = [0, 0, 0, 1, 2];
    var ins = [], outs = [], sw, leds;
    var narrow = sv.parentNode.clientWidth < 600;
    function box(g, x, y, w, h, label, sub, color) {
      var r = el("rect", { x: x, y: y, width: w, height: h, rx: 4 }, g);
      if (color) {
        r.setAttribute("style", "stroke:" + color);
        el("rect", { x: x, y: y, width: 6, height: h, rx: 2, style: "fill:" + color + ";stroke:none" }, g);
      }
      el("text", { x: x + (color ? 16 : 12), y: sub ? y + h / 2 - 8 : y + h / 2 + 1 }, g).textContent = label;
      if (sub) { var st = el("text", { x: x + 16, y: y + h / 2 + 11 }, g); st.textContent = sub; st.setAttribute("style", "font-size:13px;fill:#3d3326"); }
    }
    function switchBox(x, y, w) {
      sw = el("g", { class: "switch" }, N);
      el("rect", { class: "body", x: x, y: y, width: w, height: 80, rx: 5 }, sw);
      el("text", { x: x + 18, y: y + 28 }, sw).textContent = "Switch + firewall";
      for (var k = 0; k < 8; k++) el("rect", { class: "led", x: x + 20 + k * 16, y: y + 50, width: 9, height: 6, rx: 1, opacity: 0.35 }, sw);
      leds = $$(".led", sw);
    }
    if (!narrow) {
      sv.setAttribute("viewBox", "0 0 900 380");
      devs.forEach(function (d, i) {
        var y = 40 + i * 75; box(el("g", { class: "node" }, N), 10, y - 21, 170, 42, d);
        ins.push(el("path", { d: "M180 " + y + " C280 " + y + " 290 " + (172 + i * 9) + " 372 " + (172 + i * 9) }, L));
      });
      switchBox(372, 150, 158);
      lanes.forEach(function (ln, j) {
        var y = 80 + j * 110; box(el("g", { class: "node lane" }, N), 700, y - 26, 190, 52, ln.t, ln.s, ln.c);
        outs.push(el("path", { d: "M530 " + (170 + j * 20) + " C620 " + (170 + j * 20) + " 610 " + y + " 700 " + y }, L));
      });
    } else {
      // phones: top to bottom, devices above the switch and lanes below it
      sv.setAttribute("viewBox", "0 0 360 600");
      sv.style.minWidth = "0";
      devs.forEach(function (d, i) {
        var col = i < 3 ? i : i - 3, row = i < 3 ? 0 : 1;
        var w = 112, x = row === 0 ? 4 + col * 120 : 64 + col * 120, y = 8 + row * 58;
        box(el("g", { class: "node" }, N), x, y, w, 42, d);
        var sx = 120 + i * 30;
        ins.push(el("path", { d: "M" + (x + w / 2) + " " + (y + 42) + " C" + (x + w / 2) + " " + (y + 150) + " " + sx + " " + 150 + " " + sx + " 250" }, L));
      });
      switchBox(100, 250, 160);
      lanes.forEach(function (ln, j) {
        var x = 4 + j * 120, y = 480; box(el("g", { class: "node lane" }, N), x, y, 112, 60, ln.t.replace(" network", ""), ln.s, ln.c);
        var sx = 150 + j * 30;
        outs.push(el("path", { d: "M" + sx + " 330 C" + sx + " 410 " + (x + 56) + " 400 " + (x + 56) + " " + y }, L));
      });
      sv.querySelectorAll(".node text").forEach(function (t) { if (!t.getAttribute("style")) t.setAttribute("style", "font-size:14px"); });
    }
    $$("path", L).forEach(function (p, i) { p.style.setProperty("--len", Math.ceil(p.getTotalLength())); p.style.setProperty("--i", i); });
    onEnter(sv, function () { sv.classList.add("drawn"); }, "0px 0px -15% 0px");
    if (reduce) return;
    var live = [], nextSpawn = 0, start = null;
    liveWhileVisible(sv, function (ts) {
      if (start === null) start = ts + 1400;            // let the lines draw first
      if (ts > start && ts > nextSpawn && live.length < 14) {
        var i = Math.floor(Math.random() * devs.length), j = route[i];
        var c = el("circle", { r: 4.5, fill: lanes[j].c }, P);
        live.push({ c: c, a: ins[i], b: outs[j], la: ins[i].getTotalLength(), lb: outs[j].getTotalLength(), t0: ts, led: leds[(i * 3 + j) % 8] });
        nextSpawn = ts + 260 + Math.random() * 260;
      }
      live = live.filter(function (k) {
        var d = (ts - k.t0) * 0.24, pt;           // ~240 units per second
        if (d < k.la) pt = k.a.getPointAtLength(d);
        else if (d < k.la + 60) { pt = null; k.c.setAttribute("opacity", 0); k.led.setAttribute("opacity", 1); k.ledOff = ts + 160; }
        else if (d < k.la + 60 + k.lb) { pt = k.b.getPointAtLength(d - k.la - 60); k.c.setAttribute("opacity", 1); }
        else { k.c.remove(); return false; }
        if (pt) { k.c.setAttribute("cx", pt.x.toFixed(1)); k.c.setAttribute("cy", pt.y.toFixed(1)); }
        return true;
      });
      leds.forEach(function (l) { if (+l.getAttribute("opacity") > 0.35) l.setAttribute("opacity", Math.max(0.35, +l.getAttribute("opacity") - 0.06).toFixed(2)); });
    });
  });

  // services list: point at a service, the panel beside it shows it
  $$(".svc").forEach(function (svc) {
    svc.classList.add("js-svc");
    var stage = svc.querySelector(".svc-stage"), btns = $$(".svc-item", svc), clones = [];
    btns.forEach(function (b, i) {
      var c = b.nextElementSibling.cloneNode(true); c.removeAttribute("id"); c.removeAttribute("role"); c.removeAttribute("aria-labelledby");
      var h = document.createElement("h3"); h.textContent = b.textContent; c.insertBefore(h, c.firstChild);
      stage.appendChild(c); clones.push(c);
    });
    stage.removeAttribute("aria-hidden");
    var wide = window.matchMedia("(min-width: 901px)");
    function show(i) {
      btns.forEach(function (b, k) { b.setAttribute("aria-expanded", k === i ? "true" : "false"); });
      clones.forEach(function (c, k) { c.classList.toggle("on", k === i); });
      // the glow drifts toward the service you are on
      stage.style.setProperty("--gx", (i % 3) * 18 - 18 + "%"); stage.style.setProperty("--gy", Math.floor(i / 3) * 20 - 10 + "%");
    }
    btns.forEach(function (b, i) {
      b.addEventListener("click", function () {
        if (!wide.matches && b.getAttribute("aria-expanded") === "true") { b.setAttribute("aria-expanded", "false"); return; }
        show(i);
      });
      b.addEventListener("pointerenter", function (e) { if (wide.matches && e.pointerType === "mouse") show(i); });
      b.addEventListener("focus", function () { if (wide.matches) show(i); });
    });
    show(0);
  });

  // statement that fills in word by word as it is read
  var fills = $$(".fill-text");
  fills.forEach(function (f) {
    var words = f.textContent.trim().split(/\s+/);
    f.textContent = "";
    words.forEach(function (w, i) {
      var s = document.createElement("span"); s.className = "fw"; s.textContent = w;
      f.appendChild(s); if (i < words.length - 1) f.appendChild(document.createTextNode(" "));
    });
  });
  function fillUpdate() {
    var vh = window.innerHeight;
    fills.forEach(function (f) {
      var r = f.getBoundingClientRect();
      var p = Math.max(0, Math.min(1, (vh * 0.85 - r.top) / (vh * 0.45)));
      var ws = f.children, n = Math.round(p * ws.length);
      for (var i = 0; i < ws.length; i++) ws[i].classList.toggle("on", i < n);
    });
  }
  if (fills.length) { window.addEventListener("scroll", function () { requestAnimationFrame(fillUpdate); }, { passive: true }); fillUpdate(); }

  // the name at the foot of the page rises into place
  $$(".wordmark").forEach(function (w) { onEnter(w, function () { w.classList.add("in"); }, "0px 0px 0px 0px"); });

  /* ---------------- home: the bundle dresses itself, and its orange cable becomes the run ---------------- */
  var svg = bundleSvg;
  if (!svg) return;
  var NS = "http://www.w3.org/2000/svg";
  var cables = [
    { c: "#1f5bd0", d: "#163f93", h: "#5b8be6" },
    { c: "#1f5bd0", d: "#163f93", h: "#5b8be6" },
    { c: "#f1bf2a", d: "#b88a0c", h: "#f8d76e" },
    { c: "#e46c17", d: "#a94a0a", h: "#f5944d" },
    { c: "#2c8a4c", d: "#1c5e32", h: "#55ad72" },
    { c: "#fbfaf6", d: "#9a8f7e", h: "#ffffff" }
  ];
  var ORANGE = 3;
  var Y = [-300, 70, 150, 230, 310, 390, 470, 900];
  function dressed(i) {
    var mid = (cables.length - 1) / 2, k = i - mid;
    var pts = [
      [200 + k * 60, Y[0]], [200 + k * 26, Y[1]], [200 + k * 9.5, Y[2]], [200 + k * 9.5, Y[3]],
      [200 + k * 9.5, Y[4]], [200 + k * 9.5, Y[5]], [200 + k * 18, Y[6]], [200 + k * 70, Y[7]]
    ];
    if (i === ORANGE) { pts[6] = [205, 470]; pts[7] = [205, 560]; }
    return pts;
  }
  var mess = [
    [[60, -300], [300, 90], [90, 150], [330, 260], [120, 300], [260, 420], [70, 470], [300, 900]],
    [[340, -300], [80, 60], [310, 190], [140, 210], [350, 330], [60, 360], [250, 500], [130, 900]],
    [[150, -300], [360, 120], [40, 180], [260, 300], [30, 330], [340, 380], [160, 520], [230, 900]],
    [[260, -300], [20, 110], [280, 120], [60, 280], [300, 280], [110, 430], [350, 450], [205, 560]],
    [[110, -300], [250, 40], [360, 230], [30, 250], [200, 380], [370, 420], [40, 500], [260, 900]],
    [[300, -300], [140, 140], [20, 230], [370, 270], [90, 400], [240, 330], [310, 520], [90, 900]]
  ];
  function path(p) {
    var s = "M" + p[0][0].toFixed(1) + " " + p[0][1].toFixed(1);
    for (var i = 0; i < p.length - 1; i++) {
      var p0 = p[i - 1] || p[i], p1 = p[i], p2 = p[i + 1], p3 = p[i + 2] || p2;
      s += " C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + " " + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) +
           " " + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + " " + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) +
           " " + p2[0].toFixed(1) + " " + p2[1].toFixed(1);
    }
    return s;
  }
  var layer = svg.querySelector(".cables");
  var els = cables.map(function (cab, ci) {
    var g = document.createElementNS(NS, "g");
    var a = document.createElementNS(NS, "path"); a.setAttribute("stroke", cab.d); a.setAttribute("stroke-width", "9");
    var b = document.createElementNS(NS, "path"); b.setAttribute("stroke", cab.c); b.setAttribute("stroke-width", "6.5");
    // same three-tone texture as the run: dark jacket edge, colour, a soft centre highlight
    var h = document.createElementNS(NS, "path"); h.setAttribute("stroke", cab.h); h.setAttribute("stroke-width", "1.3");
    g.appendChild(a); g.appendChild(b); g.appendChild(h);
    // the orange cable carries on down the page, so it never fades into the floor with the others
    if (ci === ORANGE) layer.parentNode.insertBefore(g, layer.nextSibling); else layer.appendChild(g);
    return [a, b, h];
  });
  var dressing = svg.querySelector(".dressing");
  var hero = svg.closest(".hero");
  var board = svg.closest(".board");
  var link = hero && hero.querySelector(".hero-link");
  var linkPaths = link ? $$("path", link) : [];
  if (linkPaths.length === 3) {
    linkPaths[0].setAttribute("stroke", "#a94a0a");
    linkPaths[1].setAttribute("stroke", "#e46c17");
    linkPaths[2].setAttribute("stroke", "#f5944d");
  }
  var state = { t: reduce ? 1 : 0, target: 0, end: null,
    pos: cables.map(function () { return 0; }), vel: cables.map(function () { return 0; }),
    k: cables.map(function (c, i) { return 0.035 + i * 0.009; }) };  // each cable answers a little later than the last

  // the orange cable leaves the bundle and drops into the run at the bottom of the hero
  function drawLink() {
    if (!link || !state.end || !board) return;
    var run = board.querySelector(".run"); if (!run) return;
    var hb = hero.getBoundingClientRect();
    var ctm = svg.getScreenCTM(); if (!ctm) return;
    var pt = svg.createSVGPoint(); pt.x = state.end[0]; pt.y = state.end[1];
    var e = pt.matrixTransform(ctm);
    var ex = e.x - hb.left, ey = e.y - hb.top;
    var rr = run.getBoundingClientRect();
    var rx = rr.left + rr.width / 2 - hb.left, ry = hb.height - 70;
    // dressed like a real cable run: drop, a rounded bend, level along the board, a rounded bend, then straight down
    var f = function (n) { return n.toFixed(1); };
    var R = Math.max(14, Math.min(70, (hb.height - 50 - ey) / 2)), K = 0.552 * R;
    var y1 = ey + R, yv = ey + 2 * R, yEnd = yv + 1;  // butts onto the top of the run: no overlap, no doubled edge
    var d = "M" + f(ex) + " " + f(ey) +
        " C" + f(ex) + " " + f(ey + K) + " " + f(ex - R + K) + " " + f(y1) + " " + f(ex - R) + " " + f(y1) +
        " L" + f(rx + R) + " " + f(y1) +
        " C" + f(rx + R - K) + " " + f(y1) + " " + f(rx) + " " + f(yv - K) + " " + f(rx) + " " + f(yv) +
        " L" + f(rx) + " " + f(yEnd);
    // the hero cable, the run and the jack are one cable: same width and the same three-tone texture
    var cw = Math.max(7, Math.min(13, 9 * ctm.a));
    board.style.setProperty("--cw", cw.toFixed(1) + "px");
    linkPaths[0].setAttribute("d", d); linkPaths[0].setAttribute("stroke-width", cw.toFixed(2));
    linkPaths[1].setAttribute("d", d); linkPaths[1].setAttribute("stroke-width", (cw * 0.76).toFixed(2));
    linkPaths[2].setAttribute("d", d); linkPaths[2].setAttribute("stroke-width", (cw * 0.14).toFixed(2));
    var op = Math.max(0, (state.t - 0.55) / 0.45);
    link.style.opacity = op.toFixed(3);
    // the run on the board starts where this cable joins it
    var bTop = board.getBoundingClientRect().top;
    board.style.setProperty("--run-top", (hb.top - bTop + yv).toFixed(2) + "px");  // starts exactly where the hero cable ends
  }
  window.__snsLink = drawLink;

  function draw() {
    var t = state.t;
    cables.forEach(function (cab, i) {
      var D = dressed(i), M = mess[i], P = [];
      for (var j = 0; j < D.length; j++) {
        // loose ends sway with the pointer; the strapped middle stays put
        var looseness = (j <= 1 || j >= 6) ? (j === 0 || j === 7 ? 1 : 0.55) : 0.06;
        var sx = state.pos[i] * looseness * t;
        P.push([M[j][0] + (D[j][0] - M[j][0]) * t + sx, M[j][1] + (D[j][1] - M[j][1]) * t]);
      }
      if (i === ORANGE) state.end = P[P.length - 1];
      var d = path(P);
      els[i][0].setAttribute("d", d); els[i][1].setAttribute("d", d); els[i][2].setAttribute("d", d);
    });
    dressing.style.opacity = Math.max(0, (t - 0.72) / 0.28).toFixed(3);
    if (t > 0.8) dressing.classList.add("on");
    drawLink();
  }
  function ease(x) { return x === 1 ? 1 : 1 - Math.pow(2, -10 * x); }

  var running = false;
  function loop() {
    var energy = 0;
    for (var i = 0; i < cables.length; i++) {
      var a = state.k[i] * (state.target - state.pos[i]) - 2 * Math.sqrt(state.k[i]) * state.vel[i];  // critically damped: settles, never bounces
      state.vel[i] += a; state.pos[i] += state.vel[i];
      energy += Math.abs(state.vel[i]) + Math.abs(state.target - state.pos[i]);
    }
    var moving = energy > 0.3;
    draw();
    if (moving) requestAnimationFrame(loop); else running = false;
  }
  function kick() { if (!running) { running = true; requestAnimationFrame(loop); } }

  if (reduce || returning) { state.t = 1; draw(); }
  if (!reduce) {
    if (!returning) draw();
    var start = null, DUR = 1700, DELAY = 250;
    if (!returning) (function frame(ts) {
      if (start === null) start = ts;
      var x = Math.max(0, Math.min(1, (ts - start - DELAY) / DUR));
      state.t = ease(x); draw();
      if (x < 1) requestAnimationFrame(frame);
    })(performance.now());
    if (fine && hero) {
      hero.addEventListener("pointermove", function (ev) {
        var r = svg.getBoundingClientRect();
        var cx = r.left + r.width / 2;
        state.target = Math.max(-1, Math.min(1, (ev.clientX - cx) / (window.innerWidth / 2))) * 60;
        kick();
      });
      hero.addEventListener("pointerleave", function () { state.target = 0; kick(); });
    }
  }
  window.addEventListener("resize", drawLink);

  /* ---------------- before / after: the same cables, tangled and dressed ---------------- */
  $$("[data-compare]").forEach(function (box) {
    function render(layer, t) {
      var sv = el("svg", { viewBox: "-200 40 800 400", preserveAspectRatio: "xMidYMid slice", "aria-hidden": "true" });
      var gAll = el("g", {}, sv);
      cables.forEach(function (cab, i) {
        var D = dressed(i), M = mess[i], pts = [];
        for (var j = 0; j < D.length; j++) pts.push([M[j][0] + (D[j][0] - M[j][0]) * t, M[j][1] + (D[j][1] - M[j][1]) * t]);
        var d = path(pts);
        el("path", { d: d, stroke: cab.d, "stroke-width": 9, fill: "none", "stroke-linecap": "round" }, gAll);
        el("path", { d: d, stroke: cab.c, "stroke-width": 6.5, fill: "none", "stroke-linecap": "round" }, gAll);
        el("path", { d: d, stroke: cab.h, "stroke-width": 1.3, fill: "none" }, gAll);
      });
      if (t === 1 && dressing) { var dc = dressing.cloneNode(true); dc.style.opacity = 1; dc.classList.add("on"); sv.appendChild(dc); }
      layer.insertBefore(sv, layer.firstChild);
    }
    render(box.querySelector(".cmp-before"), 0);
    render(box.querySelector(".cmp-after"), 1);
    var range = box.querySelector(".cmp-range"), touched = false;
    function set(v) { box.style.setProperty("--x", v + "%"); }
    range.addEventListener("input", function () { touched = true; set(range.value); });
    if (reduce) return;
    onEnter(box, function () {               // one gentle sweep to show it moves
      var t0 = performance.now(), D = 2600;
      (function f(ts) {
        if (touched) return;
        var x = Math.min(1, (ts - t0) / D);
        var v = 50 + Math.sin(x * Math.PI * 2) * 22 * (1 - x * 0.2);
        set(v.toFixed(2)); range.value = v;
        if (x < 1) requestAnimationFrame(f); else { set(50); range.value = 50; }
      })(t0);
    }, "0px 0px -25% 0px");
  });
})();
