import UploadPanel from '$lib/features/documents/UploadPanel.svelte';
import type { DocumentDto } from '@collab/shared';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function document(name: string): DocumentDto {
  return {
    id: `doc-${name}`,
    fileId: `file-${name}`,
    projectId: 'project-1',
    folderId: 'folder-1',
    visibility: 'public',
    name,
    mimeType: 'application/pdf',
    sizeBytes: 1024,
    createdBy: 'user-1',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

class MockXhr {
  static instances: MockXhr[] = [];
  upload: { onprogress: ((event: ProgressEvent) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  headers: Record<string, string> = {};
  body: FormData | null = null;
  url = '';
  status = 0;
  responseText = '';
  aborted = false;

  open(_method: string, url: string): void {
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value;
  }

  send(body: FormData): void {
    this.body = body;
    MockXhr.instances.push(this);
  }

  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }

  progress(loaded: number, total: number): void {
    this.upload.onprogress?.({ loaded, total } as ProgressEvent);
  }

  respond(status: number, body: unknown): void {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.onload?.();
  }
}

function file(name: string): File {
  return new File(['content'], name, { type: 'application/pdf' });
}

beforeEach(() => {
  MockXhr.instances = [];
  vi.stubGlobal('XMLHttpRequest', MockXhr);
});

afterEach(() => vi.unstubAllGlobals());

describe('UploadPanel', () => {
  it('uploads into the selected folder with visibility and announced progress', async () => {
    const user = userEvent.setup();
    const onuploaded = vi.fn();
    render(UploadPanel, {
      props: {
        scope: 'project',
        projectId: 'project-1',
        folderId: 'folder-1',
        folderName: 'Contracts',
        onuploaded,
      },
    });

    await user.upload(screen.getByLabelText('Choose files to upload'), file('report.pdf'));
    await waitFor(() => expect(MockXhr.instances).toHaveLength(1));
    const request = MockXhr.instances[0]!;

    const form = request.body!;
    expect(request.url).toBe('/api/v1/documents');
    expect(request.headers['X-Requested-With']).toBe('collab');
    expect(form.get('projectId')).toBe('project-1');
    expect(form.get('folderId')).toBe('folder-1');
    expect(form.get('visibility')).toBe('public');
    expect((form.get('file') as File).name).toBe('report.pdf');

    request.progress(50, 100);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Uploading report.pdf: 50 percent.'),
    );

    request.respond(201, document('report.pdf'));
    await waitFor(() => expect(onuploaded).toHaveBeenCalledOnce());
    expect(screen.getByRole('progressbar', { name: 'Uploaded report.pdf' })).toHaveAttribute(
      'value',
      '100',
    );
  });

  it('cancels the real request and queues multiple files one at a time', async () => {
    const user = userEvent.setup();
    const onuploaded = vi.fn();
    render(UploadPanel, {
      props: { scope: 'project', projectId: 'project-1', folderId: null, onuploaded },
    });

    await user.upload(screen.getByLabelText('Choose files to upload'), [
      file('one.pdf'),
      file('two.pdf'),
    ]);
    await waitFor(() => expect(MockXhr.instances).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: 'Cancel upload of one.pdf' }));
    await waitFor(() => expect(MockXhr.instances[0]!.aborted).toBe(true));
    expect(screen.getByText(/Cancelled/)).toBeVisible();

    await waitFor(() => expect(MockXhr.instances).toHaveLength(2));
    MockXhr.instances[1]!.respond(201, document('two.pdf'));
    await waitFor(() => expect(onuploaded).toHaveBeenCalledOnce());
  });

  it('forces private visibility in the personal scope', async () => {
    const user = userEvent.setup();
    render(UploadPanel, { props: { scope: 'personal', folderId: null } });

    expect(screen.queryByLabelText('Visibility')).not.toBeInTheDocument();
    expect(screen.getByText('Private to you')).toBeVisible();

    await user.upload(screen.getByLabelText('Choose files to upload'), file('private.pdf'));
    await waitFor(() => expect(MockXhr.instances).toHaveLength(1));
    const form = MockXhr.instances[0]!.body!;
    expect(form.get('projectId')).toBeNull();
    expect(form.get('visibility')).toBeNull();
  });
});
