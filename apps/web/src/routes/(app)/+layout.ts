import { redirect } from '@sveltejs/kit';
import { session } from '$lib/stores/session.svelte';

/** Guards every app route: 401 → login with return path; admin-only paths. */
export const load = async ({ url }: { url: URL }) => {
  const user = await session.load();
  if (!user) {
    const next = encodeURIComponent(`${url.pathname}${url.search}`);
    redirect(302, `/login?next=${next}`);
  }
  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
    if (user.role !== 'admin') {
      redirect(302, '/');
    }
  }
  return { user };
};
