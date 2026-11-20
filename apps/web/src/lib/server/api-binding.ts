/** A Cloudflare service binding: calls another Worker without a public URL. */
export interface ServiceBinding {
  fetch(request: Request): Promise<Response>;
}

/**
 * Sends requests for the Lythium API through its service binding when there is
 * one. Deployed, the API has no public URL, and Cloudflare blocks one Worker
 * from fetching another on the same `workers.dev` subdomain. Everything else,
 * and local development (no binding), uses the regular `fetch`.
 */
export function fetchApi(
  request: Request,
  {
    apiUrl,
    binding,
    fetch,
  }: {
    apiUrl: string;
    binding: ServiceBinding | undefined;
    fetch: typeof globalThis.fetch;
  },
): Promise<Response> {
  const isApi = new URL(request.url).origin === new URL(apiUrl).origin;
  return binding && isApi ? binding.fetch(request) : fetch(request);
}
