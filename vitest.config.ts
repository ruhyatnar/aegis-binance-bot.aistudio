import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/bot/tests/**/*.spec.ts'],
    environment: 'node',
  },
});
