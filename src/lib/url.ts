/** Prefix a site-relative path with the configured base. */
export function url(path = ''): string {
  return import.meta.env.BASE_URL.replace(/\/$/, '') + '/' + path.replace(/^\//, '');
}
