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
