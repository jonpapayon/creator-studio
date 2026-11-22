import { defineConfig } from 'vitest/config';

/** Prueba de extremo a extremo: genera material, procesa y verifica un MP4 real. Tarda varios minutos. */
export default defineConfig({
  test: {
    include: ['tests/e2e/**/*.test.ts'],
    testTimeout: 1_800_000,
    hookTimeout: 1_800_000,
    pool: 'forks',
    fileParallelism: false,
  },
});
