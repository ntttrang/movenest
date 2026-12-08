/**
 * Vite dev + preview middleware for local Phone Cam signaling.
 * Not referenced by client source, so it stays out of the bundle.
 */
import { lanIpv4, phoneSignalMiddleware } from './signal.mjs'

export function phoneSignalPlugin() {
  const middleware = phoneSignalMiddleware()
  return {
    name: 'movenest-phone-signal',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(middleware)
      logLan(server)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
      logLan(server)
    },
  }
}

function logLan(server) {
  if (process.env.PHONE_CAM !== '1') return
  const httpServer = server.httpServer
  if (!httpServer) return
  httpServer.once('listening', () => {
    const addr = httpServer.address()
    const port = addr && typeof addr === 'object' ? addr.port : ''
    const host = lanIpv4() ?? 'localhost'
    const suffix = port ? `:${port}` : ''
    console.log(`\n  Phone Cam LAN  https://${host}${suffix}/`)
    console.log('  On the phone, accept the self-signed certificate warning once.\n')
  })
}
