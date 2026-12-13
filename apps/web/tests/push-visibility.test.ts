import { describe, expect, it } from 'vitest';
import { shouldShowPushBanner } from '../src/lib/features/pwa/push-visibility';

describe('shouldShowPushBanner', () => {
  it('shows a banner when no focused window is open', () => {
    expect(shouldShowPushBanner({ type: 'reminder.due' }, false)).toBe(true);
  });

  it('suppresses the banner when a focused, visible window receives it in-app', () => {
    expect(shouldShowPushBanner({ type: 'reminder.due' }, true)).toBe(false);
  });

  it('always shows a test push so the user can see the result', () => {
    expect(shouldShowPushBanner({ type: 'test', force: true }, true)).toBe(true);
  });

  it('ignores a force flag on real notifications', () => {
    expect(shouldShowPushBanner({ type: 'task.assigned', force: false }, true)).toBe(false);
  });
});
