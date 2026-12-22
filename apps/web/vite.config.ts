import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: {
    // Vite 8's `baseline-widely-available` default with Firefox raised from 114
    // to 115, the first release with Array.prototype.toSorted.
    target: ['chrome111', 'edge111', 'firefox115', 'safari16.4', 'ios16.4'],
  },
  plugins: [
    tailwindcss(),
    // SvelteKit 3 reads its config here; svelte.config.js is no longer supported.
    sveltekit({
      compilerOptions: {
        experimental: {
          async: true,
        },
      },
      // Cloudflare Workers; deploy config in wrangler.jsonc.
      adapter: adapter(),
      experimental: {
        remoteFunctions: true,
      },
    }),
  ],
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'client',
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
          include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
          exclude: ['src/lib/server/**'],
          setupFiles: ['./vitest-setup-client.ts'],
        },
      },
      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
        },
      },
    ],
  },
});
