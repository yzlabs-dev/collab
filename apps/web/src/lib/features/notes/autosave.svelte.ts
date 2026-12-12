import { ApiRequestError } from '$lib/api/json';
import { NoteDto, type UpdateNoteInput } from '@collab/shared';

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'failed' | 'conflict';

export type NoteSaveRequest = (id: string, input: UpdateNoteInput) => Promise<NoteDto>;
export type NoteSavedHandler = (note: NoteDto) => void;

export interface NoteAutosaveOptions {
  noteId: string;
  initialVersion: number;
  initialTitle: string;
  initialBodyMd: string;
  debounceMs?: number;
  save: NoteSaveRequest;
  onSaved?: NoteSavedHandler;
}

/** Pulls the server copy out of a `409 version_conflict` error envelope. */
export function conflictNoteFrom(error: unknown): NoteDto | null {
  if (!(error instanceof ApiRequestError) || error.code !== 'version_conflict') return null;
  const details = error.details;
  if (!details || typeof details !== 'object' || !('note' in details)) return null;
  const parsed = NoteDto.safeParse(details.note);
  return parsed.success ? parsed.data : null;
}

/**
 * Debounced versioned autosave (NOTE-03). A save captures a revision snapshot;
 * edits made while the request is in flight leave a newer revision, so the
 * loop immediately saves again instead of dropping keystrokes. A version
 * conflict stops the loop and surfaces the server copy for the banner.
 */
export class NoteAutosave {
  status = $state<AutosaveStatus>('idle');
  message = $state('');
  conflict = $state<NoteDto | null>(null);
  version = $state(0);
  /** True while local edits have not reached the server. */
  pending = $state(false);

  private readonly noteId: string;
  private readonly debounceMs: number;
  private readonly saveRequest: NoteSaveRequest;
  private readonly onSaved?: NoteSavedHandler;
  private title: string;
  private bodyMd: string;
  private revision = 0;
  private savedRevision = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = false;
  private pendingRun: Promise<void> | null = null;
  private destroyed = false;

  constructor(options: NoteAutosaveOptions) {
    this.noteId = options.noteId;
    this.debounceMs = options.debounceMs ?? 1500;
    this.saveRequest = options.save;
    this.onSaved = options.onSaved;
    this.title = options.initialTitle;
    this.bodyMd = options.initialBodyMd;
    this.version = options.initialVersion;
  }

  get hasUnsavedChanges(): boolean {
    return this.revision !== this.savedRevision;
  }

  get localContent(): { title: string; bodyMd: string } {
    return { title: this.title, bodyMd: this.bodyMd };
  }

  update(patch: { title?: string; bodyMd?: string }): void {
    if (this.destroyed) return;
    if (patch.title !== undefined) this.title = patch.title;
    if (patch.bodyMd !== undefined) this.bodyMd = patch.bodyMd;
    this.revision += 1;
    this.pending = true;
    if (this.conflict) return;
    this.status = 'idle';
    this.message = '';
    this.schedule();
  }

  private schedule(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.debounceMs);
  }

  private payload(): UpdateNoteInput {
    return {
      version: this.version,
      title: this.title.trim() || 'Untitled note',
      bodyMd: this.bodyMd,
    };
  }

  /** Saves pending changes immediately; resolves when the queue is empty. */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.conflict || this.destroyed) return;

    if (this.inFlight) {
      await this.pendingRun;
      if (!this.conflict && !this.destroyed && this.hasUnsavedChanges) await this.flush();
      return;
    }
    if (!this.hasUnsavedChanges) return;

    this.inFlight = true;
    const run = (async () => {
      while (!this.destroyed && !this.conflict && this.hasUnsavedChanges) {
        const revision = this.revision;
        this.status = 'saving';
        this.message = 'Saving…';

        try {
          const saved = await this.saveRequest(this.noteId, this.payload());
          this.version = saved.version;
          this.savedRevision = revision;
          this.pending = this.hasUnsavedChanges;
          this.onSaved?.(saved);
          this.status = 'saved';
          this.message = 'Saved';
        } catch (error) {
          const server = conflictNoteFrom(error);
          if (server) {
            this.conflict = server;
            this.status = 'conflict';
            this.message = 'Someone else edited this note.';
          } else {
            this.status = 'failed';
            this.message = 'Failed to save. Check your connection and try again.';
          }
          break;
        }
      }
    })();

    this.pendingRun = run;
    try {
      await run;
    } finally {
      this.inFlight = false;
      this.pendingRun = null;
    }
  }

  retry(): void {
    if (this.status === 'failed') {
      this.status = 'idle';
      this.message = '';
    }
    void this.flush();
  }

  /** Replaces local content with the server copy after a conflict. */
  applyConflictReload(): NoteDto {
    const server = this.conflict;
    if (!server) throw new Error('No conflict to reload');
    this.conflict = null;
    this.title = server.title;
    this.bodyMd = server.bodyMd;
    this.version = server.version;
    this.revision = 0;
    this.savedRevision = 0;
    this.pending = false;
    this.status = 'saved';
    this.message = 'Reloaded their version';
    return server;
  }

  /** Sends the current local content on top of the server version. */
  async overwriteConflict(): Promise<void> {
    const server = this.conflict;
    if (!server) return;
    this.conflict = null;
    this.version = server.version;
    this.revision += 1;
    this.status = 'idle';
    this.message = '';
    await this.flush();
  }

  /** Adopts a newer server version for unchanged content (e.g. publish). */
  adoptVersion(note: NoteDto): void {
    this.version = note.version;
    this.savedRevision = this.revision;
    this.pending = false;
  }

  destroy(): void {
    this.destroyed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
