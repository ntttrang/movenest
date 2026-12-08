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
        // Manual chunk names must not swallow shared modules into the first load.
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (id.includes('node_modules/zod')) return 'zod'
          if (id.includes('node_modules/uqr')) return 'uqr'
          if (id.includes('/catalogData')) return 'catalog'
          if (id.includes('node_modules/@mediapipe')) return 'vision'
          if (
            id.includes('node_modules/aws-amplify') ||
            id.includes('node_modules/@aws-amplify') ||
            id.includes('node_modules/@aws-sdk')
          ) {
            return 'amplify'
          }
          if (id.includes('/pose/landmarker')) return 'vision'
          if (id.includes('/activities/party/kit/')) return 'minigame-kit'
          if (id.includes('/activities/games/dumpling/')) return 'dumpling-art'
          if (id.includes('/activities/gym/')) return 'gym'
          if (id.includes('/activities/yoga/')) return 'yoga'
          if (id.includes('/activities/rooftop/')) return 'rooftop'
          if (id.includes('node_modules/three')) return 'rooftop-three'
        },
      },
    },
  },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
  },
})
