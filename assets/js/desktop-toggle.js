/* ===== "View desktop site" (shared across the portal phone pages) =====
   The choice lasts for this tab only; redirect.js reads it and shows a "Phone layout" link to undo it. */
(function(){
  ["viewDesktop", "mnavViewDesktop"].forEach(function(id){
    var a = document.getElementById(id);
    if (!a || a.dataset.desktopToggle) return;
    a.dataset.desktopToggle = "1";
    a.addEventListener("click", function(e){
      e.preventDefault();
      try { sessionStorage.setItem("sns_force_desktop", "1"); } catch (err) {}
      var dir = location.pathname.replace(/mobile\.html$/, "").replace(/index\.html$/, "");
      if (!dir.endsWith("/")) dir += "/";
      location.replace(dir + location.search + location.hash);
    });
  });
})();
