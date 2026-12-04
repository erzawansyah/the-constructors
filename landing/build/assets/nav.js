// Small behaviours for the static site. Everything works without this script:
// the navigation stays visible and every element is shown.

// Collapsible navigation on small screens (site menu and docs side nav).
document.querySelectorAll("[data-nav-toggle]").forEach(function (button) {
  var target = document.getElementById(button.getAttribute("aria-controls"));
  if (!target) return;
  var wide = window.matchMedia("(min-width: 48rem)");
  function close() {
    button.setAttribute("aria-expanded", "false");
    target.hidden = true;
  }
  button.hidden = false;
  target.hidden = true;
  button.addEventListener("click", function (event) {
    event.stopPropagation();
    var open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", open ? "false" : "true");
    target.hidden = open;
  });
  // The site menu is a dropdown: close it on Escape, outside clicks and link clicks.
  if (button.hasAttribute("data-dropdown")) {
    document.addEventListener("click", function (event) {
      if (!target.hidden && !target.contains(event.target)) close();
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !target.hidden) {
        close();
        button.focus();
      }
    });
    target.addEventListener("click", function (event) {
      if (event.target.closest("a")) close();
    });
    wide.addEventListener("change", close);
  }
});

// Header shadow once the page scrolls.
(function () {
  var header = document.querySelector(".site-header");
  if (!header) return;
  function update() {
    header.classList.toggle("is-scrolled", window.scrollY > 8);
  }
  update();
  window.addEventListener("scroll", update, { passive: true });
})();

// Reveal blocks as they enter the viewport (the CSS animates only when the
// reader has not asked for reduced motion).
(function () {
  var targets = document.querySelectorAll("[data-reveal]");
  if (!("IntersectionObserver" in window)) {
    targets.forEach(function (el) {
      el.classList.add("is-visible");
    });
    return;
  }
  var observer = new IntersectionObserver(
    function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
  );
  targets.forEach(function (el) {
    observer.observe(el);
  });
})();
