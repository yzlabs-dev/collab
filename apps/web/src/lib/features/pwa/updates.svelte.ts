import { SKIP_WAITING_MESSAGE } from './sw-routing';

/**
 * Service-worker update flow. A waiting worker is surfaced as a toast; the new
 * version activates and reloads only after the user chooses Reload. Never
 * calls skipWaiting automatically.
 */
class UpdateStore {
  available = $state(false);
  reloading = $state(false);
  #registration: ServiceWorkerRegistration | null = null;
  #started = false;
  #reloadAfterActivation = false;

  start(): void {
    if (this.#started || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    this.#started = true;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (this.#reloadAfterActivation) location.reload();
    });

    void navigator.serviceWorker.ready
      .then((registration) => this.#watch(registration))
      .catch(() => undefined);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.checkForUpdate();
    });
  }

  async checkForUpdate(): Promise<void> {
    if (!this.#registration) return;
    try {
      await this.#registration.update();
    } catch {
      // Offline or the update endpoint failed; the next visit retries.
    }
  }

  /** Called from the toast after any unsaved-draft confirmation. */
  apply(): void {
    if (this.reloading) return;
    this.reloading = true;
    const waiting = this.#registration?.waiting;
    if (!waiting) {
      location.reload();
      return;
    }
    this.#reloadAfterActivation = true;
    waiting.postMessage({ type: SKIP_WAITING_MESSAGE });
  }

  dismiss(): void {
    this.available = false;
  }

  #watch(registration: ServiceWorkerRegistration): void {
    this.#registration = registration;
    this.#considerWaiting(registration);
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          this.available = true;
        }
      });
    });
    void this.checkForUpdate();
  }

  #considerWaiting(registration: ServiceWorkerRegistration): void {
    if (registration.waiting && navigator.serviceWorker.controller) {
      this.available = true;
    }
  }
}

export const updates = new UpdateStore();
