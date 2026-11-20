/** Bindings from `wrangler.jsonc`. Emulated by the adapter in development. */
declare module 'cloudflare:workers' {
  export const env: {
    /** The Lythium API Worker. Only bound in deployed environments. */
    API?: import('#lib/server/api-binding.ts').ServiceBinding;
  };
}
