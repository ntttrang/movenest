/**
 * Tiny hash router — no dependencies.
 * Routes: #/, #/family, #/coach, #/play/:key, #/party, #/gym/:id, #/yoga/:id, #/phone
 */

export type AppRoute =
  | { name: 'home' }
  | { name: 'family' }
  | { name: 'coach' }
  | { name: 'play'; key: string }
  | { name: 'party' }
  | { name: 'gym'; workoutId: string }
  | { name: 'yoga'; sessionId: string }
  | { name: 'phone' }
  | { name: 'unknown'; raw: string }

function safeDecode(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export function parseHash(hash: string = location.hash): AppRoute {
  const raw = (hash.startsWith('#') ? hash.slice(1) : hash).replace(/^\//, '').split('?')[0] ?? ''
  if (!raw || raw === '') return { name: 'home' }
  const parts = raw.split('/').filter(Boolean)
  const head = parts[0]
  if (head === 'family') return { name: 'family' }
  if (head === 'coach') return { name: 'coach' }
  if (head === 'party') return { name: 'party' }
  if (head === 'phone') return { name: 'phone' }
  if (head === 'play' && parts[1]) {
    const key = safeDecode(parts[1]!)
    return key ? { name: 'play', key } : { name: 'home' }
  }
  if (head === 'gym' && parts[1]) {
    const workoutId = safeDecode(parts[1]!)
    return workoutId ? { name: 'gym', workoutId } : { name: 'home' }
  }
  if (head === 'yoga' && parts[1]) {
    const sessionId = safeDecode(parts[1]!)
    return sessionId ? { name: 'yoga', sessionId } : { name: 'home' }
  }
  return { name: 'unknown', raw }
}

export function routeToHash(route: AppRoute): string {
  switch (route.name) {
    case 'home':
      return '#/'
    case 'family':
      return '#/family'
    case 'coach':
      return '#/coach'
    case 'party':
      return '#/party'
    case 'phone':
      return '#/phone'
    case 'play':
      return `#/play/${encodeURIComponent(route.key)}`
    case 'gym':
      return `#/gym/${encodeURIComponent(route.workoutId)}`
    case 'yoga':
      return `#/yoga/${encodeURIComponent(route.sessionId)}`
    case 'unknown':
      return `#/${route.raw}`
  }
}

export function navigate(route: AppRoute): void {
  const next = routeToHash(route)
  if (location.hash === next || (route.name === 'home' && (location.hash === '' || location.hash === '#'))) {
    // Still notify listeners when already home with empty hash.
    if (route.name === 'home' && location.hash !== '#/' && location.hash !== '') {
      location.hash = '#/'
    }
    return
  }
  location.hash = next
}

export type HashListener = (route: AppRoute) => void

/** Subscribe to hash changes; returns unsubscribe. Fires once immediately. */
export function listenHash(listener: HashListener): () => void {
  const fire = () => listener(parseHash(location.hash))
  window.addEventListener('hashchange', fire)
  fire()
  return () => window.removeEventListener('hashchange', fire)
}
