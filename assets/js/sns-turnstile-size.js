/* Turnstile picks its size from data-size when it renders. The normal widget is 300px wide; where the
   captcha's column is narrower, or on any phone under 405px on its narrow side, ask for the compact one so it never spills out of the card.
   Load this right after the .cf-turnstile element (classic script, not async). The column may be hidden
   (step 3 of the inquiry), so its width is worked out from the nearest visible box and the paddings inside it. */
(function(){
  function hpad(el){
    var cs = getComputedStyle(el);
    return (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) +
           (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
  }
  function available(el){
    var inner = 0;
    for (var n = el.parentElement; n; n = n.parentElement) {
      if (n.clientWidth > 0) return n.clientWidth - (n === el.parentElement ? hpad(n) : hpad(n) + inner);
      inner += hpad(n);
    }
    return 0;
  }
  // a phone's narrow side decides it too, so turning the phone after load can never leave a 300px widget in a narrower column
  var narrow = Math.min(screen.width, screen.height) < 405;
  var els = document.querySelectorAll(".cf-turnstile:not([data-size])");
  for (var i = 0; i < els.length; i++) {
    var w = available(els[i]);
    if ((w > 0 && w < 300) || narrow) els[i].setAttribute("data-size", "compact");
  }
})();
