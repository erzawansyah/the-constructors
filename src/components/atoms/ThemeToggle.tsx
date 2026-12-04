"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";

import { THEME_STORAGE_KEY } from "@/lib/visual/theme-script";

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function isDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

function serverSnapshot(): boolean {
  return false;
}

export type ThemeToggleProps = { label: string };

/**
 * Light and dark mode switch (app-shell-design R-TOGGLE). Flips `dark` on
 * <html> and saves "dark" or "light" under the key THEME_SCRIPT reads.
 * `aria-pressed` follows the class whatever changes it; the icon follows the
 * class through CSS, so the first paint is right before hydration.
 */
export function ThemeToggle({ label }: ThemeToggleProps) {
  const dark = useSyncExternalStore(subscribe, isDark, serverSnapshot);

  function toggle() {
    const next = !isDark();
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // Blocked storage: the choice holds for this page only.
    }
  }

  return (
    <button
      type="button"
      data-slot="theme-toggle"
      aria-label={label}
      title={label}
      aria-pressed={dark}
      onClick={toggle}
      className="group/toggle inline-grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-foreground shadow-[inset_0_0_0_1.5px_var(--border)] outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Moon
        aria-hidden="true"
        className="size-5 dark:hidden motion-safe:transition-transform motion-safe:duration-400 motion-safe:group-hover/toggle:-rotate-20"
      />
      <Sun
        aria-hidden="true"
        className="hidden size-5 dark:block motion-safe:transition-transform motion-safe:duration-400 motion-safe:group-hover/toggle:-rotate-20"
      />
    </button>
  );
}
