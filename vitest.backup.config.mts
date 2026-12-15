import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/backup.integration.ts'], testTimeout: 60000, hookTimeout: 60000 } });
