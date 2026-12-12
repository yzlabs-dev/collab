import DocumentPreviewDialog from '$lib/features/documents/DocumentPreviewDialog.svelte';
import type { DocumentDto } from '@collab/shared';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

function document(overrides: Partial<DocumentDto> = {}): DocumentDto {
  return {
    id: 'doc-1',
    fileId: 'file-1',
    projectId: 'project-1',
    folderId: null,
    visibility: 'public',
    name: 'report.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 4096,
    createdBy: 'user-1',
    createdAt: Date.UTC(2026, 0, 2),
    updatedAt: Date.UTC(2026, 0, 2),
    ...overrides,
  };
}

describe('DocumentPreviewDialog', () => {
  it('renders PDFs in a sandboxed iframe using the preview endpoint', () => {
    render(DocumentPreviewDialog, {
      props: { open: true, document: document(), ondownload: vi.fn() },
    });

    const frame = screen.getByTitle('Preview of report.pdf');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('src', '/api/v1/documents/doc-1/preview');
  });

  it('renders images through the preview endpoint', () => {
    render(DocumentPreviewDialog, {
      props: {
        open: true,
        document: document({ name: 'photo.png', mimeType: 'image/png' }),
        ondownload: vi.fn(),
      },
    });

    expect(screen.getByRole('img', { name: 'Preview of photo.png' })).toHaveAttribute(
      'src',
      '/api/v1/documents/doc-1/preview',
    );
  });

  it('offers only a download for unsafe-to-preview types', async () => {
    const user = userEvent.setup();
    const ondownload = vi.fn();
    render(DocumentPreviewDialog, {
      props: {
        open: true,
        document: document({ name: 'bundle.zip', mimeType: 'application/zip' }),
        ondownload,
      },
    });

    expect(screen.getByText(/cannot be previewed/)).toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download' }));
    expect(ondownload).toHaveBeenCalledOnce();
  });
});
