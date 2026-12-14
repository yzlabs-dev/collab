export const prerender = false;

/** Chat fills the viewport; the workspace draws its own panes. */
export const load = () => ({ layout: 'bleed' as const });
