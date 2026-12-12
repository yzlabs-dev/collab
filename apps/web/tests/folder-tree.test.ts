import FolderTree from '$lib/components/ui/FolderTree.svelte';
import type { FolderDto } from '@collab/shared';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function folder(id: string, name: string, parentId: string | null = null): FolderDto {
  return { id, kind: 'note', projectId: 'project-1', parentId, name };
}

const folders = [
  folder('work', 'Work'),
  folder('design', 'Design', 'work'),
  folder('personal', 'Personal'),
];

describe('FolderTree', () => {
  it('is an ARIA tree and moves focus with arrow keys', async () => {
    const user = userEvent.setup();
    const { container } = render(FolderTree, {
      props: { folders, selectedId: null, onselect: vi.fn() },
    });

    expect(screen.getByRole('tree', { name: 'Note folders' })).toBeInTheDocument();
    const all = screen.getByRole('treeitem', { name: 'All notes' });
    const work = screen.getByRole('treeitem', { name: 'Work' });
    const design = screen.getByRole('treeitem', { name: 'Design' });
    const personal = screen.getByRole('treeitem', { name: 'Personal' });
    await waitFor(() => expect(design).toBeInTheDocument());

    all.focus();
    await user.keyboard('{ArrowDown}');
    expect(personal).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(work).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(design).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(work).toHaveFocus();
    await user.keyboard('{Home}');
    expect(all).toHaveFocus();
    await user.keyboard('{End}');
    expect(design).toHaveFocus();

    await expectNoViolations(container);
  });

  it('expands and collapses branches with Left and Right', async () => {
    const user = userEvent.setup();
    render(FolderTree, { props: { folders, selectedId: null, onselect: vi.fn() } });

    const work = screen.getByRole('treeitem', { name: 'Work' });
    await waitFor(() => expect(screen.getByRole('treeitem', { name: 'Design' })).toBeVisible());

    work.focus();
    await user.keyboard('{ArrowLeft}');
    expect(work).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('treeitem', { name: 'Design' })).not.toBeInTheDocument();

    await user.keyboard('{ArrowRight}');
    expect(work).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('treeitem', { name: 'Design' })).toBeInTheDocument();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('treeitem', { name: 'Design' })).toHaveFocus();
  });

  it('selects with Enter or Space and exposes actionable menus', async () => {
    const user = userEvent.setup();
    const onselect = vi.fn();
    const onrename = vi.fn();
    const onmove = vi.fn();
    const ondelete = vi.fn();

    render(FolderTree, {
      props: { folders, selectedId: null, onselect, onrename, onmove, ondelete },
    });

    const work = screen.getByRole('treeitem', { name: 'Work' });
    work.focus();
    await user.keyboard('{Enter}');
    expect(onselect).toHaveBeenCalledWith('work');

    const all = screen.getByRole('treeitem', { name: 'All notes' });
    all.focus();
    await user.keyboard(' ');
    expect(onselect).toHaveBeenCalledWith(null);

    const actions = screen.getByRole('button', { name: 'Actions for Work' });
    actions.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menu', { hidden: true })).toBeInTheDocument());
    await user.click(screen.getByText('Rename'));
    expect(onrename).toHaveBeenCalledWith(folders[0]);
    expect(onmove).not.toHaveBeenCalled();
    expect(ondelete).not.toHaveBeenCalled();
  });

  it('hides folder actions in read-only mode', () => {
    render(FolderTree, {
      props: { folders, selectedId: null, readOnly: true, onselect: vi.fn() },
    });

    expect(screen.queryByRole('button', { name: 'Actions for Work' })).not.toBeInTheDocument();
  });
});
