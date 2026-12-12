const STORAGE_KEY = 'chat.announceMessages';

function readAnnounce(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

/** Local chat preferences. Announcements can be turned off (`PWA-03`). */
class ChatSettingsStore {
  announceMessages = $state(readAnnounce());

  setAnnounceMessages(value: boolean): void {
    this.announceMessages = value;
    try {
      localStorage.setItem(STORAGE_KEY, String(value));
    } catch {
      // The preference still applies for this session.
    }
  }
}

export const chatSettings = new ChatSettingsStore();
