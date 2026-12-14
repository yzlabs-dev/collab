import NoteEditor from '$lib/features/notes/editor/NoteEditor.svelte';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

describe('NoteEditor', () => {
  it('renders a borderless labelled writing surface with no permanent toolbar', () => {
    const { container } = render(NoteEditor, {
      props: { bodyMd: '# Hello', onchange: vi.fn() },
    });

    const body = screen.getByRole('textbox', { name: 'Note body' });
    expect(body).toHaveAttribute('contenteditable', 'true');
    expect(body).toHaveClass('markdown-note');
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(container.querySelector('textarea')).toBeNull();
  });

  it('renders Markdown source mode from the mode prop', async () => {
    const onchange = vi.fn();
    render(NoteEditor, {
      props: { bodyMd: '**Bold** text', mode: 'source', onchange },
    });

    const source = screen.getByLabelText('Markdown source');
    expect(source).toHaveValue('**Bold** text');

    await fireEvent.input(source, { target: { value: '# Changed source' } });
    expect(onchange).toHaveBeenCalledWith('# Changed source');
  });

  it('asks the page to toggle modes on Ctrl/Cmd+/', async () => {
    const ontogglemode = vi.fn();
    render(NoteEditor, {
      props: { bodyMd: 'text', onchange: vi.fn(), ontogglemode },
    });

    await fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note body' }), {
      key: '/',
      ctrlKey: true,
    });
    expect(ontogglemode).toHaveBeenCalledTimes(1);
  });

  it('is read-only when the project is archived', () => {
    render(NoteEditor, {
      props: { bodyMd: '# Archived', readOnly: true, onchange: vi.fn() },
    });

    expect(screen.getByRole('textbox', { name: 'Note body' })).toHaveAttribute(
      'contenteditable',
      'false',
    );
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('has no accessibility violations', async () => {
    const { container } = render(NoteEditor, {
      props: { bodyMd: 'Body', onchange: vi.fn() },
    });
    await expectNoViolations(container);
  });
});
