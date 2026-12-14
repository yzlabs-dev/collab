/**
 * Desktop shell sidebar state. The viewport default is collapsed between 1024
 * and 1279px and expanded from 1280px. A manual toggle is persisted and wins
 * over the viewport default from then on.
 */
const STORAGE_KEY = 'shell.sidebar';

class SidebarState {
  collapsed = $state(false);
  #initialized = false;
  #hasPreference = false;
  #media: MediaQueryList | null = null;

  init(): void {
    if (this.#initialized || typeof window === 'undefined') return;
    this.#initialized = true;
    this.#media = window.matchMedia('(min-width: 1280px)');
    this.#media.addEventListener('change', this.#onViewportChange);
    this.#read();
  }

  toggle(): void {
    this.collapsed = !this.collapsed;
    this.#hasPreference = true;
    try {
      localStorage.setItem(STORAGE_KEY, this.collapsed ? 'collapsed' : 'expanded');
    } catch {
      // Private mode: the toggle still works for this page view.
    }
  }

  #read(): void {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored === 'collapsed' || stored === 'expanded') {
        this.collapsed = stored === 'collapsed';
        this.#hasPreference = true;
        return;
      }
    } catch {
      // Storage unavailable; fall through to the viewport default.
    }
    this.#hasPreference = false;
    this.collapsed = !(this.#media?.matches ?? true);
  }

  #onViewportChange = (event: MediaQueryListEvent): void => {
    if (!this.#hasPreference) this.collapsed = !event.matches;
  };
}

export const sidebar = new SidebarState();
