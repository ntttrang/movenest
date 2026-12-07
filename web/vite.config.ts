import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  build: {
    // Emit dist/.vite/manifest.json for scripts/bundle-budget.mjs
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/zod')) return 'zod'
          if (id.includes('node_modules/@mediapipe')) return 'vision'
          if (
            id.includes('node_modules/aws-amplify') ||
            id.includes('node_modules/@aws-amplify') ||
            id.includes('node_modules/@aws-sdk')
          ) {
            return 'amplify'
          }
          // Lazy activity chunks (also reached via dynamic import())
          if (id.includes('/activities/targetsActivity')) return 'activity-targets'
          if (id.includes('/activities/dodgeActivity')) return 'activity-dodge'
          if (id.includes('/activities/yogaActivity')) return 'activity-yoga'
          if (id.includes('/pose/landmarker')) return 'vision'
        },
      },
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
})
