interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return window.matchMedia('(display-mode: standalone)').matches || iosStandalone;
}

/** Captures `beforeinstallprompt` so the account menu can offer Install app. */
class InstallStore {
  canPrompt = $state(false);
  installed = $state(isStandalone());
  #prompt: BeforeInstallPromptEvent | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.#prompt = event as BeforeInstallPromptEvent;
      this.canPrompt = true;
    });
    window.addEventListener('appinstalled', () => {
      this.#prompt = null;
      this.canPrompt = false;
      this.installed = true;
    });
  }

  async prompt(): Promise<void> {
    const event = this.#prompt;
    if (!event) return;
    this.#prompt = null;
    this.canPrompt = false;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice.outcome === 'accepted') this.installed = true;
    } catch {
      // The browser dismissed the prompt; it can be offered again on a later visit.
    }
  }
}

export const install = new InstallStore();
