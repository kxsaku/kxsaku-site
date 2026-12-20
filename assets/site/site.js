/* Saku Network Solutions: public site behaviour (Dec 2026). No dependencies.
   Everything here is progressive: without JS the pages are complete and static. */
(function () {
  "use strict";
  var doc = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(pointer: fine)").matches;
  var coarse = window.matchMedia("(pointer: coarse)").matches;
  // portal and admin pages (html.p-portal) only take the ground: no reveals, run, smooth scroll or page glide
  var portal = doc.classList.contains("p-portal");
  if (!portal) doc.classList.add("motion");

  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  // a colour token from site.css, for SVG attributes drawn here (attributes cannot take var())
  function tok(name) { return getComputedStyle(doc).getPropertyValue(name).trim(); }

  var returning = doc.classList.contains("returning");

  /* ---------------- portal toolkit (window.SNS): small helpers the portal page scripts call ----------------
     Defined first, before the ground, so a WebGL problem can never take it away. Page scripts must still work without it:
     classic page scripts call `window.SNS && SNS.x()` inside handlers; module scripts run after this file. */
  if (portal) (function () {
    var SNS = window.SNS = window.SNS || {};
    SNS.reduce = reduce;
    document.addEventListener("touchstart", function () {}, { passive: true });   // iOS applies :active only with a touch listener

    // the header shadow deepens once the page scrolls (as .top.scrolled does on the public pages)
    var bar = document.querySelector(".p-top, header.top");
    if (bar) {
      var barOn = false, barRaf = 0;
      var barCheck = function () { barRaf = 0; var s = (window.scrollY || 0) > 12; if (s !== barOn) { barOn = s; bar.classList.toggle("scrolled", s); } };
      window.addEventListener("scroll", function () { if (!barRaf) barRaf = requestAnimationFrame(barCheck); }, { passive: true });
      barCheck();
    }

    // replay a one-shot CSS animation class (row flash, chip set, crossfade, badge pop)
    SNS.replay = function (el, cls) {
      if (!el || !cls) return;
      el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    };

    // a status LED (<i class="p-led">): "on" (links up amber -> green when it turns on), "warn", or "" (off)
    SNS.led = function (el, state) {
      if (!el) return;
      state = state === "on" || state === "warn" ? state : "";
      var was = el.getAttribute("data-led") || "";
      el.setAttribute("data-led", state);
      el.classList.add("p-led");
      el.classList.toggle("is-on", state === "on");
      el.classList.toggle("is-warn", state === "warn");
      if (state !== "on") el.classList.remove("is-linked");
      else if (was !== "on") SNS.replay(el, "is-linked");
    };

    // button states. "busy": spinner, disabled, aria-busy, width held. "done": green with a tick (latched buttons), optional new
    // label (text-only buttons), optional ms before it goes back to idle. "idle": enabled, label and width restored.
    SNS.btn = function (b, state, label, ms) {
      if (!b) return;
      clearTimeout(b._snsT);
      var plain = b.children.length === 0;
      // disabling the focused button drops keyboard focus to <body>: remember it and give it back on idle
      if (state !== "idle" && document.activeElement === b) b._snsFocus = true;
      if (b._snsLabel == null) b._snsLabel = b.textContent;
      if (state !== "idle" && !b.style.minWidth) { b.style.minWidth = b.getBoundingClientRect().width + "px"; b._snsMin = true; }
      b.classList.toggle("is-busy", state === "busy");
      b.classList.toggle("is-done", state === "done");
      if (state === "busy") { b.setAttribute("aria-busy", "true"); b.disabled = true; } else b.removeAttribute("aria-busy");
      if (state === "done") {
        b.disabled = true;
        if (label && plain) b.textContent = label;
        if (ms) b._snsT = setTimeout(function () { SNS.btn(b, "idle"); }, ms);
      }
      if (state === "idle") {
        b.disabled = false;
        if (b._snsMin) { b.style.minWidth = ""; b._snsMin = false; }
        if (plain && b._snsLabel != null) b.textContent = b._snsLabel;
        b._snsLabel = null;
        if (b._snsFocus) {
          b._snsFocus = false;
          var a = document.activeElement;
          if (!a || a === document.body) { try { b.focus({ preventScroll: true }); } catch (err) { /* not focusable now */ } }
        }
      }
    };

    // Back/Forward can bring a page back from memory with a button still spinning or green: put them back to idle, then run the
    // page's own resets (SNS.onRestore(fn): for busy flags the page keeps in variables)
    var restoreFns = [];
    SNS.onRestore = function (fn) { if (typeof fn === "function") restoreFns.push(fn); };
    window.addEventListener("pageshow", function (e) {
      if (!e.persisted) return;
      $$(".p-btn.is-busy, .p-btn.is-done, .p-btn[aria-busy='true'], .p-btn--async:disabled").forEach(function (b) { SNS.btn(b, "idle"); });
      restoreFns.forEach(function (fn) { try { fn(); } catch (err) { if (window.console) console.error(err); } });
    });

    // FLIP: re-render a keyed list with mutate(), then kept items glide from their old place; new keys get .p-enter.
    // Keys: data-key, data-rowid, data-mid or data-note (or o.key(node)). Skips under reduced motion and past 30 moves.
    SNS.flip = function (box, mutate, o) {
      o = o || {};
      if (!box || reduce || !Element.prototype.animate) { mutate(); return; }
      var key = o.key || function (n) { return n.getAttribute("data-key") || n.getAttribute("data-rowid") || n.getAttribute("data-mid") || n.getAttribute("data-note"); };
      var before = {}, had = 0;
      Array.prototype.forEach.call(box.children, function (n) { var k = key(n); if (k) { before[k] = n.offsetTop; had++; } });
      mutate();
      if (!had) return;
      var moves = [];
      Array.prototype.forEach.call(box.children, function (n) {
        var k = key(n); if (!k) return;
        if (Object.prototype.hasOwnProperty.call(before, k)) { var dy = before[k] - n.offsetTop; if (Math.abs(dy) > 1) moves.push([n, dy]); }
        else if (o.enter !== false) n.classList.add("p-enter");
      });
      if (moves.length > 30) return;
      moves.forEach(function (m) { m[0].animate([{ transform: "translateY(" + m[1] + "px)" }, { transform: "none" }], { duration: o.duration || 320, easing: "cubic-bezier(.16,1,.3,1)" }); });
    };

    // toasts: the stack glides when one is added or removed. The box is fixed and bottom-anchored, so positions are measured on
    // screen (box top + offsetTop, which ignores each toast's own enter/exit transform)
    $$(".p-toasts").forEach(function (box) {
      if (!Element.prototype.animate || !window.MutationObserver) return;
      var ys = new Map();
      var y = function (n, top) { return top + n.offsetTop; };
      var snap = function () {
        ys = new Map(); var top = box.getBoundingClientRect().top;
        Array.prototype.forEach.call(box.children, function (n) { if (n.offsetParent) ys.set(n, y(n, top)); });
      };
      snap();
      window.addEventListener("resize", snap, { passive: true });
      new MutationObserver(function () {
        if (!reduce) {
          var top = box.getBoundingClientRect().top;
          Array.prototype.forEach.call(box.children, function (n) {
            var t = ys.get(n); if (t == null || !n.offsetParent) return;
            var dy = t - y(n, top);
            if (Math.abs(dy) > 1) n.animate([{ transform: "translateY(" + dy + "px)" }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.16,1,.3,1)", composite: "add" });
          });
        }
        snap();
      }).observe(box, { childList: true });
    });

    // keep Tab inside a box (an overlay the page opened itself). Returns a function that releases it.
    var FOC = "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
    SNS.trap = function (box) {
      if (!box) return function () {};
      var onKey = function (e) {
        if (e.key !== "Tab") return;
        var f = $$(FOC, box).filter(function (x) { return x.getClientRects().length && getComputedStyle(x).visibility !== "hidden"; });
        if (!f.length) return;
        var a = f[0], z = f[f.length - 1], cur = document.activeElement;
        if (!box.contains(cur)) { e.preventDefault(); (e.shiftKey ? z : a).focus(); }
        else if (e.shiftKey && cur === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && cur === z) { e.preventDefault(); a.focus(); }
      };
      document.addEventListener("keydown", onKey, true);
      return function () { document.removeEventListener("keydown", onKey, true); };
    };

    // drawers: the page behind stops scrolling on iOS too while one is open (html.p-lock, touch screens only; see portal.css).
    // The drawer scripts (mobile-nav.js, the chat page) already move focus and set aria-expanded; this only watches .open.
    var drawers = $$(".p-drawer");
    if (drawers.length && window.MutationObserver) {
      var lockCheck = function () {
        doc.classList.toggle("p-lock", drawers.some(function (d) { return d.classList.contains("open") || d.classList.contains("is-open"); }));
      };
      var lockMo = new MutationObserver(lockCheck);
      drawers.forEach(function (d) { lockMo.observe(d, { attributes: true, attributeFilter: ["class"] }); });
      lockCheck();
    }

    // a styled confirm for destructive actions (in place of window.confirm). Returns a Promise of true/false.
    // o: { title, body, yes, no, typeText }   typeText: a word the person must type first (e.g. "RESET")
    // Focus starts on the safe choice (or the type box); Tab stays inside; Escape, the backdrop and the safe button say no.
    var cid = 0;
    SNS.confirm = function (o) {
      o = o || {};
      return new Promise(function (resolve) {
        var ret = document.activeElement, uid = "snsConfirm" + (++cid), closed = false;
        var m = document.createElement("div");
        m.className = "p-modal p-modal--toggle p-modal--sheet p-confirm";
        m.setAttribute("role", "alertdialog"); m.setAttribute("aria-modal", "true");
        m.setAttribute("aria-labelledby", uid + "t"); m.setAttribute("aria-describedby", uid + "b");
        m.innerHTML = '<div class="p-modal__card"><div class="p-modal__head"><h2 class="p-modal__title"></h2></div>' +
          '<div class="p-modal__body"><p class="p-confirm__body"></p></div>' +
          '<div class="p-modal__foot"><button type="button" class="p-btn" data-no></button><button type="button" class="p-btn p-btn--danger" data-yes></button></div></div>';
        var title = m.querySelector(".p-modal__title"), body = m.querySelector(".p-confirm__body");
        var yes = m.querySelector("[data-yes]"), no = m.querySelector("[data-no]"), input = null;
        title.id = uid + "t"; body.id = uid + "b";
        title.textContent = o.title || "Are you sure?";
        body.textContent = o.body || "This cannot be undone.";
        yes.textContent = o.yes || "Delete";
        no.textContent = o.no || "Cancel";
        if (o.typeText) {
          var fld = document.createElement("div"); fld.className = "p-field";
          var lab = document.createElement("label"); lab.className = "p-label"; lab.htmlFor = uid + "i"; lab.textContent = "Type " + o.typeText + " to confirm";
          input = document.createElement("input"); input.className = "p-input"; input.id = uid + "i"; input.type = "text";
          input.autocomplete = "off"; input.spellcheck = false; input.setAttribute("autocapitalize", "characters");
          fld.appendChild(lab); fld.appendChild(input); body.parentNode.appendChild(fld);
          yes.disabled = true;
          input.addEventListener("input", function () { yes.disabled = input.value.trim() !== o.typeText; });
          input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !yes.disabled) { e.preventDefault(); done(true); } });
        }
        var release = SNS.trap(m);
        function done(v) {
          if (closed) return; closed = true;
          document.removeEventListener("keydown", key, true);
          release();
          m.classList.remove("open");
          setTimeout(function () { if (m.parentNode) m.parentNode.removeChild(m); }, 240);
          if (ret && ret.isConnected && ret.getClientRects().length) { try { ret.focus({ preventScroll: true }); } catch (err) { ret.focus(); } }
          resolve(v);
        }
        function key(e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); done(false); } }
        yes.addEventListener("click", function () { if (!yes.disabled) done(true); });
        no.addEventListener("click", function () { done(false); });
        m.addEventListener("click", function (e) { if (e.target === m) done(false); });
        document.addEventListener("keydown", key, true);
        document.body.appendChild(m);
        void m.offsetWidth;
        m.classList.add("open");
        try { (input || no).focus({ preventScroll: true }); } catch (err) { (input || no).focus(); }
      });
    };
  })();

  /* ---------------- the ground: a slow, grainy flow (WebGL) ----------------
     One shader, used twice: dark grey behind the whole page, and the cable orange inside the
     first words of the home headline (clipped to the letters). Time is counted from the start of
     the visit, so the flow carries on from page to page instead of restarting. */
  var Flow = (function () {
    var VS = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";
    var FS = [
      "precision highp float;",
      "uniform vec2 uRes;uniform float uT,uS,uScale,uGrain,uMasked,uSeed,uLift,uSpeed,uRidge;",
      "uniform vec3 uC0,uC1,uC2,uC3;uniform sampler2D uMask;",
      "vec3 pm(vec3 x){return mod(((x*34.)+1.)*x,289.);}",
      "float sn(vec2 v){const vec4 C=vec4(.211324865405187,.366025403784439,-.577350269189626,.024390243902439);",
      "vec2 i=floor(v+dot(v,C.yy));vec2 x0=v-i+dot(i,C.xx);vec2 i1=(x0.x>x0.y)?vec2(1.,0.):vec2(0.,1.);",
      "vec4 x12=x0.xyxy+C.xxzz;x12.xy-=i1;i=mod(i,289.);",
      "vec3 p=pm(pm(i.y+vec3(0.,i1.y,1.))+i.x+vec3(0.,i1.x,1.));",
      "vec3 m=max(.5-vec3(dot(x0,x0),dot(x12.xy,x12.xy),dot(x12.zw,x12.zw)),0.);m=m*m;m=m*m;",
      "vec3 x=2.*fract(p*C.www)-1.;vec3 h=abs(x)-.5;vec3 ox=floor(x+.5);vec3 a0=x-ox;",
      "m*=1.79284291400159-.85373472095314*(a0*a0+h*h);",
      "vec3 g;g.x=a0.x*x0.x+h.x*x0.y;g.yz=a0.yz*x12.xz+h.yz*x12.yw;return 130.*dot(m,g);}",
      "float hash(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}",
      "void main(){",
      " vec2 p=(gl_FragCoord.xy-.5*uRes)/max(uRes.x,uRes.y)*uScale+vec2(uSeed,uSeed*.37);",
      " p.y+=uS;float t=uT*uSpeed;",
      " vec2 q=vec2(sn(p*.55+vec2(0.,t*.04)),sn(p*.55+vec2(3.1,1.7)-vec2(t*.032,0.)));",
      " float d=sn(p*1.05+.8*q+vec2(t*.018,-t*.014));",
      " float r=p.x*.55-p.y*.85+1.05*q.x+.45*q.y+.28*d+t*.02;",
      " float b=sin(r*2.1);",
      " float v=.5+.5*b;",
      " v=smoothstep(.02,.98,v);v=pow(v,1.25);",       /* folds: the lit faces broad, the creases narrower */
      " float lift=.5+.5*sn(p*.3+vec2(-t*.01,t*.008));",
      " v=clamp(v*(1.-uLift+uLift*1.15*lift),0.,1.);",
      " vec3 c=mix(uC0,uC1,smoothstep(0.,.32,v));c=mix(c,uC2,smoothstep(.28,.68,v));c=mix(c,uC3,smoothstep(.62,1.,v));",
      " c+=uRidge*pow(max(b,0.),16.)*(.6+.4*lift); c=clamp(c+(hash(gl_FragCoord.xy)-.5)*uGrain,0.,1.);",
      " float al=1.;if(uMasked>.5){al=texture2D(uMask,gl_FragCoord.xy/uRes).a;}",
      " gl_FragColor=vec4(c*al,al);}"
    ].join("\n");
    function hex(h) { h = h.replace("#", ""); return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }); }
    function make(canvas, o) {
      var gl = null;
      try { gl = canvas.getContext("webgl", { alpha: !!o.masked, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: "low-power" }); } catch (e) {}
      if (!gl) return null;
      function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; }
      // the noise needs full precision; without it the page keeps its still CSS ground
      var hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
      if (!hp || hp.precision <= 0) return null;
      var vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
      if (!vs || !fs) return null;
      var pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
      gl.useProgram(pr);
      var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(pr, "a"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      var U = {}; ["uRes", "uT", "uS", "uScale", "uGrain", "uMasked", "uSeed", "uLift", "uSpeed", "uRidge", "uC0", "uC1", "uC2", "uC3", "uMask"].forEach(function (n) { U[n] = gl.getUniformLocation(pr, n); });
      o.colors.forEach(function (c, i) { gl.uniform3fv(U["uC" + i], hex(c)); });
      gl.uniform1f(U.uScale, o.scale); gl.uniform1f(U.uGrain, o.grain); gl.uniform1f(U.uSeed, o.seed || 0); gl.uniform1f(U.uLift, o.lift); gl.uniform1f(U.uSpeed, o.speed || 1); gl.uniform1f(U.uRidge, o.ridge || 0);
      gl.uniform1f(U.uMasked, o.masked ? 1 : 0);
      var tex = null;
      if (o.masked) {
        tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(U.uMask, 0);
      }
      return {
        gl: gl,
        mask: function (src) {
          gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        },
        draw: function (t, s) {
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.uniform2f(U.uRes, canvas.width, canvas.height);
          gl.uniform1f(U.uT, t); gl.uniform1f(U.uS, s || 0);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      };
    }
    return { make: make };
  })();

  var flowT0 = Date.now();
  try { var t0s = +sessionStorage.getItem("sns-t0"); if (t0s && flowT0 - t0s < 6 * 3600e3) flowT0 = t0s; else sessionStorage.setItem("sns-t0", String(flowT0)); } catch (e) {}
  function flowTime() { return (Date.now() - flowT0) / 1000 + 40; }
  var flows = [];          // {draw(t), live()} drawn together on one clock
  // Quality ladder (R3: never fewer than 24 frames a second). A device that can't keep up gets a softer
  // field (fewer shader pixels), never fewer frames. Q scales the ground's pixel budget; the clock below moves qi.
  var Q = [1, .72, .52, .38, .28], qi = 0, groundResize = null, headResize = [];

  // the page ground
  (function () {
    var cv = document.createElement("canvas");
    cv.className = "ground"; cv.setAttribute("aria-hidden", "true");
    document.body.insertBefore(cv, document.body.firstChild);
    // the board greys (warm hue at almost no chroma, the same family as the paper and ink)
    var GOPTS = { colors: ["#131211", "#1b1a19", "#2a2928", "#3f3e3d"], scale: 1.6, grain: 0, lift: .4, speed: 2, seed: 0, ridge: .055 };
    var f = Flow.make(cv, GOPTS);
    if (!f) { cv.remove(); return; }
    var lost = false;
    // iOS drops WebGL in background tabs and under memory pressure: keep the canvas and build the flow again when it comes back
    cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); lost = true; });
    cv.addEventListener("webglcontextrestored", function () { f = Flow.make(cv, GOPTS); lost = !f; if (f) { size(); f.draw(flowTime(), sY); } });
    // scrolling nudges the field a little. Only the steps count (kept for the whole visit), so a page
    // opened at the top continues exactly where the last one left off.
    var sT = 0, lastY = window.scrollY || 0;
    try { sT = +sessionStorage.getItem("sns-sy") || 0; } catch (e) {}
    var sY = sT;
    window.addEventListener("pagehide", function () { try { sessionStorage.setItem("sns-sy", String(sT)); } catch (e) {} });
    function size() {
      var w = cv.clientWidth || window.innerWidth, h = cv.clientHeight || window.innerHeight;
      // a soft field: about one shader pixel per 1.5 screen pixels is plenty; the grain sits on top at full resolution.
      // The portal stays open for long, so it is lighter: a smaller pixel budget (the same frame rate). Q[qi] lowers it further on slow devices.
      // touch screens (phones, tablets) get a smaller budget: the field is soft, so it looks the same and costs a fraction
      var k = Math.min(1, Math.sqrt((portal ? 420000 : coarse ? 160000 : 900000) * Q[qi] / (w * h)));
      var cw = Math.max(2, Math.round(w * k)), ch = Math.max(2, Math.round(h * k));
      if (cv.width !== cw) cv.width = cw;
      if (cv.height !== ch) cv.height = ch;
    }
    size();
    groundResize = function () { if (!lost) size(); };
    window.addEventListener("resize", function () { if (lost) return; size(); f.draw(flowTime(), sY); });
    var forced = window.matchMedia("(forced-colors: active)");
    var lt = 0;
    flows.push({
      draw: function (t) {
        var y = window.scrollY || 0, dy = y - lastY; lastY = y;
        if (Math.abs(dy) < window.innerHeight * 1.5) sT += dy * 0.00018;   // a jump (anchor, restored scroll) doesn't drag it
        // follow by time, not per drawn frame: 0.08 per frame at 30 fps, whatever the frame rate
        var dt = lt ? Math.min(.25, Math.max(0, t - lt)) : 1 / 30; lt = t;
        sY += (sT - sY) * (1 - Math.pow(0.92, dt * 30)); f.draw(t, sY);
      },
      live: function () { return !lost && !forced.matches; }
    });
    f.draw(flowTime(), sY);
  })();

  // one clock for both, on every page: about 30 frames a second (25-33 on 50-165 Hz screens), never fewer than 24.
  // GAP leaves 4 ms of slack so one late vsync doesn't turn a frame into a 50 ms gap. If the gaps between drawn frames
  // stay longer than 1/24 s, the ground (and at the last step the headline) is drawn with fewer pixels: a softer field,
  // not fewer frames. After about 10 s of steady frames it tries one step sharper; once it has had to step back down,
  // it stays there for the rest of the visit (no back and forth). Still for reduced motion.
  // "Late" is judged against the screen's own frame interval: on a 48 or 72 Hz screen every second or third vsync
  // lands exactly on 1/24 s, which is that screen's normal pace (24 fps), not a slow device; there only a missed
  // vsync counts. Every judged gap (capped at one missed 24 fps frame, so a one-off stall stays small) also feeds a
  // running average; once it has seen 30 gaps, an average more than 4% slower than 1/24 s counts as late, so a device
  // that keeps missing vsyncs still steps down, whatever the screen.
  if (!reduce && (flows.length || document.querySelector(".hero h1 .flow"))) {
    var GAP = 1000 / 30 - 4, FLOOR = 1000 / 24;
    var lastF = 0, startF = 0, slow = 0, good = 0, raised = false, settled = false;
    // the screen's frame interval: the shortest of the last 32 rAF steps (a slow frame can only make a step longer)
    var lastT = 0, steps = [], vsync = 0, avg = 0, avgN = 0;
    var lateAfter = function () {
      if (!vsync || vsync > FLOOR + 1) return FLOOR;
      var pace = Math.ceil(GAP / vsync) * vsync;            // the gap this screen gives when nothing is late
      return pace > FLOOR - 4 ? pace + vsync / 2 : FLOOR;    // pace at about 1/24 s (48, 72, 24 Hz): late = a missed vsync
    };
    var setQ = function (n) {
      qi = n; slow = good = 0; avg = avgN = 0;
      if (groundResize) groundResize();
      if (n === Q.length - 1 || n === Q.length - 2) headResize.forEach(function (fn) { fn(); });   // into or out of the last step
    };
    document.addEventListener("visibilitychange", function () { lastF = lastT = 0; });   // back from another tab: not a slow frame
    // Rest when nobody is touching the page: on the portal (forms and dashboards stay open for minutes) after 12 s, and on
    // touch screens after 20 s, the last frame stays as a still picture (not a slow animation) and the GPU sleeps. The next
    // touch, key, scroll or wheel wakes it, and the clock skips the rest, so the flow carries on from the same frame.
    // Phone portal pages also rest while a drawer, sheet or dialog covers the page.
    var IDLE = portal ? 12000 : coarse ? 20000 : 0, lastInput = Date.now(), idleSince = 0;
    if (IDLE) ["pointerdown", "keydown", "scroll", "wheel", "touchstart", "touchmove", "focusin"].forEach(function (ev) {
      window.addEventListener(ev, function () { lastInput = Date.now(); }, { passive: true, capture: true });
    });
    var covered = function () {
      return portal && coarse && !!document.querySelector(".p-drawer.open, .p-drawer.is-open, .p-modal.open, .p-modal.is-open, .p-modal[style*='flex']");
    };
    (function tick(ts) {
      requestAnimationFrame(tick);
      if (document.hidden) { lastF = lastT = 0; return; }
      if (IDLE) {
        var now = Date.now();
        if (now - lastInput > IDLE || covered()) { if (!idleSince) idleSince = now; lastF = lastT = 0; return; }
        if (idleSince) {                       // waking up: skip the rested time so the field moves on from the still frame
          flowT0 += now - idleSince; idleSince = 0;
          try { sessionStorage.setItem("sns-t0", String(flowT0)); } catch (e) {}
        }
      }
      if (lastT) {
        var step = ts - lastT;
        if (step > 3 && step < 100) { steps.push(step); if (steps.length > 32) steps.shift(); if (steps.length >= 8) vsync = Math.min.apply(null, steps); }
      }
      lastT = ts;
      if (lastF && ts - lastF < GAP) return;
      var gap = lastF ? ts - lastF : 0;
      if (!startF) startF = ts;
      lastF = ts;
      // judge only real frame gaps: not the first 2 s of a page (loading), not a tab switch or a one-off stall
      if (gap && gap < 1500 && ts - startF > 2000) {
        // a gap past the limit is late on its own; every gap also feeds the average (capped at 1.5 x 1/24 s), and
        // after a warm-up an average slower than 24 fps counts as late too
        var lim = lateAfter();
        var g = Math.min(gap, 1.5 * FLOOR);
        avg = avgN++ ? avg + (g - avg) * .05 : g;
        if (gap > lim || (avgN > 30 && avg > FLOOR * 1.04)) {
          good = 0;
          if (++slow >= 4 && qi < Q.length - 1) { if (raised) settled = true; setQ(qi + 1); }
        } else {
          slow = 0;
          if (qi > 0 && !settled && ++good >= 300) { raised = true; setQ(qi - 1); }
        }
      }
      var t = flowTime();
      flows.forEach(function (fl) { if (fl.live()) fl.draw(t); });
    })(0);
  }

  /* ---------------- the public header on phones, tablets and short screens ---------------- */
  (function () {
    var topEl = document.querySelector("header.top");
    if (!topEl) return;
    var row = topEl.querySelector(".top-row"), nav = topEl.querySelector(".nav"), brand = row && row.querySelector(".brand");
    var login = nav && nav.querySelector(".login");
    // the header's height, for anchors and for the sticky bars that sit under it (--top-h in site.css)
    function setH() { doc.style.setProperty("--top-h", topEl.offsetHeight + "px"); }
    // phones: "Log in" sits on the brand row, so a returning client never has to swipe the tab strip to find it.
    // Where it doesn't fit beside the name (very narrow screens) it stays at the end of the strip.
    var rowMq = window.matchMedia("(max-width: 819px)");
    function placeLogin() {
      if (!login || !row || !brand) return;
      if (rowMq.matches) {
        if (login.parentNode !== row) { row.insertBefore(login, nav); login.classList.add("login--row"); }
        login.classList.remove("acct--tight");
        var below = function () { return login.offsetTop > brand.offsetTop + brand.offsetHeight / 2; };
        // a signed-in name too wide for the row: shorten it (ellipsis) before giving up the row
        if (below() && login.classList.contains("acct")) login.classList.add("acct--tight");
        if (below()) { nav.appendChild(login); login.classList.remove("login--row", "acct--tight"); }
      } else if (login.parentNode !== nav) { nav.appendChild(login); login.classList.remove("login--row"); }
    }
    // ---- signed in (a client or the admin): the login tape becomes the account button, a green light and the person's
    // first name. It opens a small panel: who is signed in, the way into their portal (admin portal / dashboard) and Log out.
    // Read from the session supabase-js keeps in this browser (no network); the role and name come from what the login
    // page and the portal pages saved under "sns-account" for this same account. Not on the sign-in pages themselves.
    var AUTH_KEY = "sb-api-auth-token", ACCT_KEY = "sns-account";
    var ANON = "eyJhbGciOiAiSFMyNTYiLCAidHlwIjogIkpXVCJ9.eyJyb2xlIjogImFub24iLCAiaXNzIjogInN1cGFiYXNlIiwgImlhdCI6IDE3NzUyNDk4NTksICJleHAiOiAyMDkwNjA5ODU5fQ.jZdjxM_NH1gBhAYNBCV9tXEAPrLr36-JqhdduwWGBEI";
    var authPage = /^\/sns-(login|reset-password|portal-invite)\//.test(location.pathname);
    try { if (!localStorage.getItem(AUTH_KEY)) localStorage.removeItem(ACCT_KEY); } catch (e) {}   // logged out: the saved name goes too
    var loginText = login ? login.textContent : "Log in";
    var acct = null, panel = null;
    function readAccount() {
      try {
        var s = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
        if (!s || !s.refresh_token || !s.user || !s.user.id) return null;
        var a = null;
        try { a = JSON.parse(localStorage.getItem(ACCT_KEY) || "null"); } catch (e) {}
        if (!a || a.uid !== s.user.id) a = null;
        var email = String(s.user.email || ""), name = String((a && a.name) || "").trim();
        var first = name.split(/\s+/)[0] || "Account";
        return { email: email, name: name, first: first, role: a ? a.role : null, token: s.access_token, refresh: s.refresh_token, exp: s.expires_at || 0, raw: s };
      } catch (e) { return null; }
    }
    // an unknown role goes to the login page, which sees the session and opens the right portal
    function portalUrl(a) { return a.role === "admin" ? "/sns-admin/" : a.role === "client" ? "/sns-dashboard/" : "/sns-login/"; }
    function portalLabel(a) { return a.role === "admin" ? "Admin portal" : a.role === "client" ? "My dashboard" : "Open my account"; }
    function syncFoot() {   // the footer's "Log in" link (again after each in-place page switch: the footer is new then)
      var f = document.querySelector('footer.foot a[href="/sns-login/"], footer.foot a[data-acct]');
      if (!f || authPage) return;
      f.setAttribute("data-acct", "");
      f.textContent = acct ? portalLabel(acct) : "Log in";
      f.setAttribute("href", acct ? portalUrl(acct) : "/sns-login/");
    }
    function renderAccount() {
      if (!login || authPage) return;
      acct = readAccount();
      closePanel();
      if (!acct) {
        login.textContent = loginText;
        login.setAttribute("href", "/sns-login/");
        login.classList.remove("acct");
        ["role", "aria-expanded", "aria-controls", "aria-label"].forEach(function (n) { login.removeAttribute(n); });
      } else {
        var led = document.createElement("span"); led.className = "acct-led"; led.setAttribute("aria-hidden", "true");
        login.textContent = "";
        var nm = document.createElement("span"); nm.className = "acct-name"; nm.textContent = acct.first;
        login.append(led, nm);
        login.setAttribute("href", portalUrl(acct));
        login.classList.add("acct");
        login.setAttribute("role", "button");
        login.setAttribute("aria-expanded", "false");
        login.setAttribute("aria-controls", "acctPanel");
        login.setAttribute("aria-label", "Signed in as " + (acct.name || acct.email || acct.first) + ". Account");
      }
      syncFoot();
      placeLogin(); setH();
    }
    function buildPanel() {
      panel = document.createElement("div");
      panel.id = "acctPanel"; panel.className = "acct-panel"; panel.hidden = true;
      var who = document.createElement("p"); who.className = "acct-who";
      var cap = document.createElement("span"); cap.textContent = "Signed in as";
      var nm = document.createElement("strong"), em = document.createElement("span"); em.className = "acct-email";
      who.append(cap, nm, em);
      var go = document.createElement("a"); go.className = "acct-go";
      var out = document.createElement("button"); out.type = "button"; out.className = "acct-out"; out.textContent = "Log out";
      panel.append(who, go, out);
      document.body.appendChild(panel);
      out.addEventListener("click", logOut);
      // Tab past the last item closes the panel (focus has left it)
      panel.addEventListener("focusout", function (e) {
        var to = e.relatedTarget;
        if (to ? (!panel.contains(to) && to !== login) : !panel.contains(document.activeElement)) closePanel();
      });
      panel.addEventListener("keydown", function (e) {
        if (e.key !== "Tab") return;
        var items = panel.querySelectorAll("a, button"), firstI = items[0], lastI = items[items.length - 1];
        if ((e.shiftKey && document.activeElement === firstI) || (!e.shiftKey && document.activeElement === lastI)) {
          e.preventDefault(); closePanel(); login.focus();
        }
      });
    }
    function placePanel() {
      var r = login.getBoundingClientRect(), w = panel.offsetWidth;
      panel.style.top = Math.round(r.bottom + 8) + "px";
      panel.style.left = Math.round(Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))) + "px";
    }
    function openPanel() {
      if (!panel) buildPanel();
      panel.querySelector("strong").textContent = acct.name || acct.first;
      var em = panel.querySelector(".acct-email");
      em.textContent = acct.email;
      em.hidden = !acct.email;
      var go = panel.querySelector(".acct-go");
      go.textContent = portalLabel(acct);
      go.setAttribute("href", portalUrl(acct));
      panel.hidden = false;
      placePanel();
      login.setAttribute("aria-expanded", "true");
      try { go.focus({ preventScroll: true }); } catch (e) { go.focus(); }
    }
    function closePanel() {
      if (!panel || panel.hidden) return;
      panel.hidden = true;
      if (login) login.setAttribute("aria-expanded", "false");
    }
    function logOut() {
      var tok = acct && acct.token;
      var exp = acct && acct.exp, refresh = acct && acct.refresh;
      // signed out on this screen at once, whatever the network does; the server is told in the background
      try { localStorage.removeItem(AUTH_KEY); localStorage.removeItem(ACCT_KEY); } catch (e) {}
      renderAccount();
      if (login) login.focus();
      if (!tok || !window.fetch) return;
      // This browser only (the account stays signed in on its other devices); signed out here even if the server can't be
      // reached. The server ends the session only with a live access token: one that has run out is renewed first, so the
      // session's refresh token really stops working (as the portal's own Log out does).
      var API = "https://api.kxsaku.com/auth/v1/";
      var fresh = exp * 1000 > Date.now() + 30000 ? Promise.resolve(tok)
        : fetch(API + "token?grant_type=refresh_token", { method: "POST", keepalive: true, headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: refresh }) })
            .then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return (j && j.access_token) || tok; });
      fresh.then(function (t2) { return fetch(API + "logout?scope=local", { method: "POST", keepalive: true, headers: { apikey: ANON, Authorization: "Bearer " + t2 } }); })
        .catch(function () {});
    }
    // The stored session may have ended on the server (Log out in the portal signs the account out everywhere, a password
    // reset, a removed account). Check it quietly, at most once per tab every 5 minutes: a live token is checked as is;
    // one that has run out is renewed and written back the way supabase-js keeps it. Ended -> signed out here too.
    // No connection or a server problem changes nothing.
    function checkSession() {
      if (!acct || !window.fetch) return;
      try { var last = +sessionStorage.getItem("sns-acct-check") || 0; if (Date.now() - last < 300000) return; sessionStorage.setItem("sns-acct-check", String(Date.now())); } catch (e) {}
      var API = "https://api.kxsaku.com/auth/v1/", mine = acct;
      var ended = function () {
        try { var cur = JSON.parse(localStorage.getItem(AUTH_KEY) || "null"); if (cur && cur.refresh_token !== mine.refresh) return; } catch (e) {}   // replaced meanwhile (a new sign-in or a portal refresh)
        try { localStorage.removeItem(AUTH_KEY); localStorage.removeItem(ACCT_KEY); } catch (e) {}
        renderAccount();
      };
      if (mine.exp * 1000 > Date.now() + 60000) {
        fetch(API + "user", { headers: { apikey: ANON, Authorization: "Bearer " + mine.token } })
          .then(function (r) { if (r.status === 401 || r.status === 403) ended(); }, function () {});
      } else {
        fetch(API + "token?grant_type=refresh_token", { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: mine.refresh }) })
          .then(function (r) {
            if (r.status === 400 || r.status === 401 || r.status === 403) { ended(); return null; }
            return r.ok ? r.json() : null;
          }, function () { return null; })
          .then(function (j) {
            if (!j || !j.access_token || !j.refresh_token) return;
            try {
              var cur = JSON.parse(localStorage.getItem(AUTH_KEY) || "null");
              if (!cur || cur.refresh_token !== mine.refresh) return;   // another tab renewed it first: keep theirs
              var next = Object.assign({}, cur, j);
              if (!next.expires_at && j.expires_in) next.expires_at = Math.floor(Date.now() / 1000) + j.expires_in;
              localStorage.setItem(AUTH_KEY, JSON.stringify(next));
              acct = readAccount();
            } catch (e) {}
          });
      }
    }

    if (login && !authPage) {
      login.addEventListener("click", function (e) {
        if (!acct) return;   // signed out: a plain link to the login page
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;   // a new tab or window: straight to the portal
        e.preventDefault();
        if (panel && !panel.hidden) closePanel(); else openPanel();
      });
      login.addEventListener("keydown", function (e) {   // role="button": Space opens it too
        if (acct && e.key === " ") { e.preventDefault(); login.click(); }
      });
      document.addEventListener("click", function (e) {
        if (panel && !panel.hidden && !panel.contains(e.target) && !login.contains(e.target)) closePanel();
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && panel && !panel.hidden) { closePanel(); login.focus(); }
      });
      window.addEventListener("scroll", closePanel, { passive: true });   // the header may slide away under it
      window.addEventListener("resize", closePanel);
      // signed in or out in another tab, or this page brought back from memory: show the current state
      window.addEventListener("storage", function (e) { if (e.key === AUTH_KEY || e.key === ACCT_KEY || e.key === null) renderAccount(); });
      window.addEventListener("pageshow", function (e) { if (e.persisted) renderAccount(); });
      (window.SNS = window.SNS || {}).acctFoot = syncFoot;
      renderAccount();
      checkSession();
    }

    placeLogin(); setH();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { placeLogin(); setH(); });
    var rq = false;
    window.addEventListener("resize", function () { if (!rq) { rq = true; requestAnimationFrame(function () { rq = false; placeLogin(); setH(); }); } });
    if (window.ResizeObserver) new ResizeObserver(setH).observe(topEl);
    // phones and short (landscape) screens: the header slides away while you read down the page and comes back as soon as
    // you scroll up, so it never takes a quarter of a landscape screen. It stays while focus is inside it.
    var tuckMq = window.matchMedia("(max-width: 900px), (max-height: 500px)");
    var lastY = window.scrollY || 0, acc = 0, tucked = false;
    function tuck(on) {
      if (on === tucked) return; tucked = on;
      topEl.classList.toggle("tuck", on); doc.classList.toggle("top-tucked", on);
    }
    function onS() {
      var y = window.scrollY || 0, dy = y - lastY, h = topEl.offsetHeight; lastY = y;
      if (!tuckMq.matches || y < h || topEl.contains(document.activeElement)) { acc = 0; tuck(false); return; }
      acc = (acc > 0) === (dy > 0) ? acc + dy : dy;
      if (acc > 24 && y > h * 2) tuck(true);
      else if (acc < -12) tuck(false);
    }
    var sq = false;
    window.addEventListener("scroll", function () { if (!sq) { sq = true; requestAnimationFrame(function () { sq = false; onS(); }); } }, { passive: true });
    topEl.addEventListener("focusin", function () { acc = 0; tuck(false); });
  })();

  if (portal) return;

  /* ---------------- smooth wheel scrolling ---------------- */
  var lenis = null;
  if (!reduce && fine && window.Lenis) {
    lenis = new window.Lenis({ autoRaf: true, lerp: 0.09, wheelMultiplier: 1, anchors: { offset: -80 }, allowNestedScroll: true, stopInertiaOnNavigate: true });
  }

  /* ---------------- arriving by an ordinary page load (browsers without cross-page view transitions) ---------------- */
  // Browsers with cross-page view transitions do this in CSS. Others get the same glide in script.
  if (doc.classList.contains("pt")) {
    if (doc.classList.contains("pt-enter")) {
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        doc.classList.add("pt-enter-go");
        setTimeout(function () { doc.classList.remove("pt-enter", "pt-enter-go"); }, 450);
      }); });
    }
    // the page faded out before the load (see "moving between pages"); the old page stays painted until the new one is ready
    window.addEventListener("pageshow", function (e) { if (e.persisted) doc.classList.remove("pt-leave", "pt-enter", "pt-enter-go"); });
  }

  /* ================= the page itself =================
     Everything from here to "moving between pages" belongs to the page between the header and the end of the footer.
     It runs once on load, and again each time a link swaps the page in place. Frame loops, timers, observers and window
     listeners started here belong to the page that started them: the stand-ins at the top of initPage drop them all
     when that page is swapped out (teardown), so nothing from an old page keeps running or piles up. */
  var gen = 0, cleanups = [];
  function teardown() {
    gen++;
    cleanups.splice(0).forEach(function (fn) { try { fn(); } catch (e) {} });
    flows = flows.filter(function (fl) { return !fl.page; });
    headResize = headResize.filter(function (fn) { return !fn.page; });
    window.__snsLink = null;
  }
  function initPage() {
    if (window.SNS && window.SNS.acctFoot) window.SNS.acctFoot();   // the footer is new after an in-place page switch: its "Log in" link follows the account
    var G = gen;
    function listen(t, type, fn, o) { t.addEventListener(type, fn, o); cleanups.push(function () { t.removeEventListener(type, fn, o); }); }
    var requestAnimationFrame = function (cb) { return window.requestAnimationFrame(function (ts) { if (G === gen) cb(ts); }); };
    var setTimeout = function (cb, ms) { return window.setTimeout(function () { if (G === gen) cb(); }, ms); };
    var setInterval = function (cb, ms) { var id = window.setInterval(cb, ms); cleanups.push(function () { window.clearInterval(id); }); return id; };
    var IntersectionObserver = function (cb, o) { var io = new window.IntersectionObserver(cb, o); cleanups.push(function () { io.disconnect(); }); return io; };
    var ResizeObserver = function (cb) { var ro = new window.ResizeObserver(cb); cleanups.push(function () { ro.disconnect(); }); return ro; };
    // the first words of the home headline carry the cable's colour, moving
    $$(".hero h1 .flow").forEach(function (span) {
      var h1 = span.closest("h1");
      var cv = document.createElement("canvas");
      cv.className = "flow-text"; cv.setAttribute("aria-hidden", "true");
      h1.appendChild(cv);
      var FOPTS = { masked: true, colors: ["#e8763a", "#f4873f", "#ffa462", "#ffd6b6"], scale: 2.4, grain: .07, lift: .2, speed: 2.6, seed: 7.3 };
      var f = Flow.make(cv, FOPTS);
      if (!f) { cv.remove(); return; }
      var lost = false;
      cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); lost = true; h1.classList.remove("flow-on"); });
      cv.addEventListener("webglcontextrestored", function () { f = Flow.make(cv, FOPTS); lost = !f; if (f) layout(); });
      var mc, mx;
      var vis = true;
      function layout() {
        if (lost || G !== gen) return;
        // a fresh CPU-backed 2D canvas for every mask: WebKit at 2x and 3x re-used a GPU-backed one and uploaded the letters
        // at twice their size (iPhone, iPad, Retina Safari). The mask is only redrawn on layout, so this costs nothing.
        mc = document.createElement("canvas"); mx = mc.getContext("2d", { willReadFrequently: true });
        // the mask is the letter edges, so it stays sharp; only at the very last quality step does it drop to 1x
        var dpr = qi === Q.length - 1 ? 1 : Math.min(window.devicePixelRatio || 1, 2);
        var cs = getComputedStyle(span), fs = parseFloat(cs.fontSize), pad = Math.ceil(fs * 0.35);
        var hr = h1.getBoundingClientRect();
        var W = Math.ceil(hr.width + pad * 2), H = Math.ceil(hr.height + pad * 2);
        cv.style.left = -pad + "px"; cv.style.top = -pad + "px"; cv.style.width = W + "px"; cv.style.height = H + "px";
        cv.width = mc.width = Math.round(W * dpr); cv.height = mc.height = Math.round(H * dpr);
        // where the baseline sits inside a line box: a zero-size inline-block rests on it
        var probe = document.createElement("span"); probe.style.cssText = "display:inline-block;width:0;height:0;";
        span.insertBefore(probe, span.firstChild);
        var tn = probe.nextSibling;
        var pb = probe.getBoundingClientRect().top;
        var rg = document.createRange();
        rg.setStart(tn, 0); rg.setEnd(tn, 1);
        var first = rg.getBoundingClientRect(), off = pb - first.top;
        mx.setTransform(dpr, 0, 0, dpr, 0, 0); mx.clearRect(0, 0, W, H);
        mx.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
        mx.fillStyle = "#000"; mx.textBaseline = "alphabetic";
        var s = tn.data;
        for (var i = 0; i < s.length; i++) {
          if (s[i] === " ") continue;
          rg.setStart(tn, i); rg.setEnd(tn, i + 1);
          var r = rg.getBoundingClientRect();
          mx.fillText(s[i], r.left - hr.left + pad, r.top - hr.top + off + pad);
        }
        probe.remove();
        f.mask(mc);
        f.draw(flowTime());
        h1.classList.add("flow-on");
      }
      var ready = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve();
      // draw once straight away with whatever font is in, then again when Overpass is certainly in
      layout();
      ready.then(layout);
      if (window.ResizeObserver) new ResizeObserver(function () { layout(); }).observe(h1);
      (function watchDpr() {      // moved to a screen with a different pixel density: redraw sharp
        var mq = window.matchMedia("(resolution: " + (window.devicePixelRatio || 1) + "dppx)");
        if (!mq.addEventListener) return;
        var once = function () { mq.removeEventListener("change", once); if (G !== gen) return; layout(); watchDpr(); };
        mq.addEventListener("change", once);
        cleanups.push(function () { mq.removeEventListener("change", once); });
      })();
      if (window.IntersectionObserver) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; }).observe(h1);
      layout.page = true; headResize.push(layout);
      flows.push({ page: true, draw: function (t) { f.draw(t); }, live: function () { return vis && !lost; } });
      // swapped out: give the GPU context back (browsers allow only a few at once)
      cleanups.push(function () { var x = f.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); });
    });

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
    // the hero parallax only works side by side: stacked (phones), text and cables would slide into each other
    var stacked = window.matchMedia("(max-width: 700px)");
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
      if (!reduce && !stacked.matches && y < vh * 1.2) {
        if (bundleSvg) bundleSvg.style.transform = "translate3d(0," + (y * -0.12).toFixed(1) + "px,0)";
        if (heroText) heroText.style.transform = "translate3d(0," + (y * 0.06).toFixed(1) + "px,0)";
      } else if (stacked.matches) {
        if (bundleSvg && bundleSvg.style.transform) bundleSvg.style.transform = "";
        if (heroText && heroText.style.transform) heroText.style.transform = "";
      }
      if (window.__snsLink) window.__snsLink();
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }
    listen(window, "scroll", onScroll, { passive: true });
    listen(window, "resize", onScroll);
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
      onEnter(c, function () {                  // no dead zone: anything visible counts straight away
        var t0 = performance.now(), D = 1300;
        (function f(ts) {
          var x = Math.min(1, (ts - t0) / D), e = 1 - Math.pow(1 - x, 4);
          c.textContent = pre + Math.round(to * e);
          if (x < 1) requestAnimationFrame(f);
        })(t0);
      }, "0px");
    });

    // assessment: a radar sweep turns round the middle of the floor plan and pings each device it passes
    $$("svg.scan").forEach(function (sv) {
      var g = sv.querySelector(".devs"), sweep = sv.querySelector(".sweep"), out = sv.parentNode.querySelector(".found");
      var CX = 160, CY = 100, R = 190;
      // the beam: a bright leading edge and a trail that fades behind it
      for (var k = 0; k < 22; k++) {               // stacked wedges that all end at the beam: a smooth fading trail, no seams
        var a0 = -(k + 1) * 3.2, a1 = 0;
        var p0 = [CX + R * Math.sin(a0 * Math.PI / 180), CY - R * Math.cos(a0 * Math.PI / 180)];
        var p1 = [CX + R * Math.sin(a1 * Math.PI / 180), CY - R * Math.cos(a1 * Math.PI / 180)];
        el("path", { d: "M" + CX + " " + CY + " L" + p0[0].toFixed(1) + " " + p0[1].toFixed(1) + " A" + R + " " + R + " 0 0 1 " + p1[0].toFixed(1) + " " + p1[1].toFixed(1) + " Z",
                     fill: "#f07a24", opacity: 0.034 }, sweep);
      }
      el("line", { x1: CX, y1: CY, x2: CX, y2: CY - R, class: "beam" }, sweep);
      var spots = [[40,40],[95,60],[60,75],[205,38],[232,64],[285,32],[282,72],[44,122],[100,152],[70,172],[148,166],[216,122],[262,152],[292,172]];
      var dots = spots.map(function (p) {
        var ring = el("circle", { class: "ring", cx: p[0], cy: p[1], r: 3, opacity: 0 }, g);
        var dot = el("circle", { cx: p[0], cy: p[1], r: 2.6, opacity: 0 }, g);
        var a = (Math.atan2(p[0] - CX, -(p[1] - CY)) * 180 / Math.PI + 360) % 360;   // clockwise from straight up
        return { dot: dot, ring: ring, a: a, lit: -1e9 };
      });
      var last = null, ang = 0, found = 0;
      liveWhileVisible(sv, function (ts, still) {
        if (still) { dots.forEach(function (d) { d.dot.setAttribute("opacity", 1); }); out.textContent = dots.length; return; }
        var dt = last === null ? 16 : Math.min(50, ts - last); last = ts;
        var prev = ang; ang = (ang + dt * 0.072) % 360;                     // one turn every 5 s
        if (ang < prev) found = 0;
        sweep.setAttribute("transform", "rotate(" + ang.toFixed(2) + " " + CX + " " + CY + ")");
        dots.forEach(function (d) {
          var passed = prev <= ang ? (d.a > prev && d.a <= ang) : (d.a > prev || d.a <= ang);
          if (passed) { d.lit = ts; found++; }
          var age = (ts - d.lit) / 1000;
          d.dot.setAttribute("opacity", Math.max(0, 1 - age / 4.6).toFixed(3));
          var rp = Math.min(1, age / 1.1);
          d.ring.setAttribute("r", (2.6 + rp * 12).toFixed(1));
          d.ring.setAttribute("opacity", (age < 1.1 ? (1 - rp) * 0.9 : 0).toFixed(3));
        });
        out.textContent = found;
      });
    });

    // Wi-Fi: a live signal-strength trace (dBm), scrolling like a monitor; noisy with drop-outs before, steady after
    $$("svg.wave").forEach(function (sv) {
      var lb = sv.querySelector(".sig.before"), ab = sv.querySelector(".area.before");
      var la = sv.querySelector(".sig.after"), aa = sv.querySelector(".area.after");
      var lossB = sv.querySelector(".loss-b"), lossA = sv.querySelector(".loss-a");
      var N = 60, STEP = 3, TICK = 110;
      function y(db) { return 46 + (-40 - db) * (124 / 50); }        // -40 dBm at y 46, -90 at y 170 (room for the readout below)
      var B = [], A = [], bState = { v: -60, t: -60, dip: 0 }, aState = { v: -46 };
      function nextB() {
        if (bState.dip > 0) { bState.dip--; bState.t = -86 - Math.random() * 3; }
        else {
          if (Math.random() < 0.045) bState.dip = 4 + Math.floor(Math.random() * 6);      // a drop-out
          bState.t += (Math.random() - 0.5) * 7; bState.t = Math.max(-72, Math.min(-52, bState.t));
        }
        bState.v += (bState.t - bState.v) * 0.38 + (Math.random() - 0.5) * 3.2;
        return bState.v;
      }
      function nextA() { aState.v += (-46 - aState.v) * 0.2 + (Math.random() - 0.5) * 1.1; return aState.v; }
      for (var i = 0; i < N + 2; i++) { B.push(nextB()); A.push(nextA()); }
      var lastTick = null;
      function draw(frac) {
        var x0 = 0, x1 = 162, sh = frac * STEP;
        function build(arr, xs) {
          var d = "", pts = [];
          for (var k = 0; k < arr.length; k++) pts.push([xs + k * STEP - sh, y(arr[k])]);
          d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
          for (var m = 1; m < pts.length; m++) {                       // soft curve through the samples
            var mx = (pts[m - 1][0] + pts[m][0]) / 2;
            d += " Q" + pts[m - 1][0].toFixed(1) + " " + pts[m - 1][1].toFixed(1) + " " + mx.toFixed(1) + " " + ((pts[m - 1][1] + pts[m][1]) / 2).toFixed(1);
          }
          return { line: d, area: d + " L" + pts[pts.length - 1][0].toFixed(1) + " 200 L" + pts[0][0].toFixed(1) + " 200 Z" };
        }
        var b = build(B, x0), a = build(A, x1);
        lb.setAttribute("d", b.line); ab.setAttribute("d", b.area);
        la.setAttribute("d", a.line); aa.setAttribute("d", a.area);
      }
      liveWhileVisible(sv, function (ts, still) {
        if (still) { draw(0); return; }
        if (lastTick === null) lastTick = ts;
        while (ts - lastTick > TICK) {
          lastTick += TICK; B.shift(); B.push(nextB()); A.shift(); A.push(nextA());
          var lost = B.filter(function (v) { return v < -80; }).length;
          lossB.textContent = Math.round(lost / B.length * 100) + "% loss";
          lossA.textContent = "0% loss";
        }
        draw((ts - lastTick) / TICK);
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

    // segmentation: real devices cabled into a drawn managed switch; each VLAN leaves on its own coloured lane
    $$("svg.topo").forEach(function (sv) {
      var L = sv.querySelector(".links"), N = sv.querySelector(".nodes"), P = sv.querySelector(".pkts");
      var narrow = sv.parentNode.clientWidth < 600;
      var defs = el("defs", {}, sv);
      defs.innerHTML =
        '<linearGradient id="sw-face" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46423c"/><stop offset=".08" stop-color="#2e2b27"/><stop offset=".55" stop-color="#232120"/><stop offset="1" stop-color="#181614"/></linearGradient>' +
        '<linearGradient id="sw-ear" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a5650"/><stop offset=".5" stop-color="#7a756d"/><stop offset="1" stop-color="#4b4741"/></linearGradient>' +
        '<linearGradient id="sw-shield" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9c4b9"/><stop offset="1" stop-color="#8d887f"/></linearGradient>' +
        '<linearGradient id="sw-plug" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1ede4"/><stop offset="1" stop-color="#c8c2b6"/></linearGradient>' +
        '<pattern id="sw-brush" width="4" height="3" patternUnits="userSpaceOnUse"><path d="M0 .5h4" stroke="rgba(255,255,255,.025)" stroke-width="1"/></pattern>' +
        '<filter id="sw-shadow" x="-10%" y="-30%" width="120%" height="180%"><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#291f0f" flood-opacity=".35"/></filter>' +
        '<filter id="tile-shadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#291f0f" flood-opacity=".14"/></filter>' +
        '<filter id="led-glow" x="-200%" y="-200%" width="500%" height="500%"><feGaussianBlur stdDeviation="1.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>';

      // line icons on a 48 box
      var ICON = {
        laptop: '<rect x="8" y="9" width="32" height="22" rx="2.5" class="ic-body"/><rect x="11" y="12" width="26" height="16" rx="1" class="ic-screen"/><path d="M3 33h42l-3.5 5.5h-35z" class="ic-body"/><path d="M20 35.5h8" class="ic-line"/>',
        phone: '<rect x="14.5" y="4" width="19" height="40" rx="4.5" class="ic-body"/><rect x="17" y="9" width="14" height="28" rx="1.2" class="ic-screen"/><path d="M21.5 6.6h5" class="ic-line"/><circle cx="24" cy="40.4" r="1.4" class="ic-dot"/>',
        printer: '<path d="M14 17V6h20v11" class="ic-paper"/><path d="M18 10h12M18 13h9" class="ic-line"/><rect x="5" y="16" width="38" height="18" rx="3.5" class="ic-body"/><circle cx="37" cy="21.5" r="1.6" class="ic-ok"/><path d="M13 29h22v14H13z" class="ic-paper"/><path d="M17 34h14M17 38h10" class="ic-line"/>',
        camera: '<path d="M7 33h10M12 33v-6" class="ic-line"/><rect x="5" y="30" width="14" height="6" rx="1.5" class="ic-body"/><path d="M9 11h28l4 4v11H13l-4-4z" class="ic-body"/><path d="M7 9h32" class="ic-line"/><circle cx="38" cy="20.5" r="4.4" class="ic-lens"/><circle cx="38" cy="20.5" r="1.8" class="ic-dot"/><circle cx="16" cy="18.5" r="1.6" class="ic-rec"/>',
        guest: '<path d="M11.5 12.5Q24 1 36.5 12.5" class="ic-wifi"/><path d="M16.5 17Q24 10.5 31.5 17" class="ic-wifi"/><rect x="17" y="21" width="14" height="24" rx="3.2" class="ic-body"/><rect x="19" y="24.5" width="10" height="16" rx="1" class="ic-screen"/>',
        staff: '<rect x="3" y="8" width="18" height="12" rx="2" class="ic-body"/><path d="M9 8V5.5h6V8M3 13h18" class="ic-line"/>',
        cams: '<rect x="5" y="10.5" width="14" height="10" rx="2" class="ic-body"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" class="ic-line"/><circle cx="12" cy="15.5" r="1.4" class="ic-dot"/>',
        globe: '<circle cx="12" cy="12" r="8.5" class="ic-body"/><ellipse cx="12" cy="12" rx="3.8" ry="8.5" class="ic-line"/><path d="M3.5 12h17M5 7.5h14M5 16.5h14" class="ic-line"/>'
      };
      function icon(g, name, x, y, k) {
        var ig = el("g", { class: "ic", transform: "translate(" + x + " " + y + ") scale(" + k + ")" }, g);
        ig.innerHTML = ICON[name];
        return ig;
      }

      var devs = [
        { t: "Staff laptops", s: "Laptops", ic: "laptop", col: 0, lane: 0 },
        { t: "Phones", s: "Phones", ic: "phone", col: 2, lane: 0 },
        { t: "Printers", s: "Printers", ic: "printer", col: 3, lane: 0 },
        { t: "Cameras", s: "Cameras", ic: "camera", col: 4, lane: 1 },
        { t: "Guests", s: "Guests", ic: "guest", col: 6, lane: 2 }
      ];
      var lanes = [
        { t: "Staff network", s: "VLAN 10", ic: "staff", c: tok("--cat6"), cols: [0, 3], tape: "Staff 1-8" },
        { t: "Camera network", s: "VLAN 20", ic: "cams", c: tok("--mustard"), cols: [4, 5], tape: "Cams 9-12" },
        { t: "Guest Wi-Fi", s: "VLAN 30, internet only", ic: "globe", c: tok("--green"), cols: [6, 7], tape: "Guest 13-16" }
      ];

      // the switch is drawn in its own 800 x 112 space and placed with a transform
      var SW = { w: 800, h: 112 }, swX, swY, swK;
      function colX(c) { return 330 + c * 40 + (c >= 4 ? 10 : 0) + (c >= 6 ? 10 : 0); }
      function G(lx, ly) { return [swX + lx * swK, swY + ly * swK]; }
      var portLed = {}, ledAct = [], fwLed, sysLed;
      function drawSwitch(x, y, k) {
        swX = x; swY = y; swK = k;
        var g = el("g", { class: "switch", transform: "translate(" + x + " " + y + ") scale(" + k + ")", filter: "url(#sw-shadow)" }, N);
        el("rect", { x: 0, y: 0, width: 32, height: SW.h, rx: 2, fill: "url(#sw-ear)" }, g);
        el("rect", { x: SW.w - 32, y: 0, width: 32, height: SW.h, rx: 2, fill: "url(#sw-ear)" }, g);
        [[16, 22], [16, 90], [SW.w - 16, 22], [SW.w - 16, 90]].forEach(function (p) {
          el("rect", { x: p[0] - 7, y: p[1] - 4, width: 14, height: 8, rx: 4, fill: "#141210" }, g);
        });
        el("rect", { x: 30, y: 0, width: SW.w - 60, height: SW.h, rx: 1.5, fill: "url(#sw-face)" }, g);
        el("rect", { x: 30, y: 0, width: SW.w - 60, height: SW.h, fill: "url(#sw-brush)" }, g);
        el("path", { d: "M31 .8H" + (SW.w - 31), stroke: "rgba(255,255,255,.22)", "stroke-width": 1.2 }, g);
        el("path", { d: "M31 " + (SW.h - .6) + "H" + (SW.w - 31), stroke: "rgba(0,0,0,.6)", "stroke-width": 1.2 }, g);
        var t1 = el("text", { x: 52, y: 38, class: "sw-brand" }, g); t1.textContent = "SNS-16";
        var t2 = el("text", { x: 52, y: 54, class: "sw-model" }, g); t2.textContent = "Managed switch";
        var t3 = el("text", { x: 52, y: 66, class: "sw-model" }, g); t3.textContent = "+ firewall";
        [["PWR", "#4fd17a"], ["SYS", "#4fd17a"], ["FW", "#5b8be6"]].forEach(function (s, i) {
          var cx = 58 + i * 30;
          var led = el("circle", { cx: cx, cy: 84, r: 3.4, fill: s[1], filter: "url(#led-glow)" }, g);
          var lt = el("text", { x: cx, y: 100, class: "sw-silk", "text-anchor": "middle" }, g); lt.textContent = s[0];
          if (i === 1) sysLed = led; if (i === 2) fwLed = led;
        });
        var plugged = {};
        devs.forEach(function (d) { plugged[d.col * 2] = true; });
        for (var c = 0; c < 8; c++) {
          for (var r = 0; r < 2; r++) {
            var px = colX(c), py = r ? 54 : 22, n = c * 2 + r;
            el("rect", { x: px - 1.5, y: py - 1.5, width: 35, height: 27, rx: 1.5, fill: "url(#sw-shield)" }, g);
            if (plugged[n]) {
              el("rect", { x: px, y: py, width: 32, height: 24, rx: 1, fill: "url(#sw-plug)" }, g);
              el("rect", { x: px + 10, y: py + 15, width: 12, height: 6, rx: 1, fill: "#a9a296" }, g);
            } else {
              el("path", { d: "M" + px + " " + py + "h32v19h-10v5h-12v-5h-10z", fill: "#090807" }, g);
              el("path", { d: "M" + (px + 6) + " " + (py + 3.5) + "h20", stroke: "#b8963f", "stroke-width": 1.4, "stroke-dasharray": "1.2 1.3" }, g);
            }
            var ly = r ? 82 : 15;
            var lk = el("rect", { x: px + 3, y: ly, width: 6, height: 3.4, rx: .8, fill: plugged[n] ? "#4fd17a" : "#1d2a20" }, g);
            var ac = el("rect", { x: px + 23, y: ly, width: 6, height: 3.4, rx: .8, fill: "#e9a32b", opacity: plugged[n] ? .25 : 0 }, g);
            if (plugged[n]) { lk.setAttribute("filter", "url(#led-glow)"); portLed[n] = ac; ledAct.push(ac); }
            var pn = el("text", { x: px + 16, y: r ? 96 : 11, class: "sw-silk code", "text-anchor": "middle" }, g);
            pn.textContent = n + 1;
            if (r === 1) pn.setAttribute("y", 97);
          }
        }
        // port-group label tape, the same tape as the section headings
        lanes.forEach(function (ln) {
          var x0 = colX(ln.cols[0]) - 2, x1 = colX(ln.cols[1]) + 34;
          el("rect", { x: x0, y: 100, width: x1 - x0, height: 9, fill: ln.c }, g);
          var tt = el("text", { x: (x0 + x1) / 2, y: 107, class: "sw-tape", "text-anchor": "middle" }, g); tt.textContent = ln.tape;
        });
        // uplinks
        var sfpX = [690, 724];
        sfpX.forEach(function (sx, i) {
          sx += 4;
          el("rect", { x: sx, y: 30, width: 26, height: 18, rx: 1, fill: "url(#sw-shield)" }, g);
          el("rect", { x: sx + 3, y: 33, width: 20, height: 12, fill: "#0b0a09" }, g);
          el("rect", { x: sx + 10, y: 52, width: 6, height: 3.4, rx: .8, fill: i ? "#1d2a20" : "#4fd17a", filter: i ? null : "url(#led-glow)" }, g);
          var st = el("text", { x: sx + 13, y: 25, class: "sw-silk code", "text-anchor": "middle" }, g); st.textContent = "SFP " + (17 + i);
        });
      }
      function tile(x, y, w, h, d, k, small) {
        var g = el("g", { class: "node dev" }, N);
        el("rect", { x: x, y: y, width: w, height: h, rx: 10, class: "tile-bg", filter: "url(#tile-shadow)" }, g);
        icon(g, d.ic, x + w / 2 - 24 * k, y + (small ? 7 : 10), k);
        var t = el("text", { x: x + w / 2, y: y + h - (small ? 10 : 14), "text-anchor": "middle", class: small ? "lbl sm" : "lbl" }, g);
        t.textContent = small ? d.s : d.t;
        return g;
      }
      function laneCard(x, y, w, h, ln, small) {
        var g = el("g", { class: "node lane" }, N);
        el("rect", { x: x, y: y, width: w, height: h, rx: 8, class: "tile-bg", filter: "url(#tile-shadow)" }, g);
        el("rect", { x: x, y: y, width: w, height: 5, rx: 2.5, fill: ln.c }, g);
        var ic = icon(g, ln.ic, small ? x + w / 2 - 11 : x + 16, small ? y + 12 : y + h / 2 - 9, small ? .92 : 1);
        ic.setAttribute("style", "--ic:" + ln.c);
        var t = el("text", { x: small ? x + w / 2 : x + 52, y: small ? y + 54 : y + h / 2 - 3, class: small ? "lbl sm b" : "lbl b", "text-anchor": small ? "middle" : "start" }, g);
        t.textContent = small ? ln.t.replace(" network", "") : ln.t;
        var s = el("text", { x: small ? x + w / 2 : x + 52, y: small ? y + 72 : y + h / 2 + 15, class: "sub", "text-anchor": small ? "middle" : "start" }, g);
        // the VLAN id is code-like (slashed zero); the words after it stay in the body face
        var txt = small ? ln.s.replace(", internet only", "") : ln.s, mv = /^(VLAN \d+)(.*)$/.exec(txt);
        if (mv) { el("tspan", { class: "code" }, s).textContent = mv[1]; if (mv[2]) s.appendChild(document.createTextNode(mv[2])); }
        else s.textContent = txt;
      }

      var ins = [], outs = [], blockAt;
      if (!narrow) {
        sv.setAttribute("viewBox", "0 0 960 472");
        drawSwitch(80, 196, 1);
        devs.forEach(function (d, i) {
          var cx = 96 + i * 192;
          var p = G(colX(d.col) + 16, 20);
          ins.push(el("path", { d: "M" + cx + " 104 C" + cx + " 160 " + p[0] + " 150 " + p[0] + " " + p[1] }, L));
          tile(cx - 72, 8, 144, 96, d, 1);
        });
        lanes.forEach(function (ln, j) {
          var cx = 200 + j * 280, a = G((colX(ln.cols[0]) + colX(ln.cols[1]) + 32) / 2, 109);
          outs.push(el("path", { class: "vl", d: "M" + a[0] + " " + a[1] + " C" + a[0] + " 350 " + cx + " 340 " + cx + " 392", style: "stroke:" + ln.c }, L));
          laneCard(cx - 110, 392, 220, 72, ln);
        });
      } else {
        sv.setAttribute("viewBox", "0 0 360 448");
        sv.style.minWidth = "0";
        sv.classList.add("narrow");
        drawSwitch(4, 196, 352 / 800);
        devs.forEach(function (d, i) {
          var cx = 36 + i * 72;
          var p = G(colX(d.col) + 16, 20);
          ins.push(el("path", { d: "M" + cx + " 80 C" + cx + " 130 " + p[0] + " 140 " + p[0] + " " + p[1] }, L));
          tile(cx - 34, 6, 68, 76, d, .78, true);
        });
        lanes.forEach(function (ln, j) {
          var cx = 62 + j * 118, a = G((colX(ln.cols[0]) + colX(ln.cols[1]) + 32) / 2, 109);
          outs.push(el("path", { class: "vl", d: "M" + a[0] + " " + a[1] + " C" + a[0] + " 300 " + cx + " 290 " + cx + " 344", style: "stroke:" + ln.c }, L));
          laneCard(cx - 54, 344, 108, 96, ln, true);
        });
      }
      blockAt = G(colX(6) + 16, 4);
      $$("path", L).forEach(function (p, i) { p.style.setProperty("--len", Math.ceil(p.getTotalLength())); p.style.setProperty("--i", i); });
      onEnter(sv, function () { sv.classList.add("drawn"); }, "0px 0px -15% 0px");
      if (reduce) return;

      var live = [], nextSpawn = 0, nextBlock = 0, start = null, flicker = 0, notes = [];
      var SPEED = narrow ? 0.16 : 0.24;
      liveWhileVisible(sv, function (ts) {
        if (start === null) { start = ts + 1400; nextBlock = ts + 4200; }
        if (ts > start && ts > nextSpawn && live.length < 12) {
          var i = Math.floor(Math.random() * devs.length), d = devs[i];
          var c = el("circle", { r: narrow ? 3.2 : 4.2, fill: lanes[d.lane].c, class: "pk" }, P);
          live.push({ c: c, a: ins[i], b: outs[d.lane], la: ins[i].getTotalLength(), lb: outs[d.lane].getTotalLength(), t0: ts, port: d.col * 2 });
          nextSpawn = ts + 300 + Math.random() * 320;
        }
        // now and then a guest tries to reach the staff side and the firewall drops it
        if (ts > nextBlock) {
          var gi = 4, gc = el("circle", { r: narrow ? 3.2 : 4.2, fill: "#2c8a4c", class: "pk" }, P);
          live.push({ c: gc, a: ins[gi], la: ins[gi].getTotalLength(), t0: ts, port: devs[gi].col * 2, blocked: true });
          nextBlock = ts + 5200 + Math.random() * 2400;
        }
        live = live.filter(function (k) {
          var d = (ts - k.t0) * SPEED, pt = null;
          if (d < k.la) { pt = k.a.getPointAtLength(d); }
          else if (k.blocked) {
            k.c.remove();
            var ring = el("circle", { cx: blockAt[0], cy: blockAt[1] + 8 * swK, r: 4, class: "deny" }, P);
            // narrow: the larger phone label is kept inside the drawing's right edge
            var tx = el("text", { x: narrow ? Math.min(blockAt[0], 264) : blockAt[0], y: blockAt[1] - 10 * swK - 4, class: "deny-t", "text-anchor": "middle" }, P);
            tx.textContent = "Guest to staff: blocked";
            notes.push({ ring: ring, tx: tx, t0: ts });
            fwLed.setAttribute("fill", tok("--red-lit")); setTimeout(function () { fwLed.setAttribute("fill", "#5b8be6"); }, 600);
            return false;
          }
          else if (d < k.la + 40) { k.c.setAttribute("opacity", 0); if (portLed[k.port]) portLed[k.port].setAttribute("opacity", 1); }
          else if (d < k.la + 40 + k.lb) { pt = k.b.getPointAtLength(d - k.la - 40); k.c.setAttribute("opacity", 1); }
          else { k.c.remove(); return false; }
          if (pt) { k.c.setAttribute("cx", pt.x.toFixed(1)); k.c.setAttribute("cy", pt.y.toFixed(1)); }
          return true;
        });
        notes = notes.filter(function (n) {
          var a = (ts - n.t0) / 1600;
          if (a >= 1) { n.ring.remove(); n.tx.remove(); return false; }
          n.ring.setAttribute("r", (4 + a * 18 * (narrow ? .6 : 1)).toFixed(1));
          n.ring.setAttribute("opacity", (1 - a).toFixed(2));
          n.tx.setAttribute("opacity", (a < .15 ? a / .15 : a > .7 ? (1 - a) / .3 : 1).toFixed(2));
          return true;
        });
        // activity lights: fade back, with the odd background flicker like a real switch
        if (ts > flicker) { var l = ledAct[Math.floor(Math.random() * ledAct.length)]; l.setAttribute("opacity", .9); flicker = ts + 90 + Math.random() * 220; }
        ledAct.forEach(function (l) { var o = +l.getAttribute("opacity"); if (o > .25) l.setAttribute("opacity", Math.max(.25, o - .07).toFixed(2)); });
        sysLed.setAttribute("opacity", (Math.sin(ts / 520) > 0 ? 1 : .35));
      });
    });

    // terms: contents rail marks the clause you are reading and fills as you go
    $$(".terms").forEach(function (t, ti) {
      var links = $$(".toc a", t), clauses = $$(".clause", t), bar = t.querySelector(".toc-bar");
      // phones and tablets (no rail beside the text): a small bar under the header says which section you are in;
      // tapping it goes back to the contents with that section's link focused
      var toc = t.querySelector(".toc"), grid = t.querySelector(".doc-grid"), now = null, nowB = null;
      if (toc && grid && links.length) {
        if (!toc.id) toc.id = "toc-" + ti;
        now = document.createElement("button");
        now.type = "button"; now.className = "toc-now tape tape--ink"; now.setAttribute("aria-controls", toc.id);
        now.innerHTML = "<span>On this page</span> <b></b>";
        nowB = now.querySelector("b");
        grid.parentNode.insertBefore(now, grid);
        now.addEventListener("click", function () {
          var on = toc.querySelector("a.on") || links[0];
          toc.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
          setTimeout(function () { try { on.focus({ preventScroll: true, focusVisible: true }); } catch (e) { on.focus(); } }, reduce ? 0 : 450);
        });
      }
      function update() {
        var line = window.innerHeight * 0.35, cur = 0;
        clauses.forEach(function (c, i) { if (c.getBoundingClientRect().top < line) cur = i; });
        if (now) {
          var lt = links[cur] && links[cur].lastChild;
          nowB.textContent = lt ? lt.textContent.trim() : "";
          var past = toc.getBoundingClientRect().bottom < 0 && t.querySelector(".doc").getBoundingClientRect().bottom > window.innerHeight * 0.5;
          now.classList.toggle("show", past);
        }
        links.forEach(function (a, i) { a.classList.toggle("on", i === cur); if (i === cur) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
        clauses.forEach(function (c, i) { c.classList.toggle("on", i === cur); });
        var doc = t.querySelector(".doc").getBoundingClientRect();
        var p = Math.max(0, Math.min(1, (line - doc.top) / Math.max(1, doc.height - line * 0.6)));
        if (bar) bar.style.setProperty("--p", p.toFixed(3));
      }
      var queued = false;
      listen(window, "scroll", function () { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; update(); }); } }, { passive: true });
      listen(window, "resize", update);
      update();
    });

    // process walkthrough: the step follows how far you have scrolled through the pinned section
    $$("[data-stepper]").forEach(function (st) {
      var steps = $$(".stp", st), groups = $$(".proc .ps", st), count = st.querySelector(".stepper-count b"), meter = st.querySelector(".stepper-meter");
      var svg = st.querySelector(".proc");
      // phones: each step gets its own copy of its drawing, played as it scrolls in
      steps.forEach(function (li, i) {
        var box = document.createElement("div"); box.className = "stp-art"; box.setAttribute("aria-hidden", "true");
        var c = svg.cloneNode(false); c.innerHTML = svg.querySelector("defs").outerHTML.replace(/id="heat-(g|r)"/g, 'id="heat-$1-' + i + '"');
        var g = groups[i].cloneNode(true);
        g.innerHTML = g.innerHTML.replace(/url\(#heat-(g|r)\)/g, "url(#heat-$1-" + i + ")");
        c.appendChild(g); box.appendChild(c); li.querySelector("div").appendChild(box);
        // the crop changes the drawing's height: do it as soon as Overpass is in (the fallback face is wider, so the crop fits
        // the real letters), while the steps are still below the fold, not as each one scrolls in (that shifted the page)
        var fontsIn = document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(), cropped = false;
        function crop() {
          if (cropped) return;
          try {                                   // crop to this drawing so it fills the phone width
            var sh = g.querySelector(":scope > .sheet");   // a paper sheet: frame the sheet itself, evenly (the stamp may overhang)
            var bb = sh ? sh.getBBox() : g.getBBox(), pad = sh ? 16 : 10, padB = sh ? 16 : 36;   // more room below for a caption's descenders
            var x0 = Math.max(0, bb.x - pad), y0 = Math.max(0, bb.y - pad);
            var x1 = Math.min(480, bb.x + bb.width + pad), y1 = Math.min(400, bb.y + bb.height + padB);
            if (bb.width > 40) { c.setAttribute("viewBox", x0 + " " + y0 + " " + (x1 - x0) + " " + (y1 - y0)); cropped = true; }
          } catch (e) {}   // not rendered (desktop hides these): measured when it scrolls in instead
        }
        fontsIn.then(crop);
        onEnter(box, function () { fontsIn.then(function () { crop(); g.classList.add("on"); }); }, "0px 0px -20% 0px");
      });
      var wide = window.matchMedia("(min-width: 961px)"), cur = -1;
      function set(i) {
        if (i === cur) return; cur = i;
        steps.forEach(function (s, k) { s.classList.toggle("on", k === i); });
        groups.forEach(function (g, k) { g.classList.toggle("on", k === i); });
        if (count) count.textContent = "0" + (i + 1);
      }
      function update() {
        if (!wide.matches) { set(-1); groups.forEach(function (g) { g.classList.add("on"); }); return; }
        var r = st.getBoundingClientRect(), span = st.offsetHeight - window.innerHeight;
        var p = Math.max(0, Math.min(.999, -r.top / Math.max(1, span)));
        set(Math.floor(p * steps.length));
        if (meter) meter.style.setProperty("--p", Math.max(.04, p).toFixed(3));
      }
      var q = false;
      listen(window, "scroll", function () { if (!q) { q = true; requestAnimationFrame(function () { q = false; update(); }); } }, { passive: true });
      listen(window, "resize", update);
      update();
    });

    // questions open and close with a height glide instead of a jump
    $$(".faq details").forEach(function (d) {
      var sum = d.querySelector("summary"), body = d.querySelector("summary + *");
      if (!sum || !body || reduce) return;
      sum.addEventListener("click", function (e) {
        e.preventDefault();
        if (d.dataset.busy) return;
        d.dataset.busy = "1";
        if (!d.open) {
          d.open = true;
          var h = body.scrollHeight;
          body.animate([{ height: "0px", opacity: 0 }, { height: h + "px", opacity: 1 }], { duration: 380, easing: "cubic-bezier(.22,.8,.24,1)" })
            .onfinish = function () { delete d.dataset.busy; };
        } else {
          var h2 = body.scrollHeight;
          var an = body.animate([{ height: h2 + "px", opacity: 1 }, { height: "0px", opacity: 0 }], { duration: 300, easing: "cubic-bezier(.22,.8,.24,1)", fill: "forwards" });
          an.onfinish = function () { d.open = false; an.cancel(); delete d.dataset.busy; };   // close first, then drop the held frame: never a frame at full height
        }
      });
    });

    // principles: their marks draw in once the grid arrives
    $$(".principles").forEach(function (u) {
      $$(".pr", u).forEach(function (li, k) {
        li.style.setProperty("--k", k);
        $$(".pr-ic *", li).forEach(function (n) { n.setAttribute("pathLength", "1"); });
      });
      onEnter(u, function () { u.classList.add("in"); });
    });

    // work history: the screen shows the job you are reading.
    // Each scene is built into whatever <svg> holds its group (g.jv[data-i]); rigJobs returns one frame function per scene.
    function rigJobs(svg) {
      var R = {};
      var g0 = svg.querySelector('.jv[data-i="0"]'), g1 = svg.querySelector('.jv[data-i="1"]'), g2 = svg.querySelector('.jv[data-i="2"]');
      // 0: ports coming up one by one in a closet
      if (g0) (function () {
        var pg = g0.querySelector(".jv-ports"), ports = [];
        for (var r = 0; r < 2; r++) for (var c = 0; c < 12; c++) {
          var x = 34 + c * 21.5 + (c >= 6 ? 6 : 0), y = 62 + r * 34;
          el("rect", { x: x, y: y, width: 16, height: 13, rx: 1.5, fill: "#0b0a09", stroke: "#8a857c", "stroke-width": .8 }, pg);
          ports.push(el("rect", { x: x + 5, y: r ? y + 17 : y - 6, width: 6, height: 3, rx: 1, fill: "#1d2a20" }, pg));
        }
        var num0 = g0.querySelector(".jv-num"), prog = g0.querySelector(".jv-prog");
        R[0] = function (ts, t0, still) {
          if (still) { ports.forEach(function (l) { l.setAttribute("fill", "#4fd17a"); }); num0.textContent = 24; prog.setAttribute("width", 280); return; }
          var e = (ts - t0) / 1000, n = Math.min(24, Math.floor(e * 4.2));
          ports.forEach(function (l, k) { l.setAttribute("fill", k < n ? "#4fd17a" : "#1d2a20"); l.setAttribute("opacity", k < n && Math.random() < .03 ? .45 : 1); });
          num0.textContent = n; prog.setAttribute("width", (280 * n / 24).toFixed(1));
        };
      })();
      // 1: a maintenance window: devices across sites queued, then upgraded and checked
      if (g1) (function () {
        var tg = g1.querySelector(".jv-tickets"), num1 = g1.querySelector(".jv-num");
        var issues = ["Core switch firmware", "Edge switch firmware", "Firewall security patch", "Router OS upgrade", "Access point firmware", "Old switch swapped out", "Config backed up", "Failover tested"];
        var rows = [], made = 0, closed = 0, nextT = 0;
        function addTicket(now) {
          var g = el("g", { class: "jv-tk" }, tg);
          el("rect", { class: "bg", x: 20, y: 0, width: 280, height: 26, rx: 3 }, g);
          var id = el("text", { class: "id", x: 30, y: 17 }, g); id.textContent = "Site " + "ABCDEF".charAt(made % 6);
          var tx = el("text", { class: "tk-t", x: 82, y: 17 }, g); tx.textContent = issues[made % issues.length];
          var chip = el("rect", { class: "chip", x: 238, y: 6, width: 54, height: 14, rx: 7, fill: "#e9a32b" }, g);
          var ct = el("text", { class: "chip-t", x: 265, y: 16.5, "text-anchor": "middle" }, g); ct.textContent = "Queued";
          rows.unshift({ g: g, chip: chip, ct: ct, born: now, y: 38, done: false });
          made++;
        }
        R[1] = function (ts, t0, still) {
          if (still) {
            if (!rows.length) for (var k = 0; k < 5; k++) addTicket(0);
            num1.textContent = rows.length;
            rows.forEach(function (r, k) { r.g.setAttribute("transform", "translate(0 " + (38 + k * 31) + ")"); r.chip.setAttribute("fill", "#4fd17a"); r.ct.textContent = "Done"; });
            return;
          }
          if (ts > nextT) { addTicket(ts); nextT = ts + 1500; }
          rows.forEach(function (r, k) {
            r.y += ((38 + k * 31) - r.y) * 0.12;
            r.g.setAttribute("transform", "translate(0 " + r.y.toFixed(1) + ")");
            // the new row comes in on top of the last one: it stays hidden until that row has slid out of its slot
            var clear = (k === 0 && rows[1]) ? rows[1].y - 38 >= 26 : true;
            if (r.shown == null && clear) r.shown = ts;
            r.g.setAttribute("opacity", (r.shown == null ? 0 : Math.min(1, (ts - r.shown) / 300)).toFixed(2));
            if (!r.done && ts - r.born > 1900 + (k * 120)) { r.done = true; r.chip.setAttribute("fill", "#4fd17a"); r.ct.textContent = "Done"; closed++; num1.textContent = closed; }
          });
          while (rows.length > 5) rows.pop().g.remove();
        };
      })();
      // 2: a field network linking up across terrain
      if (g2) (function () {
        var mg = g2.querySelector(".jv-mesh"), st2 = g2.querySelector(".jv-state");
        var nodes = [[52, 138], [118, 70], [196, 118], [268, 58], [262, 158]], links = [[0, 1], [1, 2], [1, 3], [2, 3], [2, 4], [0, 2]];
        var lk = links.map(function (l) {
          var a = nodes[l[0]], b = nodes[l[1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          var p = el("path", { class: "lk", d: "M" + a + "L" + b, "stroke-dasharray": len, "stroke-dashoffset": len }, mg);
          return { p: p, len: len, a: a, b: b };
        });
        var pulses = nodes.map(function (n) { return el("circle", { class: "pl", cx: n[0], cy: n[1], r: 4, opacity: 0 }, mg); });
        var dots = lk.map(function () { return el("circle", { r: 2.2, fill: "#4fd17a", opacity: 0 }, mg); });   // traffic once linked
        nodes.forEach(function (n) {
          el("path", { d: "M" + n[0] + " " + (n[1] - 14) + "V" + (n[1] + 4) + "M" + (n[0] - 5) + " " + (n[1] + 4) + "L" + n[0] + " " + (n[1] - 6) + "L" + (n[0] + 5) + " " + (n[1] + 4), stroke: "#f3ede2", "stroke-width": 1.4, fill: "none" }, mg);
          el("circle", { class: "nd", cx: n[0], cy: n[1] - 14, r: 2.6 }, mg);
        });
        R[2] = function (ts, t0, still) {
          if (still) { lk.forEach(function (k) { k.p.setAttribute("stroke-dashoffset", 0); }); st2.textContent = "up"; return; }
          // links come up once per visit to this job, then stay up and carry traffic (no blinking resets)
          var e2 = (ts - t0) / 1000;
          lk.forEach(function (k, i) {
            var f = Math.max(0, Math.min(1, (e2 - .4 - i * .45) / .6));
            k.p.setAttribute("stroke-dashoffset", (k.len * (1 - f)).toFixed(1));
            var d = dots[i];
            if (f < 1) { d.setAttribute("opacity", 0); return; }
            var ph = ((ts / 1000) * .45 + i * .29) % 1, back = i % 2;
            var u = back ? 1 - ph : ph;
            d.setAttribute("cx", (k.a[0] + (k.b[0] - k.a[0]) * u).toFixed(1));
            d.setAttribute("cy", (k.a[1] + (k.b[1] - k.a[1]) * u).toFixed(1));
            d.setAttribute("opacity", Math.min(1, Math.sin(ph * Math.PI) * 2).toFixed(2));
          });
          st2.textContent = e2 > 3.6 ? "up" : "linking";
          pulses.forEach(function (p, i) {
            var ph = ((ts / 1000) + i * .53) % 3.2 / 3.2;      // a slow, quiet heartbeat per node
            p.setAttribute("r", (4 + ph * 12).toFixed(1)); p.setAttribute("opacity", (e2 > 3.6 ? (1 - ph) * .5 : 0).toFixed(2));
          });
        };
      })();
      return R;
    }
    $$(".job-side").forEach(function (side) {
      var jobs = $$(".jobs .job"), groups = $$(".jv", side), svg = side.querySelector(".jobviz");
      // phones, and screens too short for a screen that follows you: each job gets its own copy of its scene, right under
      // its heading, played as it scrolls in (site.css shows these or the shared screen, never both). Cloned before the
      // scenes are built, so each copy starts clean.
      var stage = side.querySelector(".job-stage");
      if (stage) jobs.forEach(function (job, i) {
        if (!groups[i]) return;
        var box = stage.cloneNode(true);
        box.classList.remove("rv-plate", "in", "at-once");   // the copy is not one of the reveal targets: shown as it is
        box.classList.add("job-stage--inline");
        $$(".jv", box).forEach(function (g) { if (g.getAttribute("data-i") !== String(i)) g.remove(); else g.classList.add("on"); });
        var head = job.querySelector("header");
        if (head) head.parentNode.insertBefore(box, head.nextSibling); else job.appendChild(box);
        var isvg = box.querySelector(".jobviz"), R1 = rigJobs(isvg)[i], started = false, it0 = 0;
        if (!R1) return;
        onEnter(box, function () { started = true; it0 = performance.now(); }, "0px 0px -15% 0px");
        liveWhileVisible(isvg, function (ts, still) {
          if (still) { R1(ts, 0, true); return; }
          if (started) R1(Math.max(ts, it0), it0);   // a frame's timestamp can predate the trigger: never run time backwards
        });
      });
      var cur = -1, t0 = {};
      function set(i) {
        if (i === cur) return; cur = i;
        jobs.forEach(function (j, k) { j.classList.toggle("on", k === i); });
        groups.forEach(function (g, k) { g.classList.toggle("on", k === i); });
        t0[i] = performance.now();
      }
      function pick() {
        var line = window.innerHeight * 0.45, i = 0;
        jobs.forEach(function (j, k) { if (j.getBoundingClientRect().top < line) i = k; });
        set(i);
      }
      var q = false;
      listen(window, "scroll", function () { if (!q) { q = true; requestAnimationFrame(function () { q = false; pick(); }); } }, { passive: true });
      pick();
      var R = rigJobs(svg);
      liveWhileVisible(svg, function (ts, still) {
        if (still) { [0, 1, 2].forEach(function (k) { if (R[k]) R[k](ts, 0, true); }); return; }
        if (R[cur]) R[cur](Math.max(ts, t0[cur]), t0[cur]);
      });
    });

    // contact: Pacific clock, business-day state and the latest reply date
    (function () {
      var clock = document.getElementById("stClock");
      if (!clock) return;
      var day = document.getElementById("stDay"), by = document.getElementById("stBy");
      function pacific(d) {
        var parts = {};
        new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "numeric", day: "numeric", weekday: "short" })
          .formatToParts(d).forEach(function (p) { parts[p.type] = p.value; });
        return { y: +parts.year, m: +parts.month, d: +parts.day, wd: parts.weekday };
      }
      function tick() {
        var now = new Date();
        clock.textContent = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", weekday: "short" }).format(now);
        var p = pacific(now), weekend = p.wd === "Sat" || p.wd === "Sun";
        day.textContent = weekend ? "Weekend" : "Business day";
        var dt = new Date(Date.UTC(p.y, p.m - 1, p.d, 12)), n = 0;
        while (n < 3) { dt.setUTCDate(dt.getUTCDate() + 1); var w = dt.getUTCDay(); if (w !== 0 && w !== 6) n++; }
        by.textContent = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }).format(dt);
      }
      tick(); setInterval(tick, 15000);
    })();
    $$(".copy[data-copy]").forEach(function (b) {
      var label = b.textContent;
      b.addEventListener("click", function () {
        function done() {
          b.textContent = "Copied"; b.classList.add("done");
          setTimeout(function () { b.textContent = label; b.classList.toggle("done", false); }, 1800);
        }
        // no clipboard access (permission, older iOS): select the address so it can be copied by hand, and say how
        function fallback() {
          var t = b.parentNode.querySelector("a span") || b.parentNode.querySelector("a");
          try { if (t) window.getSelection().selectAllChildren(t); } catch (e) {}
          b.textContent = coarse ? "Press and hold to copy" : "Address selected";
          setTimeout(function () { b.textContent = label; }, 2400);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(b.getAttribute("data-copy")).then(done, fallback);
        else fallback();
      });
    });
    (function () {
      var ta = document.getElementById("message"), out = document.getElementById("msgCount");
      if (!ta || !out) return;
      var bar = ta.parentNode.querySelector(".meter i");
      function upd() { out.textContent = ta.value.length; bar.style.setProperty("--m", Math.min(1, ta.value.length / 4000)); }
      ta.addEventListener("input", upd); upd();
    })();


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
      // phones: opening a service closes the open one above it; the page is moved by the same amount, so the row you
      // tapped stays under your finger, and the new answer glides open (as the FAQ does)
      function glide(panel) {
        if (reduce || !panel || !panel.animate) return;
        var h = panel.scrollHeight;
        panel.style.overflow = "hidden";
        panel.animate([{ height: "0px", opacity: 0 }, { height: h + "px", opacity: 1 }], { duration: 380, easing: "cubic-bezier(.22,.8,.24,1)" })
          .onfinish = function () { panel.style.overflow = ""; };
      }
      btns.forEach(function (b, i) {
        b.addEventListener("click", function () {
          if (wide.matches) { show(i); return; }
          var y0 = b.getBoundingClientRect().top;
          if (b.getAttribute("aria-expanded") === "true") { b.setAttribute("aria-expanded", "false"); return; }
          show(i);
          var dy = b.getBoundingClientRect().top - y0;
          if (Math.abs(dy) > 1) window.scrollBy({ top: dy, left: 0, behavior: "instant" });
          glide(b.nextElementSibling);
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
        var p = Math.max(0, Math.min(1, (vh * 0.95 - r.top) / (vh * 0.3)));
        var ws = f.children, n = Math.round(p * ws.length);
        for (var i = 0; i < ws.length; i++) ws[i].classList.toggle("on", i < n);
      });
    }
    if (fills.length) { listen(window, "scroll", function () { requestAnimationFrame(fillUpdate); }, { passive: true }); fillUpdate(); }

    // the name at the foot of the page rises into place
    $$(".wordmark").forEach(function (w) { onEnter(w, function () { w.classList.add("in"); }, "0px 0px 0px 0px"); });

    /* ---------------- home: the bundle dresses itself, and its orange cable becomes the run ---------------- */
    var svg = bundleSvg;
    if (!svg) return;
    var NS = "http://www.w3.org/2000/svg";
    // colours mirror the site.css tokens (--cat6, --cat6-dark, --yellow, --orange, --orange-dark, --orange-hi, --green, --green-dark; the white one reads --label-white)
    var cables = [
      { c: "#1f5bd0", d: "#163f93", h: "#5b8be6" },
      { c: "#1f5bd0", d: "#163f93", h: "#5b8be6" },
      { c: "#f1bf2a", d: "#b88a0c", h: "#f8d76e" },
      { c: "#e46c17", d: "#a94a0a", h: "#f89157" },
      { c: "#2c8a4c", d: "#1c5e32", h: "#55ad72" },
      { c: tok("--label-white"), d: "#9a8f7e", h: "#ffffff" }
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
      linkPaths[2].setAttribute("stroke", "#f89157");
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
    listen(window, "resize", drawLink);

    /* ---------------- before / after: the same closet, tangled and dressed ---------------- */
    $$("[data-compare]").forEach(function (box) {
      // two renders of the same closet from the same camera: tangled, then dressed and labeled
      function photo(layer, name, alt) {
        var im = document.createElement("img");
        im.src = "/assets/site/closet-" + name + ".webp";
        im.srcset = "/assets/site/closet-" + name + "-900.webp 900w, /assets/site/closet-" + name + ".webp 1800w";
        im.sizes = "(max-width: 700px) 100vw, 1110px";
        im.width = 1800; im.height = 1125; im.alt = alt; im.decoding = "async"; im.draggable = false;
        layer.insertBefore(im, layer.firstChild);
      }
      photo(box.querySelector(".cmp-before"), "before", "");
      photo(box.querySelector(".cmp-after"), "after", "");
      var range = box.querySelector(".cmp-range"), touched = false;
      function set(v) { box.style.setProperty("--x", v + "%"); }
      range.addEventListener("input", function () { touched = true; set(range.value); });
      // touch: the whole photo is the slider. iOS only moves a range from its own small thumb, so a swipe across the photo
      // or a tap on it moves the divider here (the range stays for the keyboard and screen readers; on coarse pointers CSS
      // lets touches through to the box). A swipe up or down still scrolls the page (touch-action: pan-y on .compare).
      var down = null, dragging = false;
      function fromX(e) {
        var r = box.getBoundingClientRect(), v = Math.max(0, Math.min(100, (e.clientX - r.left) / r.width * 100));
        touched = true; range.value = v; set(v.toFixed(2));
      }
      box.addEventListener("pointerdown", function (e) {
        if (e.pointerType === "mouse") return;
        down = { x: e.clientX, y: e.clientY, id: e.pointerId }; dragging = false;
      });
      box.addEventListener("pointermove", function (e) {
        if (!down || e.pointerId !== down.id) return;
        // a sideways drag moves the divider; a vertical one is the page scrolling (the browser then cancels this pointer)
        if (!dragging && Math.abs(e.clientX - down.x) > 6 && Math.abs(e.clientX - down.x) > Math.abs(e.clientY - down.y)) {
          dragging = true; try { box.setPointerCapture(e.pointerId); } catch (err) {}
        }
        if (dragging) fromX(e);
      });
      box.addEventListener("pointerup", function (e) {
        if (down && !dragging && Math.abs(e.clientX - down.x) < 8 && Math.abs(e.clientY - down.y) < 8) fromX(e);   // a tap jumps there
        down = null; dragging = false;
      });
      box.addEventListener("pointercancel", function () { down = null; dragging = false; });
      if (reduce) return;
      onEnter(box, function () {               // one gentle sweep to show it moves
        var t0 = performance.now(), D = 2600;
        (function f(ts) {
          if (touched) return;
          var x = Math.min(1, (ts - t0) / D);
          var v = 28 + Math.sin(x * Math.PI * 2) * 20 * (1 - x * 0.2);
          set(v.toFixed(2)); range.value = v;
          if (x < 1) requestAnimationFrame(f); else { set(28); range.value = 28; }
        })(t0);
      }, "0px 0px -25% 0px");
    });
  }
  initPage();

  /* ---------------- phones: the nav is one sideways row; keep the current page's tab in view ---------------- */
  var navStrip = document.querySelector(".top .nav");
  function tabInView(smooth) {
    var nav = navStrip, cur = nav && nav.querySelector('[aria-current="page"]');
    if (!nav || !cur || nav.scrollWidth <= nav.clientWidth) return;
    var prev = cur.previousElementSibling;                // show the tab before it whole, never a sliver
    var max = nav.scrollWidth - nav.clientWidth, want = Math.max(0, (prev ? prev.offsetLeft : cur.offsetLeft) - nav.offsetLeft);
    if (want > max) {
      // the strip ends before that tab can reach the left edge: scroll to the end, unless that leaves a sliver of a tab
      // at the left; then start on that tab, whole, as long as the current one still shows in full
      want = max;
      var tabs = Array.prototype.slice.call(nav.children), curR = cur.offsetLeft - nav.offsetLeft + cur.offsetWidth;
      tabs.forEach(function (t) {
        var s0 = t.offsetLeft - nav.offsetLeft, s1 = s0 + t.offsetWidth;
        if (s0 < max && s1 > max && s1 - max < 40 && curR - s0 + 6 <= nav.clientWidth - 24) want = Math.max(0, s0 - 6);
      });
    }
    if (smooth && !reduce && nav.scrollTo) nav.scrollTo({ left: want, behavior: "smooth" });
    else nav.scrollLeft = want;
  }
  if (navStrip && navStrip.scrollWidth > navStrip.clientWidth) {
    tabInView(false);
    var navEdge = function () { navStrip.classList.toggle("scrolled", navStrip.scrollLeft > 4); navStrip.classList.toggle("at-end", navStrip.scrollLeft >= navStrip.scrollWidth - navStrip.clientWidth - 2); };
    navStrip.addEventListener("scroll", navEdge, { passive: true }); navEdge();
  }

  /* ---------------- moving between pages ----------------
     The reading pages (home, services, credibility, terms, policies) share one header, one ground and this one script, so a
     link between them swaps only the page itself: the header, the moving ground and the smooth scroll stay alive, the
     orange tape slides to the new tab and the page glides across in the direction of travel. The next page is fetched
     as soon as the pointer reaches a link (and the header's pages once this one is idle), so the swap does not wait.
     Pages with scripts of their own (contact, the client portal) load the ordinary way, after the same glide out; there,
     browsers with cross-page view transitions finish the move in CSS, and the others use html.pt (site.css).
     Without script every link is an ordinary link. */
  (function () {
    var mainEl = document.querySelector("main#main"), footEl = document.querySelector("footer.foot");
    if (!mainEl || !footEl || !window.fetch || !window.DOMParser || !history.pushState || !window.Promise || !mainEl.animate) return;
    var narrow = window.matchMedia("(max-width: 700px)");
    // what a page loads besides its content: two pages swap in place only when this is the same for both
    function kit(d) {
      return $$("head script, head style, head link[rel='stylesheet'], body script", d).map(function (n) {
        return n.tagName + ":" + (n.getAttribute("src") || n.getAttribute("href") || n.textContent.trim());
      }).join("\n");
    }
    function bare(u) { var x = new URL(u, location.href); x.hash = ""; return x.href; }
    var shown = bare(location.href);
    // what this page loads, read from this page's own markup as sent (fetched again, normally from the browser cache),
    // not from the live page, where a browser extension may have added a style or script of its own
    var KITP = null;
    function baseKit() {
      return KITP || (KITP = fetch(shown, { credentials: "same-origin" }).then(function (r) {
        if (!r.ok) return null;
        return r.text().then(function (t) { return kit(new DOMParser().parseFromString(t, "text/html")); });
      }).catch(function () { return null; }).then(function (k) { return k || kit(document); }));
    }

    // fetched pages, by address: a promise of { url, doc, soft }, or of null when the page must load the ordinary way
    var pages = new Map();
    function fetchPage(u) {
      var key = bare(u), hit = pages.get(key);
      if (hit && Date.now() - hit.t < 600000) return hit.p;
      var p = fetch(key, { credentials: "same-origin" }).then(function (r) {
        var ct = r.headers.get("content-type") || "";
        if (!r.ok || ct.indexOf("text/html") === -1) return null;
        var url = r.url || key;
        if (new URL(url).origin !== location.origin) return null;
        return r.text().then(function (t) {
          var d = new DOMParser().parseFromString(t, "text/html");
          var fit = !d.documentElement.classList.contains("p-portal") && !!d.querySelector("main#main") && !!d.querySelector("footer.foot");
          return baseKit().then(function (K) { return { url: url, doc: d, soft: fit && kit(d) === K }; });
        });
      }).catch(function () { pages.delete(key); return null; });
      pages.set(key, { p: p, t: Date.now() });
      if (pages.size > 12) pages.delete(pages.keys().next().value);
      return p;
    }
    // a link this can follow: same site, an ordinary page, opened here with a plain click
    function follow(a, e) {
      if (!a || !(a instanceof HTMLAnchorElement) || !a.href) return null;
      if (e && (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return null;
      if ((a.target && a.target !== "_self") || a.hasAttribute("download") || /\bexternal\b/.test(a.rel || "")) return null;
      var u = new URL(a.href, location.href);
      if (u.origin !== location.origin || !/^https?:$/.test(u.protocol)) return null;
      if (/\.(pdf|png|jpe?g|webp|gif|svg|ico|zip|xml|txt|json|webmanifest)$/i.test(u.pathname)) return null;
      return u;
    }

    // the header tab a page belongs under: the longest tab address its path starts with (terms and policies: Resources)
    function tabs() { return navStrip ? $$("a.tape:not(.login)", navStrip) : []; }
    function tabFor(path) {
      if (path === "/" || path === "/index.html") path = "/home/";
      var best = null, len = 0;
      tabs().forEach(function (a) {
        var p = new URL(a.href, location.href).pathname;
        if (path.indexOf(p) === 0 && p.length > len) { best = a; len = p.length; }
      });
      return best;
    }
    function currentTab() { return navStrip && navStrip.querySelector('a.tape[aria-current="page"]:not(.login)'); }
    // which way the page travels: toward a tab further right, the content moves left (and back the other way)
    function direction(u) {
      var all = tabs(), a = all.indexOf(currentTab()), b = all.indexOf(tabFor(u.pathname));
      return a < 0 || b < 0 || a === b ? 0 : (b > a ? 1 : -1);
    }
    // the orange tape peels off the old tab and is laid on the new one, from the side it is travelling toward
    function moveTab(u, dir) {
      var to = tabFor(u.pathname), from = currentTab();
      if (!to || to === from) return;
      if (from) { from.style.setProperty("--wo", dir < 0 ? "left" : "right"); from.removeAttribute("aria-current"); }
      to.style.setProperty("--wo", dir < 0 ? "right" : "left"); to.setAttribute("aria-current", "page");
      tabInView(true);
    }
    function setTabsFrom(d) {
      var want = d.querySelector('.top .nav a[aria-current="page"]'), href = want && want.getAttribute("href");
      if (!navStrip) return;
      $$("a", navStrip).forEach(function (a) {
        if (href && a.getAttribute("href") === href) { if (a.getAttribute("aria-current") !== "page") a.setAttribute("aria-current", "page"); }
        else a.removeAttribute("aria-current");
      });
    }
    var tab0 = navStrip && navStrip.querySelector('a[aria-current="page"]'), tabHref = tab0 ? tab0.getAttribute("href") : null;

    // the page leaves: a short fade toward the direction of travel (no wait for the next page: it is usually here already)
    // The fade runs on the compositor, so the swap can start before it ends: the last of the fade carries on while the new
    // page is put in place, and there is no empty frame between the two. leave() resolves when the swap may start (most of
    // the fade); leave().done when the fade has finished (an ordinary page load waits for that).
    var leaving = null, FADE = 180, SWAP_AT = 150;
    function leave(dir) {
      if (leaving) return leaving;
      if (reduce) { leaving = Promise.resolve(); leaving.done = leaving; return leaving; }
      var m = document.querySelector("main#main"), f = document.querySelector("footer.foot");
      var dx = dir * (narrow.matches ? 14 : 26);
      var kf = [{ opacity: 0, transform: dir ? "translate3d(" + (-dx) + "px,0,0)" : "translate3d(0,-8px,0)" }];
      var anims = [m, f].filter(Boolean).map(function (n) { return n.animate(kf, { duration: FADE, easing: "cubic-bezier(.33,0,.4,1)", fill: "forwards" }); });
      leaving = new Promise(function (r) { window.setTimeout(r, SWAP_AT); });
      leaving.done = Promise.all(anims.map(function (a) { return a.finished.catch(function () {}); })).then(function () {});
      return leaving;
    }
    function enter(m, f, dir) {
      if (reduce) return;
      var dx = dir * (narrow.matches ? 14 : 26);
      var kf = [{ opacity: 0, transform: dir ? "translate3d(" + dx + "px,0,0)" : "translate3d(0,12px,0)" }, { opacity: 1, transform: "none" }];
      m.animate(kf, { duration: 460, easing: "cubic-bezier(.22,.8,.24,1)", fill: "backwards" });
      f.animate(kf, { duration: 460, delay: 40, easing: "cubic-bezier(.22,.8,.24,1)", fill: "backwards" });
    }
    // still waiting after a moment (a slow connection): a thin orange line runs under the header
    var bar = document.createElement("i"); bar.className = "nav-wait"; bar.setAttribute("aria-hidden", "true");
    var topEl = document.querySelector("header.top"); if (topEl) topEl.appendChild(bar);
    // the new page's title is read out (the content changed without a page load)
    var say = document.createElement("p"); say.className = "nav-say"; say.setAttribute("aria-live", "polite");
    document.body.appendChild(say);

    function syncHead(d) {
      document.title = d.title;
      $$("meta[name], meta[property], link[rel='canonical']", d.head).forEach(function (n) {
        var sel = n.tagName === "LINK" ? "link[rel='canonical']"
          : n.hasAttribute("name") ? 'meta[name="' + n.getAttribute("name") + '"]' : 'meta[property="' + n.getAttribute("property") + '"]';
        var cur = document.head.querySelector(sel), attr = n.tagName === "LINK" ? "href" : "content";
        if (cur) { if (cur.getAttribute(attr) !== n.getAttribute(attr)) cur.setAttribute(attr, n.getAttribute(attr)); }
        else document.head.appendChild(n.cloneNode(true));
      });
      var rob = document.head.querySelector('meta[name="robots"]');
      if (rob && !d.head.querySelector('meta[name="robots"]')) rob.remove();
    }
    // straight to the top of the new page, or to the place its link names (no smooth scroll: the page is not shown yet)
    function jump(y, hash) {
      var el = null;
      try { el = hash && hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null; } catch (e) {}
      if (lenis) { lenis.resize(); lenis.scrollTo(el || y || 0, { immediate: true, force: true }); return; }
      if (el) el.scrollIntoView({ block: "start", behavior: "instant" });
      else window.scrollTo({ top: y || 0, left: 0, behavior: "instant" });
    }

    // where each history entry was scrolled to, so Back and Forward return to the same place
    var entry = (history.state && history.state.sns) || 1, nextEntry = entry + 1, memo = {};
    // (kept in the entry itself too, once scrolling stops, so a reload or a return after an ordinary page load finds it)
    var keepT = 0, pending = null;
    function remember() {
      if (pending) return;
      memo[entry] = window.scrollY;
      window.clearTimeout(keepT);
      keepT = window.setTimeout(function () {
        var st = history.state;
        if (!pending && st && st.sns === entry && bare(location.href) === shown) keep();
      }, 400);
    }
    window.addEventListener("scroll", remember, { passive: true });
    function keepNow() {
      window.clearTimeout(keepT);
      var st = history.state;
      if (!pending && st && st.sns === entry && bare(location.href) === shown) keep();
    }
    // into the entry, and into the tab's storage as well: on a reload Chrome keeps no history change made while leaving
    function keep() {
      var y = window.scrollY;
      try { history.replaceState({ sns: entry, y: y }, ""); } catch (e) {}
      try { sessionStorage.setItem("sns-at", JSON.stringify({ u: shown, e: entry, y: y })); } catch (e) {}
    }
    window.addEventListener("pagehide", keepNow);

    var seq = 0, swaps = 0;
    function frame() { return new Promise(function (r) { window.requestAnimationFrame(function () { r(); }); }); }
    function go(href, o) {
      if (o.push) keepNow();
      var my = ++seq, u = new URL(href, location.href), dir = direction(u), quiet = !!o.instant;
      pending = { push: !!o.push };
      moveTab(u, dir);
      var out = quiet ? Promise.resolve() : leave(dir);
      if (quiet) out.done = out;
      var slow = window.setTimeout(function () { if (my === seq) doc.classList.add("nav-waiting"); }, 280);
      fetchPage(u.href).then(function (pg) {
        if (my !== seq) return;
        if (!pg || !pg.soft) return out.done.then(function () { if (my === seq) hardGo(u.href); });
        // once the fade has started (a frame later, so building the page never holds it up), the new page is built and its
        // first picture loads while the old page is still fading
        return frame().then(function () {
          if (my !== seq) return;
          var m = document.importNode(pg.doc.querySelector("main#main"), true), f = document.importNode(pg.doc.querySelector("footer.foot"), true);
          return Promise.all([out, quiet ? null : firstPicture(m)]).then(function () { if (my === seq) swap(pg, m, f, u, o, dir); });
        });
      }).catch(function () { if (my === seq) hardGo(u.href); }).then(function () { window.clearTimeout(slow); });
    }
    // a picture at the top of the next page is given a moment to decode, so it arrives with the page (never more than a beat)
    function firstPicture(m) {
      var img = m.querySelector("img:not([loading='lazy'])");
      if (!img || !img.decode) return Promise.resolve();
      return Promise.race([img.decode().catch(function () {}), new Promise(function (r) { window.setTimeout(r, SWAP_AT); })]);
    }
    // an ordinary page load (contact, the portal, anything this cannot swap)
    function hardGo(href) {
      keepNow();
      pending = pending || { push: true };
      location.assign(href);
      // the old page has gone: the thin orange line shows the next one is on its way (a slow connection)
      doc.classList.add("nav-waiting");
      // still here after a while (the load was stopped, or it was a download): show this page again
      var t = window.setTimeout(restore, 8000);
      window.addEventListener("pagehide", function () { window.clearTimeout(t); }, { once: true });
    }
    function restore() {
      seq++; leaving = null; pending = null; doc.classList.remove("nav-waiting");
      $$("main#main, footer.foot").forEach(function (n) { if (n.getAnimations) n.getAnimations().forEach(function (a) { a.cancel(); }); });
      if (navStrip) $$("a", navStrip).forEach(function (a) {
        if (tabHref && a.getAttribute("href") === tabHref) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
      });
    }
    function swap(pg, newM, newF, u, o, dir) {
      var d = pg.doc;
      var oldM = document.querySelector("main#main"), oldF = document.querySelector("footer.foot");
      var hadFocus = document.activeElement && (oldM.contains(document.activeElement) || oldF.contains(document.activeElement));
      teardown();
      oldM.replaceWith(newM); oldF.replaceWith(newF);
      leaving = null; pending = null;
      var token = ++swaps;
      doc.classList.remove("nav-waiting");
      syncHead(d);
      setTabsFrom(d);
      var ct = navStrip && navStrip.querySelector('a[aria-current="page"]');
      tabHref = ct ? ct.getAttribute("href") : null;
      var url = new URL(pg.url); url.hash = u.hash;
      if (o.push) {
        try { history.replaceState({ sns: entry, y: memo[entry] || 0 }, ""); } catch (e) {}
        // from here this script restores the scroll position of its own entries
        try { history.scrollRestoration = "manual"; } catch (e) {}
        entry = nextEntry++;
        history.pushState({ sns: entry, y: 0 }, "", url.href);
      }
      shown = bare(url.href);
      returning = true; doc.classList.add("returning");
      // Back and Forward return to where the reader was, even when the address names a place on the page
      var place = o.restore ? "" : url.hash;
      jump(o.y, place);
      initPage();
      // the page has finished building itself (its height can change): land on the named place, or the remembered one, again;
      // and once more when the fonts are in and the drawings have cropped to them, unless the visitor has started scrolling
      if (place || o.y) {
        jump(o.y, place);
        var moved = false, kinds = ["wheel", "touchstart", "keydown", "pointerdown"];
        var mark = function () { moved = true; kinds.forEach(function (t) { window.removeEventListener(t, mark, true); }); };
        kinds.forEach(function (t) { window.addEventListener(t, mark, { passive: true, capture: true }); });
        var again = function () { if (!moved && token === swaps) jump(o.y, place); };
        (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () { window.requestAnimationFrame(again); });
        window.setTimeout(function () { again(); mark(); }, 350);
      }
      if (!o.instant) enter(newM, newF, dir);
      say.textContent = document.title;
      if (hadFocus || document.activeElement === document.body) {
        newM.setAttribute("tabindex", "-1");
        try { newM.focus({ preventScroll: true }); } catch (e) {}
      }
      window.dispatchEvent(new Event("scroll"));
    }

    document.addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null, u = follow(a, e);
      if (!u) return;
      if (bare(u.href) === shown && pending) {
        e.preventDefault();
        // changed their mind: a click away not yet made is called off; after Back or Forward (the address has already
        // moved) this page is opened again as a new step
        if (pending.push) restore(); else go(u.href, { push: true });
        return;
      }
      if (bare(u.href) === shown) {
        if (u.hash) {                              // a place on this page: the browser (or Lenis) scrolls there, as a new
          keepNow();                               // history step; where the reader was is kept for Back
          return;
        }
        e.preventDefault();                        // this page's own tab: back to the top instead of a reload
        if (lenis) lenis.scrollTo(0); else window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        return;
      }
      e.preventDefault();
      go(u.href, { push: true });
    });
    // a #place on this page reached by a link is a history step of its own: it gets an id, so Back returns to it properly
    function stampPlace() {
      var st = history.state;
      if (st && st.sns) return false;
      entry = nextEntry++;
      try { history.replaceState({ sns: entry, y: window.scrollY }, ""); } catch (e) {}
      return true;
    }
    window.addEventListener("hashchange", function () { if (bare(location.href) === shown && !pending) stampPlace(); });
    window.addEventListener("popstate", function (e) {
      var st = e.state || {};
      window.clearTimeout(keepT);
      if (bare(location.href) === shown) {
        if (pending) {                             // back to the page still shown while leaving it: call the change off
          restore();
          entry = st.sns || entry;
          return;
        }
        if (!st.sns) { stampPlace(); return; }     // a new #place on this page
        entry = st.sns;                            // Back or Forward between places on this page
        nextEntry = Math.max(nextEntry, entry + 1);
        var y = memo[entry] != null ? memo[entry] : st.y;
        if (typeof y === "number") jump(y, "");
        return;
      }
      entry = st.sns || nextEntry++;
      nextEntry = Math.max(nextEntry, entry + 1);
      var known = memo[entry] != null || typeof st.y === "number";
      // touch screens: the browser's own Back swipe has already slid the page across, so the swap is instant
      go(location.href, { push: false, y: memo[entry] != null ? memo[entry] : st.y || 0, restore: known, instant: coarse });
    });
    // back to this page from the browser's page cache, after an ordinary page load away from it: undo the glide out
    window.addEventListener("pageshow", function (e) {
      if (!e.persisted) return;
      restore();
      if (bare(location.href) !== shown) go(location.href, { push: false, y: 0 });
    });

    // reloaded, or opened again from history without the page cache: back to where this entry was scrolled
    if (history.state && history.state.sns && history.scrollRestoration === "manual") {
      var at = null;
      try { at = JSON.parse(sessionStorage.getItem("sns-at") || "null"); } catch (e) {}
      var y0 = at && at.u === shown && at.e === history.state.sns ? at.y : history.state.y;
      if (typeof y0 === "number") jump(y0, "");
    }
    // this entry gets an id too, so Back to it from a #place or a swapped page knows where it was
    if (!(history.state && history.state.sns)) { try { history.replaceState({ sns: entry, y: window.scrollY }, ""); } catch (e) {} }

    // fetch the next page before the click: when the pointer reaches a link, on focus, at the first touch
    function warm(e) {
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null, u = follow(a);
      if (u && bare(u.href) !== shown) fetchPage(u.href);
    }
    document.addEventListener("pointerover", warm, { passive: true });
    document.addEventListener("focusin", warm);
    document.addEventListener("touchstart", warm, { passive: true });
    // and the header's pages once this one is idle (they are small); not on a data saver
    var save = navigator.connection && navigator.connection.saveData;
    if (!save) (window.requestIdleCallback || function (f) { return window.setTimeout(f, 1500); })(function () {
      tabs().forEach(function (a) { var u = follow(a); if (u && bare(u.href) !== shown) fetchPage(u.href); });
    }, { timeout: 4000 });
  })();
})();
