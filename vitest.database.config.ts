import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['tests/database/**/*.spec.ts'], environment: 'node', fileParallelism: false },
})
