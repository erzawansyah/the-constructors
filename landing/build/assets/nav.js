// Toggles the collapsible navigation on small screens. Without this script the
// buttons stay hidden and the navigation is always visible.
document.querySelectorAll("[data-nav-toggle]").forEach(function (button) {
  var target = document.getElementById(button.getAttribute("aria-controls"));
  if (!target) return;
  button.hidden = false;
  target.hidden = true;
  button.addEventListener("click", function () {
    var open = button.getAttribute("aria-expanded") === "true";
    button.setAttribute("aria-expanded", open ? "false" : "true");
    target.hidden = open;
  });
});
