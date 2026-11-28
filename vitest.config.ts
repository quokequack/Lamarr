import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  test: {
    include: ['tests/unit/**/*.spec.ts'],
    maxWorkers: 2,
    environment: 'jsdom',
    setupFiles: ['./tests/unit/setup.ts'],
    server: {
      deps: {
        inline: ['vuetify'],
      },
    },
  },
})
