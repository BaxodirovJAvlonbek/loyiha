import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/redis.integration.ts'], testTimeout: 30000, hookTimeout: 30000 } });
