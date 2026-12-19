/* Invite page, run in <head> before the first paint: with no tokens in the address and no stored session the
   link is dead for certain, so the page shows the "expired or incomplete" box from the start instead of
   showing the form and swapping it out a moment later (that swap moved the whole page). */
(function () {
  try {
    var h = new URLSearchParams((location.hash || "").replace(/^#/, ""));
    var q = new URLSearchParams(location.search || "");
    var tokens = (h.get("access_token") || q.get("access_token")) && (h.get("refresh_token") || q.get("refresh_token"));
    var stored = true;
    try { stored = !!localStorage.getItem("sb-api-auth-token"); } catch (e) {}
    if (!tokens && !q.get("code") && !stored) document.documentElement.classList.add("au-is-dead");
  } catch (e) {}
})();
