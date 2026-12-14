/** Theme options: Dark (default), Light, or follow the operating system. */
export type ThemePreference = 'dark' | 'light' | 'system';
export type ResolvedTheme = 'dark' | 'light';

/** Accent presets defined in `lib/styles/accents.css`. */
export type AccentPreset = 'indigo' | 'blue' | 'teal' | 'green' | 'orange' | 'rose' | 'violet';

export const ACCENTS: ReadonlyArray<{ value: AccentPreset; label: string }> = [
  { value: 'indigo', label: 'Indigo' },
  { value: 'blue', label: 'Blue' },
  { value: 'teal', label: 'Teal' },
  { value: 'green', label: 'Green' },
  { value: 'orange', label: 'Orange' },
  { value: 'rose', label: 'Rose' },
  { value: 'violet', label: 'Violet' },
];

const STORAGE_KEY = 'theme';
const ACCENT_KEY = 'accent';

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'light' || stored === 'system' ? stored : 'dark';
  } catch {
    return 'dark';
  }
}

function readAccent(): AccentPreset {
  try {
    const stored = localStorage.getItem(ACCENT_KEY);
    return ACCENTS.some((accent) => accent.value === stored) ? (stored as AccentPreset) : 'indigo';
  } catch {
    return 'indigo';
  }
}

function systemTheme(): ResolvedTheme {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

let preference = $state<ThemePreference>('dark');
let resolved = $state<ResolvedTheme>('dark');
let accent = $state<AccentPreset>('indigo');
let listening = false;
let switchGeneration = 0;

/**
 * Suppress transitions for the frame in which the theme changes, otherwise
 * every coloured element animates at once. Two frames cover paint plus a tick.
 */
function markSwitch(root: HTMLElement): void {
  const generation = ++switchGeneration;
  root.setAttribute('data-theme-switching', '');
  const clear = (): void => {
    if (switchGeneration === generation) root.removeAttribute('data-theme-switching');
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(clear));
  } else {
    setTimeout(clear, 0);
  }
}

function apply(next: ThemePreference): void {
  preference = next;
  resolved = next === 'system' ? systemTheme() : next;

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    if (root.dataset.theme !== resolved) markSwitch(root);
    root.dataset.theme = resolved;
    root.dataset.themePreference = preference;

    const colorScheme = document.querySelector('meta[name="color-scheme"]');
    if (colorScheme) {
      colorScheme.setAttribute('content', next === 'system' ? 'light dark' : resolved);
    }

    // The browser chrome colour follows the canvas token. Reading the computed
    // value keeps tokens.css the only place the colour is authored.
    const background = getComputedStyle(root).getPropertyValue('--bg').trim();
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor && background) themeColor.setAttribute('content', background);
  }
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Storage may be unavailable (private mode); the theme still applies.
  }
}

function applyAccent(next: AccentPreset): void {
  accent = next;
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.accent = next;
  }
  try {
    localStorage.setItem(ACCENT_KEY, next);
  } catch {
    // See above.
  }
}

/** Reads the stored preferences and applies them. Safe to call more than once. */
export function initTheme(): void {
  apply(readPreference());
  applyAccent(readAccent());

  if (!listening && typeof matchMedia === 'function') {
    listening = true;
    matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (preference === 'system') apply('system');
    });
    // Another tab changed the override.
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) {
        apply(readPreference());
      } else if (event.key === ACCENT_KEY) {
        applyAccent(readAccent());
      }
    });
  }
}

/** Sets and persists the theme preference. */
export function setTheme(next: ThemePreference): void {
  apply(next);
}

/** Sets and persists the accent preset. */
export function setAccent(next: AccentPreset): void {
  applyAccent(next);
}

export function getThemePreference(): ThemePreference {
  return preference;
}

export function getResolvedTheme(): ResolvedTheme {
  return resolved;
}

export function getAccent(): AccentPreset {
  return accent;
}
