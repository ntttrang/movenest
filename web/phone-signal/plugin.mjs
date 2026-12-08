/**
 * Vite dev + preview middleware for local Phone Cam signaling.
 * Not referenced by client source, so it stays out of the bundle.
 */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { certFingerprint } from './cert.mjs'
import { lanIpv4, phoneSignalMiddleware } from './signal.mjs'

export function phoneSignalPlugin() {
  const middleware = phoneSignalMiddleware()
  return {
    name: 'movenest-phone-signal',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(middleware)
      logLan(server, middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
      logLan(server, middleware)
    },
  }
}

function logLan(server, middleware) {
  const httpServer = server.httpServer
  if (!httpServer) return
  httpServer.once('listening', () => {
    const addr = httpServer.address()
    const open = addr && typeof addr === 'object' && (addr.address === '0.0.0.0' || addr.address === '::')
    middleware.setAdvertiseLan(Boolean(open))
    if (process.env.PHONE_CAM !== '1') return
    const port = addr && typeof addr === 'object' ? addr.port : ''
    const host = lanIpv4() ?? 'localhost'
    const suffix = port ? `:${port}` : ''
    console.log(`\n  Phone Cam LAN  https://${host}${suffix}/`)
    const certPath = join(dirname(fileURLToPath(import.meta.url)), '..', '.phone-cam-cert', 'cert.pem')
    if (existsSync(certPath)) console.log(`  ${certFingerprint(certPath)}`)
    console.log('  On the phone, accept the warning once. Stop if that fingerprint differs.\n')
  })
}
