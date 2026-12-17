import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Keep unit tests isolated from the app's .env.local. Browser/E2E tests
  // supply their own staging configuration through the Playwright process.
  envDir: './tests',
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/setupTests.ts'],
    css: false,
    exclude: ['**/node_modules/**', '**/tests/e2e/**', '**/*.e2e.{test,spec}.?(c|m)[jt]s?(x)'],
  },
})
