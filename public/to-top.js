/* Floating "back to top" button (user request, 3 Dec). Shown once the page is scrolled down. */
(function () {
  var b = document.createElement("button");
  b.type = "button"; b.className = "totop"; b.title = "Back to top"; b.setAttribute("aria-label", "Back to top");
  b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  document.body.appendChild(b);
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function update() { b.classList.toggle("show", (window.scrollY || document.documentElement.scrollTop) > 600); }
  window.addEventListener("scroll", update, { passive: true }); update();
  b.addEventListener("click", function () {
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    // keyboard users land at the top too: focus the site menu without jumping the scroll
    var top = document.querySelector(".sports a"); if (top) top.focus({ preventScroll: true });
  });
})();
