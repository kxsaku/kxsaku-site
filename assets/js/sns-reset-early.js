/* Reset-password page, run in <head> before the first paint: when the address carries a reset link, the page starts on
   the right step instead of showing the "ask for a link" form and swapping it out a moment later.
   rp-go: the emailed link (?token_hash=...&type=recovery) - the Continue step.
   rp-link: an older-style link with the session in the hash (#access_token=...&type=recovery) - "Opening your link". */
(function () {
  try {
    var q = new URLSearchParams(location.search || "");
    var h = new URLSearchParams((location.hash || "").replace(/^#/, ""));
    var c = document.documentElement.classList;
    if (q.get("token_hash") && q.get("type") === "recovery") c.add("rp-go");
    else if (h.get("access_token") && h.get("type") === "recovery") c.add("rp-link");
  } catch (e) {}
})();
