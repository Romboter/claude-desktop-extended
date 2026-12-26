// Run in a page during a theme preview: holds its data-mode at "light" or "dark", so Claude's own colors match
// the previewed palette; null gives the page back its own. Claude's light/dark setting is never touched.
(function (mode) {
  if (window.__cdxMode) window.__cdxMode();
  window.__cdxMode = null;
  if (!mode) return;
  var SEL = '[data-mode="light"], [data-mode="dark"]'; // other elements use data-mode for other things
  var theirs = new Map(); // element -> what the app last gave it
  var watch = new MutationObserver(function () { hold(); });
  function hold() {
    watch.disconnect(); // our own writes are not the app's
    [].forEach.call(document.querySelectorAll(SEL), function (el) {
      var own = el.getAttribute("data-mode");
      if (own === mode) return;
      theirs.set(el, own);
      el.setAttribute("data-mode", mode);
    });
    watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-mode"] });
  }
  hold();
  window.__cdxMode = function () {
    watch.disconnect();
    theirs.forEach(function (own, el) { el.setAttribute("data-mode", own); });
  };
})
