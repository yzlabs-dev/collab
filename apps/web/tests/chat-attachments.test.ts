import type { DocumentDto } from '@collab/shared';
import AttachmentList from '$lib/features/chat/attachments/AttachmentList.svelte';
import DocumentSharePicker from '$lib/features/chat/attachments/DocumentSharePicker.svelte';
import PendingAttachmentList from '$lib/features/chat/attachments/PendingAttachmentList.svelte';
import type { PendingUpload } from '$lib/features/chat/attachments/types';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const document: DocumentDto = {
  id: 'document-1',
  fileId: 'file-doc',
  projectId: null,
  folderId: null,
  visibility: 'private',
  name: 'Roadmap',
  mimeType: 'application/pdf',
  sizeBytes: 4096,
  createdBy: 'user-me',
  createdAt: 1,
  updatedAt: 1,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AttachmentList', () => {
  it('renders image thumbnails and file chips with download links', () => {
    render(AttachmentList, {
      props: {
        attachments: [
          {
            fileId: 'file-image',
            name: 'photo.png',
            mimeType: 'image/png',
            sizeBytes: 1024,
            previewable: true,
          },
          {
            fileId: 'file-pdf',
            name: 'spec.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 2048,
            previewable: true,
          },
        ],
      },
    });

    expect(screen.getByRole('img', { name: 'photo.png' })).toHaveAttribute(
      'src',
      '/api/v1/files/file-image/preview',
    );
    expect(screen.getByRole('link', { name: 'Download photo.png' })).toHaveAttribute(
      'href',
      '/api/v1/files/file-image/download',
    );
    expect(screen.getByRole('link', { name: /Download spec.pdf/ })).toHaveAttribute(
      'href',
      '/api/v1/files/file-pdf/download',
    );
  });
});

describe('PendingAttachmentList', () => {
  it('shows progress and cancels an upload', async () => {
    const user = userEvent.setup();
    const oncancel = vi.fn();
    const item: PendingUpload = {
      id: 'upload-1',
      file: new File(['report'], 'report.pdf', { type: 'application/pdf' }),
      status: 'uploading',
      progress: 40,
      error: '',
      uploaded: null,
      previewUrl: '',
    };
    const { container } = render(PendingAttachmentList, {
      props: {
        uploads: [item],
        shared: [],
        busy: false,
        oncancel,
        onremoveupload: vi.fn(),
        onremoveshared: vi.fn(),
      },
    });

    expect(screen.getByText('report.pdf')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: /report.pdf uploading/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel upload of report.pdf' }));
    expect(oncancel).toHaveBeenCalledWith('upload-1');
    await expectNoViolations(container);
  });
});

describe('DocumentSharePicker', () => {
  it('lists readable documents and adds one to the message', async () => {
    const user = userEvent.setup();
    const onselect = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/documents?')) {
          return json({ items: [document], nextCursor: null });
        }
        if (url.includes('/projects')) return json([]);
        return json({ error: { code: 'internal', message: url } });
      }),
    );

    render(DocumentSharePicker, {
      props: {
        open: true,
        selectedIds: [],
        remaining: 5,
        onselect,
      },
    });

    const share = await screen.findByRole('button', { name: 'Share Roadmap' });
    await user.click(share);
    expect(onselect).toHaveBeenCalledWith(document);
    await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible());
  });
});
