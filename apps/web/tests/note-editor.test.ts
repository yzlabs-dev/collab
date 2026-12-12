import NoteEditor from '$lib/features/notes/editor/NoteEditor.svelte';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

describe('NoteEditor', () => {
  it('exposes labelled toolbar buttons with pressed states', async () => {
    const onchange = vi.fn();
    const { container } = render(NoteEditor, { props: { bodyMd: '# Hello', onchange } });

    expect(screen.getByRole('textbox', { name: 'Note body' })).toBeInTheDocument();
    expect(screen.getByRole('toolbar', { name: 'Note formatting' })).toBeInTheDocument();

    for (const name of [
      'Bold',
      'Italic',
      'Strikethrough',
      'Inline code',
      'Heading 1',
      'Bullet list',
      'Numbered list',
      'Checklist',
      'Quote',
      'Code block',
      'Link',
      'Insert table',
      'Horizontal rule',
    ]) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }

    const bold = screen.getByRole('button', { name: 'Bold' });
    expect(bold).toHaveAttribute('aria-pressed', 'false');
    expect(bold).toHaveAttribute('aria-keyshortcuts', 'Control+B Meta+B');
    await fireEvent.click(bold);
    expect(bold).toHaveAttribute('aria-pressed');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Bold (on|off)\./));
    await expectNoViolations(container);
  });

  it('round-trips raw Markdown through the source toggle', async () => {
    const onchange = vi.fn();
    render(NoteEditor, { props: { bodyMd: '**Bold** text', onchange } });

    await fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    const source = screen.getByLabelText('Markdown source');
    expect(source).toHaveValue('**Bold** text');

    await fireEvent.input(source, { target: { value: '# Changed source' } });
    expect(onchange).toHaveBeenCalledWith('# Changed source');

    await fireEvent.click(screen.getByRole('button', { name: 'Rich text' }));
    expect(screen.getByRole('textbox', { name: 'Note body' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Markdown source')).not.toBeInTheDocument();
  });

  it('rejects unsafe link targets in the link dialog', async () => {
    render(NoteEditor, { props: { bodyMd: 'text', onchange: vi.fn() } });

    await fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const dialog = await screen.findByRole('dialog');
    const input = screen.getByLabelText('Link URL');
    await fireEvent.input(input, { target: { value: 'javascript:alert(1)' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Apply link' }));
    expect(screen.getByText('Use an http(s) or mailto: link.')).toBeVisible();
    expect(dialog).toBeInTheDocument();

    await fireEvent.input(input, { target: { value: 'https://example.com' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Apply link' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('is read-only when the project is archived', () => {
    render(NoteEditor, { props: { bodyMd: '# Archived', readOnly: true, onchange: vi.fn() } });

    expect(screen.getByRole('textbox', { name: 'Note body' })).toHaveAttribute(
      'contenteditable',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Bold' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Markdown' })).toBeEnabled();
  });
});
