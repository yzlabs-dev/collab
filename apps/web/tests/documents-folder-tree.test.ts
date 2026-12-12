import FolderTree from '$lib/components/ui/FolderTree.svelte';
import type { FolderDto } from '@collab/shared';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

function folder(id: string, name: string, parentId: string | null = null): FolderDto {
  return { id, kind: 'document', projectId: 'project-1', parentId, name };
}

const folders = [folder('contracts', 'Contracts'), folder('signed', 'Signed', 'contracts')];

describe('Document folder tree', () => {
  it('uses document wording and offers a menu Move to… alternative', async () => {
    const user = userEvent.setup();
    const onselect = vi.fn();
    const onmove = vi.fn();

    render(FolderTree, {
      props: {
        folders,
        label: 'Document folders',
        allLabel: 'All documents',
        selectedId: null,
        onselect,
        onmove,
      },
    });

    expect(screen.getByRole('tree', { name: 'Document folders' })).toBeInTheDocument();
    expect(screen.getByRole('treeitem', { name: 'All documents' })).toBeInTheDocument();

    const contracts = screen.getByRole('treeitem', { name: 'Contracts' });
    contracts.focus();
    await user.keyboard('{Enter}');
    expect(onselect).toHaveBeenCalledWith('contracts');

    await user.click(screen.getByRole('button', { name: 'Actions for Contracts' }));
    await screen.findByRole('menu', { hidden: true });
    await user.click(screen.getByText('Move to…'));
    expect(onmove).toHaveBeenCalledWith(folders[0]);
  });
});
