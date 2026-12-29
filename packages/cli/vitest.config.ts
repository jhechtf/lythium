import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.{test,spec}.ts'],
    // Many tests spawn real `git` and `ly` processes, which can pass the 5s
    // default when CI runs other packages' suites at the same time.
    testTimeout: 30_000,
  },
});
