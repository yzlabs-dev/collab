export function resolve(route: string, params?: Record<string, string | undefined>): string {
  let path = route;
  for (const [key, value] of Object.entries(params ?? {})) {
    path = path.replace(`[${key}]`, value ?? '');
  }
  // Route groups like `(app)` are not part of the URL.
  path = path
    .split('/')
    .filter((segment) => !segment.startsWith('('))
    .join('/');
  return path.startsWith('/') ? path : `/${path}`;
}

export const base = '';
export const assets = '';
