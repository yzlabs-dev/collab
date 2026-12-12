import { apiFetch } from '$lib/api/request';
import type { MeDto, MeUserDto } from '@collab/shared';
import { normalizeApiError } from '$lib/api/errors';

const API_HEADERS = { 'x-requested-with': 'collab' } as const;

/**
 * Client session state. The guarded layout awaits `load()` before rendering,
 * so pages never flash authenticated content.
 */
class SessionStore {
  user = $state<MeUserDto | null>(null);
  isLoading = $state(true);
  error = $state<string | null>(null);

  private loaded = false;

  get isAdmin(): boolean {
    return this.user?.role === 'admin';
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  async load(force = false): Promise<MeUserDto | null> {
    if (this.loaded && !force) {
      return this.user;
    }

    this.isLoading = true;
    this.error = null;
    try {
      const response = await apiFetch('/api/v1/me', {
        headers: API_HEADERS,
        credentials: 'same-origin',
      });

      if (response.status === 401) {
        this.user = null;
        this.loaded = true;
        return null;
      }
      if (!response.ok) {
        const body = await normalizeApiError(response);
        throw new Error(body.error.message);
      }

      const body = (await response.json()) as MeDto;
      this.user = body.user;
      this.loaded = true;
      return this.user;
    } catch (error) {
      this.error = error instanceof Error ? error.message : 'Could not load your session';
      throw error;
    } finally {
      this.isLoading = false;
    }
  }

  refresh(): Promise<MeUserDto | null> {
    return this.load(true);
  }

  async logout(): Promise<void> {
    try {
      await apiFetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: API_HEADERS,
        credentials: 'same-origin',
      });
    } finally {
      this.user = null;
      this.loaded = true;
    }
  }
}

export const session = new SessionStore();
