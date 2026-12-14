/** Conversation is immersive on mobile: no bottom nav, back arrow and title. */
export const load = () => ({
  layout: 'bleed' as const,
  immersive: true,
  pageTitle: 'Chat',
  backHref: '/chat',
});
