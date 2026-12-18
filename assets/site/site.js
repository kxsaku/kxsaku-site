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
  tag(".plate, .panel, .prices, .spec, .faq details", "rv-plate");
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
})();
