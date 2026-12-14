import appHtml from '../src/app.html?raw';
import {
  getAccent,
  getResolvedTheme,
  getThemePreference,
  initTheme,
  setAccent,
  setTheme,
} from '$lib/stores/theme.svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';

function setSystemPrefersLight(prefersLight: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: prefersLight && query.includes('light'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function setCanvasBackground(value: string): void {
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({
    getPropertyValue: (property: string) => (property === '--bg' ? value : ''),
  } as unknown as CSSStyleDeclaration);
}

function themeColor(): string | null {
  return document.querySelector('meta[name="theme-color"]')?.getAttribute('content') ?? null;
}

describe('theme', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.dataset.theme = '';
    document.documentElement.dataset.themePreference = '';
    document.documentElement.dataset.accent = '';
    document.head.innerHTML =
      '<meta name="color-scheme" content="light dark"><meta name="theme-color" content="#0d1015">';
    setSystemPrefersLight(false);
  });

  it('defaults to dark when nothing is stored', () => {
    initTheme();
    expect(getThemePreference()).toBe('dark');
    expect(getResolvedTheme()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('restores a stored light preference and persists changes', () => {
    localStorage.setItem('theme', 'light');
    initTheme();
    expect(getResolvedTheme()).toBe('light');

    setTheme('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('sets the browser chrome colour from the active --bg token', () => {
    setCanvasBackground('#0d1015');
    initTheme();
    expect(themeColor()).toBe('#0d1015');

    setCanvasBackground('#ffffff');
    setTheme('light');
    expect(themeColor()).toBe('#ffffff');
  });

  it('suppresses transitions for the frame after a theme change', () => {
    setCanvasBackground('#ffffff');
    initTheme();
    document.documentElement.removeAttribute('data-theme-switching');

    setTheme('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.hasAttribute('data-theme-switching')).toBe(true);
  });

  it('follows the system only when System is selected', () => {
    setSystemPrefersLight(true);
    initTheme();
    expect(getResolvedTheme()).toBe('dark');

    setTheme('system');
    expect(getResolvedTheme()).toBe('light');
    expect(document.documentElement.dataset.themePreference).toBe('system');
  });

  it('restores a stored accent and persists changes', () => {
    localStorage.setItem('accent', 'teal');
    initTheme();
    expect(getAccent()).toBe('teal');
    expect(document.documentElement.dataset.accent).toBe('teal');

    setAccent('rose');
    expect(getAccent()).toBe('rose');
    expect(localStorage.getItem('accent')).toBe('rose');
    expect(document.documentElement.dataset.accent).toBe('rose');
  });

  it('falls back to indigo when the stored accent is unknown', () => {
    localStorage.setItem('accent', 'chartreuse');
    initTheme();
    expect(getAccent()).toBe('indigo');
    expect(document.documentElement.dataset.accent).toBe('indigo');
  });

  it('pre-paint script applies a stored accent', () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(appHtml)?.[1];
    expect(script).toBeDefined();

    localStorage.setItem('accent', 'orange');
    new Function(script ?? '')();

    expect(document.documentElement.dataset.accent).toBe('orange');
  });

  it('pre-paint script defaults to dark', () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(appHtml)?.[1];
    expect(script).toBeDefined();

    new Function(script ?? '')();

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.themePreference).toBe('dark');
    expect(themeColor()).toBe('#0d1015');
  });
});
