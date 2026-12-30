import {defineConfig, devices} from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  testMatch: '*.spec.mjs',
  fullyParallel: true,
  workers: 4,
  use: {locale: 'ar-EG', serviceWorkers: 'block'},
  projects: ['Desktop Chrome', 'Desktop Firefox', 'Desktop Safari', 'iPhone 15'].map(name => ({name, use: devices[name]})),
})
