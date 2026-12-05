import { defineConfig } from 'vitest/config';

// The tests cover the pure modules (race building, the battle detector, the
// upstream pacing), so they run in plain Node without the Cloudflare plugin.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'] },
});
