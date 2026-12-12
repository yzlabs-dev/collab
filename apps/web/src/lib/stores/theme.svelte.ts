/** Theme options: Dark (default), Light, or follow the operating system. */
export type ThemePreference = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

const STORAGE_KEY = 'theme';

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'system' ? stored : 'dark';
  } catch {
    return 'dark';
  }
}

function systemTheme(): ResolvedTheme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

let preference = $state<ThemePreference>('dark');
let resolved = $state<ResolvedTheme>('dark');
let listening = false;

function apply(next: ThemePreference): void {
  preference = next;
  resolved = next === 'system' ? systemTheme() : next;

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themePreference = preference;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute('content', next === 'system' ? 'light dark' : resolved);
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Storage may be unavailable (private mode); the theme still applies.
  }
}

/** Reads the stored preference and applies it. Safe to call more than once. */
export function initTheme(): void {
  apply(readPreference());

  if (!listening && typeof matchMedia === 'function') {
    listening = true;
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (preference === 'system') {
        resolved = systemTheme();
        document.documentElement.dataset.theme = resolved;
      }
    });
    // Another tab changed the override.
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) {
        apply(readPreference());
      }
    });
  }
}

/** Sets and persists the theme preference. */
export function setTheme(next: ThemePreference): void {
  apply(next);
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function getResolvedTheme(): ResolvedTheme {
  return resolved;
}
