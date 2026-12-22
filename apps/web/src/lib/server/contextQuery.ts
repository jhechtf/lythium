/**
 * The query for a context read (LYT-119): only the shown head `sha` and the
 * `path`, nothing else from the browser. The API checks both and takes the
 * repository and commit from GitHub.
 */
export function contextQuery(url: URL): string {
  const out = new URLSearchParams();
  out.set('sha', url.searchParams.get('sha') ?? '');
  out.set('path', url.searchParams.get('path') ?? '');
  return out.toString();
}
