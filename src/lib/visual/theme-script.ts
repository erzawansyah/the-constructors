/**
 * Inline script that sets the `dark` class on <html> from the system preference
 * before first paint and follows later changes (FR-VIS-10). A constant string:
 * no interpolation, no user data.
 */
export const THEME_SCRIPT =
  "(function(){var m=window.matchMedia('(prefers-color-scheme: dark)');" +
  "function a(){document.documentElement.classList.toggle('dark',m.matches)}" +
  "a();m.addEventListener('change',a)})();";
