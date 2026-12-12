import UploadDropzone from '$lib/features/documents/UploadDropzone.svelte';
import { MAX_UPLOAD_BYTES } from '@collab/shared';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoViolations } from './a11y';

function fileWithSize(name: string, type: string, size: number): File {
  const file = new File(['content'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('UploadDropzone', () => {
  it('rejects oversized and blocked files after friendly inline checks', async () => {
    const user = userEvent.setup();
    const onselect = vi.fn();
    render(UploadDropzone, { props: { onselect } });

    const oversized = fileWithSize('archive.pdf', 'application/pdf', MAX_UPLOAD_BYTES + 1);
    const blocked = fileWithSize('setup.exe', 'application/octet-stream', 1024);
    const accepted = fileWithSize('brief.pdf', 'application/pdf', 2048);

    await user.upload(screen.getByLabelText('Choose files to upload'), [
      oversized,
      blocked,
      accepted,
    ]);

    expect(onselect).toHaveBeenCalledWith([accepted]);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The limit is 25 MB per file.');
    expect(alert).toHaveTextContent('“setup.exe” is a blocked file type.');
  });

  it('keeps the picker keyboard reachable through the Choose files button', async () => {
    const user = userEvent.setup();
    render(UploadDropzone, { props: { onselect: vi.fn() } });

    const input = screen.getByLabelText('Choose files to upload') as HTMLInputElement;
    const open = vi.spyOn(input, 'click').mockImplementation(() => {});
    await user.click(screen.getByRole('button', { name: 'Choose files' }));
    expect(open).toHaveBeenCalledOnce();
  });

  it('has no axe violations at rest', async () => {
    const { container } = render(UploadDropzone, { props: { onselect: vi.fn() } });
    await expectNoViolations(container);
  });
});
