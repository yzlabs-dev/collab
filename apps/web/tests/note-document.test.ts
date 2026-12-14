import NoteDocument from '$lib/features/notes/NoteDocument.svelte';
import { session } from '$lib/stores/session.svelte';
import type { NoteDto } from '@collab/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FakeNoteEditor from './fixtures/fake-note-editor.svelte';

const user = {
  id: 'u-user',
  email: 'user@example.com',
  name: 'Una User',
  avatarUrl: null,
  role: 'member' as const,
  timezone: 'UTC',
};

function note(overrides: Partial<NoteDto> = {}): NoteDto {
  return {
    id: 'note-1',
    projectId: 'project-1',
    folderId: null,
    visibility: 'private',
    title: 'My note',
    bodyMd: '# Body\n\nPlain text',
    createdBy: 'u-user',
    lastEditedBy: 'u-user',
    version: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderNote(props: { readOnly?: boolean; note?: NoteDto } = {}) {
  return render(NoteDocument, {
    props: {
      scope: 'project' as const,
      noteId: 'note-1',
      projectId: 'project-1',
      readOnly: props.readOnly,
      editor: FakeNoteEditor,
    },
  });
}

beforeEach(() => {
  session.user = user;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  session.user = null;
});

describe('NoteDocument', () => {
  it('autosaves title and body after 1.5 s with the loaded version', async () => {
    const noteValue = note();
    let saved: NoteDto | null = null;
    const patchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if ((init?.method ?? 'GET') === 'GET') return json(noteValue);
        if (init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          patchCalls.push({ url, body });
          saved = note({
            title: String(body.title),
            bodyMd: String(body.bodyMd),
            version: 2,
            updatedAt: 2,
          });
          return json(saved);
        }
        return json({ error: { code: 'internal', message: `unexpected ${url}` } }, 500);
      }),
    );

    renderNote();
    const title = await screen.findByDisplayValue('My note');
    const body = screen.getByLabelText('Note body');

    vi.useFakeTimers();
    await fireEvent.input(title, { target: { value: 'Renamed note' } });
    await fireEvent.input(body, { target: { value: 'New body' } });
    await vi.advanceTimersByTimeAsync(1499);
    expect(patchCalls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);

    expect(patchCalls).toHaveLength(1);
    expect(patchCalls[0]?.url).toContain('/api/v1/notes/note-1');
    expect(patchCalls[0]?.body).toMatchObject({
      version: 1,
      title: 'Renamed note',
      bodyMd: 'New body',
    });
    expect(saved).not.toBeNull();
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    expect(screen.getByText('v2')).toBeInTheDocument();
  });

  it('shows a conflict banner with a copyable local version and reloads theirs', async () => {
    const noteValue = note();
    const server = note({
      title: 'Theirs',
      bodyMd: 'Server body',
      version: 5,
      lastEditedBy: 'u-other',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'GET') return json(noteValue);
        return json(
          {
            error: {
              code: 'version_conflict',
              message: 'The note changed',
              details: { note: server },
            },
          },
          409,
        );
      }),
    );

    renderNote();
    const title = await screen.findByDisplayValue('My note');
    const body = screen.getByLabelText('Note body');

    vi.useFakeTimers();
    await fireEvent.input(title, { target: { value: 'My local title' } });
    await fireEvent.input(body, { target: { value: 'My local body' } });
    await vi.advanceTimersByTimeAsync(1500);

    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText('Someone else edited this note.')).toBeVisible();

    await fireEvent.click(within(banner).getByRole('button', { name: 'Reload their version' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Your local version')).toHaveValue('My local body');

    await fireEvent.click(within(dialog).getByRole('button', { name: 'Reload their version' }));

    expect(screen.getByDisplayValue('Theirs')).toBeInTheDocument();
    expect(screen.getByLabelText('Note body')).toHaveValue('Server body');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('v5')).toBeInTheDocument();
  });

  it('overwrites the server copy with the local version and the server version number', async () => {
    const noteValue = note();
    const server = note({ title: 'Theirs', bodyMd: 'Server body', version: 7 });
    const patchCalls: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'GET') return json(noteValue);
        if (init?.method === 'PATCH') {
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          patchCalls.push(body);
          if (patchCalls.length === 1) {
            return json(
              {
                error: {
                  code: 'version_conflict',
                  message: 'The note changed',
                  details: { note: server },
                },
              },
              409,
            );
          }
          return json(
            note({
              title: String(body.title),
              bodyMd: String(body.bodyMd),
              version: 8,
              updatedAt: 8,
            }),
          );
        }
        return json({ error: { code: 'internal', message: 'unexpected' } }, 500);
      }),
    );

    renderNote();
    await screen.findByDisplayValue('My note');
    const body = screen.getByLabelText('Note body');

    vi.useFakeTimers();
    await fireEvent.input(body, { target: { value: 'Keep my body' } });
    await vi.advanceTimersByTimeAsync(1500);
    const banner = await screen.findByRole('alert');
    await fireEvent.click(within(banner).getByRole('button', { name: 'Overwrite' }));
    await vi.advanceTimersByTimeAsync(0);

    await waitFor(() => expect(patchCalls).toHaveLength(2));
    expect(patchCalls[1]).toMatchObject({ version: 7, bodyMd: 'Keep my body' });
    await waitFor(() => expect(screen.getByText('Saved')).toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('confirms before making a private project note public', async () => {
    const noteValue = note({ visibility: 'private' });
    let published = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/notes/note-1/publish') && init?.method === 'POST') {
          published = true;
          return json(note({ visibility: 'public', version: 2, updatedAt: 2 }));
        }
        return json(noteValue);
      }),
    );

    renderNote();
    await screen.findByDisplayValue('My note');
    await fireEvent.click(screen.getByRole('button', { name: 'Change visibility' }));
    await fireEvent.click(await screen.findByRole('menuitem', { name: 'Make public…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Make this note public?' });
    expect(within(dialog).getByText(/cannot be undone/i)).toBeVisible();
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Make public' }));

    await waitFor(() => expect(published).toBe(true));
    expect(screen.getByText('Public')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Change visibility' })).not.toBeInTheDocument();
  });

  it('renders archived notes read-only through the sanitizing renderer', async () => {
    const noteValue = note({
      folderId: null,
      title: 'Archived note',
      bodyMd: '# Read only\n\n<script>alert(1)</script>\n\n[bad](javascript:alert(1))',
      projectId: 'project-1',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(noteValue)),
    );

    const { container } = renderNote({ readOnly: true });
    expect(await screen.findByDisplayValue('Archived note')).toHaveAttribute('readonly');
    expect(screen.queryByLabelText('Note body')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change visibility' })).not.toBeInTheDocument();
    expect(screen.getByText('This project is archived. The note is read-only.')).toBeVisible();
    expect(container.querySelector('script')).toBeNull();
    const bad = screen.getByText('bad');
    expect(bad).not.toHaveAttribute('href');
  });
});
