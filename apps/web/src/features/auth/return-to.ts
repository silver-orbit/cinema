/**
 * Only same-origin absolute paths are safe redirect targets: `//host` and `/\host`
 * are protocol-relative URLs, and control characters (which browsers strip, so
 * `/\t/evil.com` becomes `//evil.com`) are rejected. Anything else falls back to `/`.
 */
export function safeReturnTo(value: unknown): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value[1] === '/' ||
    value[1] === '\\' ||
    // eslint-disable-next-line no-control-regex
    /[\x00-\x1f\x7f]/.test(value)
  ) {
    return '/';
  }
  return value;
}

export function loginPath(returnTo: string): string {
  return `/login?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
}
