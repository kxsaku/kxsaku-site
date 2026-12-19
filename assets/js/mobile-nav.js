/* ===== Phone page menu (drawer), shared across the portal phone pages =====
   Default ids: #menu, #scrim, #openMenu, #closeMenu. Pages with other ids call window.snsDrawer({...}).
   Focus moves into the drawer and stays there while it is open; Escape, the scrim or Close shut it and
   focus returns to the menu button. The page behind is inert, so screen readers stay in the menu too. */
(function(){
  function snsDrawer(o){
    o = o || {};
    var menu = document.getElementById(o.menu || "menu");
    var scrim = document.getElementById(o.scrim || "scrim");
    var openBtn = document.getElementById(o.open || "openMenu");
    var closeBtn = document.getElementById(o.close || "closeMenu");
    if (!menu || !scrim || !openBtn || menu.dataset.drawer) return null;
    menu.dataset.drawer = "1";
    if (!menu.id) menu.id = "menu";
    openBtn.setAttribute("aria-controls", menu.id);
    openBtn.setAttribute("aria-expanded", "false");
    var behind = function(){ return document.querySelectorAll("body > main, body > header, body > footer"); };

    function focusables(){
      return Array.prototype.filter.call(
        menu.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'),
        function(el){ return el.offsetParent !== null || el === document.activeElement; });
    }
    function isOpen(){ return menu.classList.contains("open"); }
    function open(){
      if (isOpen()) return;
      menu.classList.add("open");
      scrim.classList.add("open");
      menu.setAttribute("aria-hidden", "false");
      scrim.setAttribute("aria-hidden", "false");
      openBtn.setAttribute("aria-expanded", "true");
      document.body.style.overflow = "hidden";
      behind().forEach(function(el){ el.inert = true; });
      var target = closeBtn || focusables()[0] || menu;
      target.focus();
      // backstop: if the drawer's children were still computed hidden at this instant (reduced-motion transitions),
      // focus is refused; try once more when they are visible
      if (!menu.contains(document.activeElement)) setTimeout(function(){
        if (isOpen() && !menu.contains(document.activeElement)) target.focus();
      }, 60);
    }
    function close(returnFocus){
      if (!isOpen()) return;
      menu.classList.remove("open");
      scrim.classList.remove("open");
      menu.setAttribute("aria-hidden", "true");
      scrim.setAttribute("aria-hidden", "true");
      openBtn.setAttribute("aria-expanded", "false");
      document.body.style.overflow = "";
      behind().forEach(function(el){ el.inert = false; });
      if (returnFocus !== false) openBtn.focus();
    }

    openBtn.addEventListener("click", open);
    if (closeBtn) closeBtn.addEventListener("click", function(){ close(); });
    scrim.addEventListener("click", function(){ close(); });
    // a link inside the drawer that stays on this page (e.g. #chat) closes it
    menu.addEventListener("click", function(e){
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      if (a && a.getAttribute("href").length > 1) close(false);
    });
    document.addEventListener("keydown", function(e){
      if (!isOpen()) return;
      if (e.key === "Escape") { e.preventDefault(); close(); return; }
      if (e.key !== "Tab") return;
      var f = focusables();
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || !menu.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !menu.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    });
    return { open: open, close: close };
  }
  window.snsDrawer = snsDrawer;
  snsDrawer();
  // admin phone pages scope their ids (mnav*); the chat page has its own drawer code and does not load this file
  snsDrawer({ menu: "mnavMenu", scrim: "mnavScrim", open: "mnavOpen", close: "mnavClose" });
})();
