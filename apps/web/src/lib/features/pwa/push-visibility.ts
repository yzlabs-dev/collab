/**
 * Whether an incoming push should produce a system notification.
 *
 * A focused, visible window already receives the same event in-app over the
 * WebSocket (`notification.created`), so a banner would double-notify. Test
 * pushes opt out: they exist to prove the device can show a banner, and a test
 * that is silently suppressed looks exactly like a broken deployment.
 */
export interface PushBannerDecision {
  type: string;
  force?: boolean;
}

export function shouldShowPushBanner(
  payload: PushBannerDecision,
  hasFocusedVisibleWindow: boolean,
): boolean {
  return payload.force === true || !hasFocusedVisibleWindow;
}
