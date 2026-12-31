/**
 * A `?next=` / `?redirect=` value is only followed if it's a path on this
 * site. Anything else (another origin, `//host`, `/\host`, javascript:) falls
 * back, so a crafted link can't bounce someone off-site after they sign in.
 */
export function safeReturnPath(value: string | null | undefined, fallback = '/dashboard'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return fallback;
  }
  return value;
}
