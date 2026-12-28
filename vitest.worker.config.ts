import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['worker/**/*.spec.ts'],
    environment: 'node',
  },
});