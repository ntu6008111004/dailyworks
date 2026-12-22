import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

// Screens and browser services of the installable app. Pure logic and the
// service worker are covered by node --test (npm run test:pwa).
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: 1000 },
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'https://work.example/' } },
    include: ['test/ui/**/*.test.{js,jsx}'],
    restoreMocks: true,
    unstubGlobals: true,
    coverage: {
      provider: 'v8',
      include: [
        'src/services/pushService.js',
        'src/services/pwaInstall.js',
        'src/hooks/useBriefingLink.js',
        'src/components/InstallBanner.jsx',
        'src/components/NotificationPermissionModal.jsx',
        'src/components/PushSettings.jsx',
        'src/components/PwaBridge.jsx',
        'src/components/UpdateNotifier.jsx',
        'src/views/Install.jsx',
      ],
      thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
    },
  },
})
