import { defineConfig } from 'vite'
import { ensureLocalCert } from './phone-signal/cert.mjs'
import { phoneSignalPlugin } from './phone-signal/plugin.mjs'

// PHONE_CAM=1 serves HTTPS on all interfaces so a phone can open the camera.
const phoneCam = process.env.PHONE_CAM === '1'
const https = phoneCam ? ensureLocalCert() : undefined
const phoneHost = https ? { https, allowedHosts: true as const } : {}

export default defineConfig({
  plugins: [phoneSignalPlugin()],
  server: {
    host: true,
    port: 5173,
    ...phoneHost,
  },
  preview: {
    host: true,
    port: 4173,
    ...phoneHost,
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
    include: ['src/**/*.test.ts', 'phone-signal/**/*.test.mjs'],
  },
})
