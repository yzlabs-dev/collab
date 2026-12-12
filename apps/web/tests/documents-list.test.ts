import DocumentList from '$lib/features/documents/DocumentList.svelte';
import type { DocumentDto } from '@collab/shared';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function document(id: string, overrides: Partial<DocumentDto> = {}): DocumentDto {
  return {
    id,
    fileId: `file-${id}`,
    projectId: 'project-1',
    folderId: null,
    visibility: 'public',
    name: 'report.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2 * 1024 * 1024,
    createdBy: 'user-1',
    createdAt: Date.UTC(2026, 0, 2),
    updatedAt: Date.UTC(2026, 0, 2),
    ...overrides,
  };
}

function listProps(documents: DocumentDto[], overrides: Record<string, unknown> = {}) {
  return {
    documents,
    view: 'list' as const,
    uploaders: new Map([['user-1', 'Ada Lovelace']]),
    canEdit: () => true,
    canPublish: () => true,
    onpreview: vi.fn(),
    ondownload: vi.fn(),
    onrename: vi.fn(async () => null),
    onmove: vi.fn(),
    ondelete: vi.fn(),
    onpublish: vi.fn(),
    onchat: vi.fn(),
    ...overrides,
  };
}

async function openActions(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  const trigger = screen.getByRole('button', { name: 'Actions for report.pdf' });
  trigger.focus();
  await user.keyboard('{Enter}');
  await screen.findByRole('menu', { hidden: true });
}

describe('DocumentList', () => {
  it('shows name, type, size, uploader, date and visibility', async () => {
    const props = listProps([document('d1', { visibility: 'private' })]);
    const { container } = render(DocumentList, { props });

    expect(screen.getByRole('button', { name: 'report.pdf' })).toBeVisible();
    expect(screen.getByText('PDF')).toBeVisible();
    expect(screen.getByText('2.0 MB')).toBeVisible();
    expect(screen.getByText('Ada Lovelace')).toBeVisible();
    expect(screen.getByText('Private')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download report.pdf' })).toBeVisible();

    await userEvent.setup().click(screen.getByRole('button', { name: 'report.pdf' }));
    expect(props.onpreview).toHaveBeenCalledWith(props.documents[0]);

    await expectNoViolations(container);
  });

  it('renames inline and keeps the menu actions keyboard reachable', async () => {
    const user = userEvent.setup();
    const props = listProps([document('d1', { visibility: 'private' })]);
    render(DocumentList, { props });

    await openActions(user);
    await user.click(screen.getByText('Rename'));

    const input = screen.getByLabelText('Rename report.pdf');
    await user.clear(input);
    await user.type(input, 'renamed.pdf');
    await user.click(screen.getByRole('button', { name: 'Save name for report.pdf' }));

    await waitFor(() =>
      expect(props.onrename).toHaveBeenCalledWith(props.documents[0], 'renamed.pdf'),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Save name for report.pdf' }),
      ).not.toBeInTheDocument(),
    );

    await openActions(user);
    await user.click(screen.getByText('Move to…'));
    expect(props.onmove).toHaveBeenCalledWith(props.documents[0]);

    await openActions(user);
    await user.click(screen.getByText('Make public'));
    expect(props.onpublish).toHaveBeenCalledWith(props.documents[0]);

    await openActions(user);
    await user.click(screen.getByText('Delete'));
    expect(props.ondelete).toHaveBeenCalledWith(props.documents[0]);
  });

  it('keeps chat and downloads in read-only mode without edit actions', async () => {
    const user = userEvent.setup();
    render(DocumentList, {
      props: listProps([document('d1')], { readOnly: true }),
    });

    expect(screen.getByRole('button', { name: 'Download report.pdf' })).toBeVisible();
    await openActions(user);
    expect(screen.getByText('Chat')).toBeInTheDocument();
    expect(screen.getByText('Download')).toBeInTheDocument();
    expect(screen.queryByText('Rename')).not.toBeInTheDocument();
    expect(screen.queryByText('Delete')).not.toBeInTheDocument();
  });

  it('starts a side chat from the document menu', async () => {
    const user = userEvent.setup();
    const props = listProps([document('d1')]);
    render(DocumentList, { props });

    await openActions(user);
    await user.click(screen.getByText('Chat'));
    expect(props.onchat).toHaveBeenCalledWith(props.documents[0]);
  });

  it('renders the same items as grid cards', async () => {
    const { container } = render(DocumentList, {
      props: listProps(
        [document('d1'), document('d2', { name: 'photo.png', mimeType: 'image/png' })],
        {
          view: 'grid',
        },
      ),
    });

    expect(screen.getByRole('list')).toHaveClass('grid');
    expect(screen.getByText('Image')).toBeVisible();
    expect(screen.getByRole('button', { name: 'photo.png' })).toBeVisible();
    await expectNoViolations(container);
  });
});
