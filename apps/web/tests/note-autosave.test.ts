import { ApiRequestError } from '$lib/api/json';
import { NoteAutosave } from '$lib/features/notes/autosave.svelte';
import type { NoteDto, UpdateNoteInput } from '@collab/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

function note(overrides: Partial<NoteDto> = {}): NoteDto {
  return {
    id: 'note-1',
    projectId: 'project-1',
    folderId: null,
    visibility: 'public',
    title: 'Note',
    bodyMd: '',
    createdBy: 'user-1',
    lastEditedBy: 'user-1',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function savedFrom(input: UpdateNoteInput, version: number): NoteDto {
  return note({
    title: input.title ?? 'Note',
    bodyMd: input.bodyMd ?? '',
    version,
    updatedAt: version,
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('NoteAutosave', () => {
  it('debounces for 1.5 seconds, sends the version and reports Saving then Saved', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async (_id: string, input: UpdateNoteInput) =>
      savedFrom(input, input.version + 1),
    );
    const autosave = new NoteAutosave({
      noteId: 'note-1',
      initialVersion: 1,
      initialTitle: 'Note',
      initialBodyMd: '',
      save,
    });

    autosave.update({ bodyMd: 'Hello' });
    expect(autosave.status).toBe('idle');
    await vi.advanceTimersByTimeAsync(1499);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith('note-1', {
      version: 1,
      title: 'Note',
      bodyMd: 'Hello',
    });
    expect(autosave.version).toBe(2);
    expect(autosave.status).toBe('saved');
    expect(autosave.message).toBe('Saved');
    expect(autosave.hasUnsavedChanges).toBe(false);
    autosave.destroy();
  });

  it('does not lose keystrokes typed while a save is in flight', async () => {
    vi.useFakeTimers();
    const { promise: first, resolve: resolveFirst } = Promise.withResolvers<NoteDto>();
    const save = vi
      .fn<(id: string, input: UpdateNoteInput) => Promise<NoteDto>>()
      .mockImplementationOnce(() => first)
      .mockImplementation(async (_id, input) => savedFrom(input, input.version + 1));

    const autosave = new NoteAutosave({
      noteId: 'note-1',
      initialVersion: 1,
      initialTitle: 'Note',
      initialBodyMd: '',
      save,
    });

    autosave.update({ bodyMd: 'First keystroke' });
    await vi.advanceTimersByTimeAsync(1500);
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave.status).toBe('saving');

    // Typed after the request was sent, before it resolves.
    autosave.update({ bodyMd: 'First keystroke + second' });
    resolveFirst(savedFrom({ version: 1, bodyMd: 'First keystroke' }, 2));
    await vi.advanceTimersByTimeAsync(0);

    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[1]).toMatchObject({
      version: 2,
      bodyMd: 'First keystroke + second',
    });
    expect(autosave.version).toBe(3);
    expect(autosave.status).toBe('saved');
    autosave.destroy();
  });

  it('stops on a version conflict and can overwrite with local content', async () => {
    vi.useFakeTimers();
    const server = note({ title: 'Theirs', bodyMd: 'Their body', version: 5 });
    const save = vi
      .fn<(id: string, input: UpdateNoteInput) => Promise<NoteDto>>()
      .mockRejectedValueOnce(
        new ApiRequestError(409, 'version_conflict', 'Changed', { note: server }),
      )
      .mockImplementation(async (_id, input) => savedFrom(input, input.version + 1));

    const autosave = new NoteAutosave({
      noteId: 'note-1',
      initialVersion: 1,
      initialTitle: 'Mine',
      initialBodyMd: 'My local body',
      save,
    });

    autosave.update({ bodyMd: 'My local body edited' });
    await vi.advanceTimersByTimeAsync(1500);

    expect(autosave.status).toBe('conflict');
    expect(autosave.conflict).toEqual(server);
    expect(autosave.localContent).toEqual({
      title: 'Mine',
      bodyMd: 'My local body edited',
    });

    await autosave.overwriteConflict();

    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]?.[1]).toMatchObject({
      version: 5,
      title: 'Mine',
      bodyMd: 'My local body edited',
    });
    expect(autosave.conflict).toBeNull();
    expect(autosave.version).toBe(6);
    expect(autosave.status).toBe('saved');
    autosave.destroy();
  });

  it('reloads the server copy on request without saving local content', async () => {
    vi.useFakeTimers();
    const server = note({ title: 'Theirs', bodyMd: 'Their body', version: 9 });
    const save = vi
      .fn<(id: string, input: UpdateNoteInput) => Promise<NoteDto>>()
      .mockRejectedValueOnce(
        new ApiRequestError(409, 'version_conflict', 'Changed', { note: server }),
      );

    const autosave = new NoteAutosave({
      noteId: 'note-1',
      initialVersion: 1,
      initialTitle: 'Mine',
      initialBodyMd: 'Mine',
      save,
    });
    autosave.update({ bodyMd: 'Local edit' });
    await vi.advanceTimersByTimeAsync(1500);

    const reloaded = autosave.applyConflictReload();

    expect(reloaded).toEqual(server);
    expect(autosave.localContent).toEqual({ title: 'Theirs', bodyMd: 'Their body' });
    expect(autosave.version).toBe(9);
    expect(autosave.hasUnsavedChanges).toBe(false);
    expect(save).toHaveBeenCalledOnce();
    autosave.destroy();
  });

  it('reports Failed and can retry', async () => {
    vi.useFakeTimers();
    const save = vi
      .fn<(id: string, input: UpdateNoteInput) => Promise<NoteDto>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(async (_id, input) => savedFrom(input, input.version + 1));

    const autosave = new NoteAutosave({
      noteId: 'note-1',
      initialVersion: 1,
      initialTitle: 'Note',
      initialBodyMd: '',
      save,
    });
    autosave.update({ bodyMd: 'Hello' });
    await vi.advanceTimersByTimeAsync(1500);

    expect(autosave.status).toBe('failed');
    expect(autosave.hasUnsavedChanges).toBe(true);

    autosave.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave.status).toBe('saved');
    expect(autosave.hasUnsavedChanges).toBe(false);
    autosave.destroy();
  });
});
