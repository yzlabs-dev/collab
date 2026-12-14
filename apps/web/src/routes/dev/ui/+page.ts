import { dev } from '$app/environment';
import { error } from '@sveltejs/kit';

/** Development-only primitive gallery. Never part of the shipped app surface. */
export const load = () => {
  if (!dev && import.meta.env.VITE_UI_GALLERY !== '1') error(404, 'Not found');
  return {};
};
