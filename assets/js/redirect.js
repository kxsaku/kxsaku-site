(function () {
  var s = document.currentScript;
  var mobilePath = s.getAttribute("data-mobile-path");
  if (!mobilePath) return;

  // "View desktop site" lasts for this tab only (sessionStorage). Older builds stored it for good in
  // localStorage, which left a phone on the desktop pages forever; clear that leftover.
  var forced = false;
  try { localStorage.removeItem("sns_force_desktop"); } catch (e) {}
  if (s.getAttribute("data-skip-force-check") !== "true") {
    try { forced = sessionStorage.getItem("sns_force_desktop") === "1"; } catch (e) {}
  }

  // Viewport check
  var bp = parseInt(s.getAttribute("data-breakpoint") || "740", 10);
  var isSmall = window.matchMedia("(max-width: " + bp + "px)").matches;
  if (!isSmall) return;

  // Optional touch check
  if (s.getAttribute("data-check-touch") === "true") {
    if (!("ontouchstart" in window || navigator.maxTouchPoints > 0)) return;
  }

  // Loop detection
  if (mobilePath.charAt(0) === ".") {
    if (location.pathname.endsWith("/mobile.html")) return;
  } else {
    if (location.pathname.endsWith(mobilePath)) return;
  }

  if (forced) {
    // Desktop layout chosen on a small screen: offer the way back in the footer
    document.addEventListener("DOMContentLoaded", function () {
      var foot = document.querySelector(".p-foot") || document.querySelector(".foot nav");
      if (!foot || document.getElementById("viewPhone")) return;
      var a = document.createElement("a");
      a.id = "viewPhone";
      a.href = mobilePath;
      a.textContent = "Phone layout";
      a.addEventListener("click", function (e) {
        e.preventDefault();
        try { sessionStorage.removeItem("sns_force_desktop"); } catch (err) {}
        location.replace(mobilePath + location.search + location.hash);
      });
      foot.appendChild(a);
    });
    return;
  }

  // Redirect. The hash always travels: invite and recovery links carry their session tokens in it.
  var search = s.getAttribute("data-preserve-search") === "true" ? location.search : "";
  location.replace(mobilePath + search + location.hash);
})();
