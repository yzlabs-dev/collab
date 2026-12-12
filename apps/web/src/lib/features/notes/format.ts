/** Short "updated" label for note rows. */
export function formatUpdated(timestamp: number): string {
  const now = Date.now();
  const delta = timestamp - now;
  const absolute = Math.abs(delta);
  const formatter = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

  if (absolute < 60_000) return 'just now';
  if (absolute < 3_600_000) return formatter.format(Math.round(delta / 60_000), 'minute');
  if (absolute < 86_400_000) return formatter.format(Math.round(delta / 3_600_000), 'hour');
  if (absolute < 2_592_000_000) return formatter.format(Math.round(delta / 86_400_000), 'day');
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
