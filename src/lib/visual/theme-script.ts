/**
 * Inline script that sets the `dark` class on <html> before first paint
 * (FR-VIS-10, app-shell-design R-TOGGLE). A saved choice under localStorage key
 * `theme` ("dark" or "light", the same key as the landing site) wins; any other
 * value, or blocked storage, means the page follows the system preference and
 * its later changes. The saved value is read again on every system change, so a
 * saved choice keeps winning. A constant string: no interpolation, no user data.
 */
export const THEME_SCRIPT =
  "(function(){var d=document.documentElement,m=window.matchMedia('(prefers-color-scheme: dark)');" +
  "function s(){try{return window.localStorage.getItem('theme')}catch(e){return null}}" +
  "function a(){var t=s();d.classList.toggle('dark',t==='dark'||(t!=='light'&&m.matches))}" +
  "a();m.addEventListener('change',a)})();";

/** localStorage key of the saved theme choice (shared with THEME_SCRIPT). */
export const THEME_STORAGE_KEY = "theme";
