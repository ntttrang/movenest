import { isActivityVisible, showHiddenFromSearch } from '@movenest/shared'
import { listenHash, navigate, parseHash, type AppRoute } from '../router/hash'
import { choiceFromPlayKey, playKeyFromChoice } from '../home/playRoute'
import type { ActivityChoice } from '../activities/manifest'
import { parseFixtureCameraParam } from '../camera/fixtureQuery'

export type ViewKind = 'home' | 'family' | 'coach' | 'play'

export interface AppFrame {
  root: HTMLElement
  homeRoot: HTMLElement
  playRoot: HTMLElement
  setView: (kind: ViewKind) => void
  destroy: () => void
}

/** Top-level frame: home/family/coach vs play roots. Keeps shell out of main.ts. */
export function mountAppFrame(host: HTMLElement): AppFrame {
  host.innerHTML = `
    <div class="app route-home" id="app-frame">
      <div id="home-root"></div>
      <div id="play-root" hidden></div>
    </div>
  `
  const root = host.querySelector('#app-frame') as HTMLElement
  const homeRoot = host.querySelector('#home-root') as HTMLElement
  const playRoot = host.querySelector('#play-root') as HTMLElement

  const setView = (kind: ViewKind) => {
    root.classList.remove('route-home', 'route-family', 'route-coach', 'route-play')
    root.classList.add(`route-${kind}`)
    const showHome = kind !== 'play'
    homeRoot.hidden = !showHome
    playRoot.hidden = kind !== 'play'
    document.body.classList.toggle('play-compact', kind === 'play')
  }

  return {
    root,
    homeRoot,
    playRoot,
    setView,
    destroy: () => {
      host.innerHTML = ''
      document.body.classList.remove('play-compact')
    },
  }
}

/**
 * Resolve the route for the current hash/search.
 * Fixture / forcePlay default to play only when the hash is empty — explicit
 * `#/`, `#/family`, `#/coach` still win so users can leave a fixture session.
 */
export function initialRoute(
  hash = location.hash,
  search = location.search,
): AppRoute {
  const fixture = parseFixtureCameraParam(search)
  const parsed = parseHash(hash)
  const force =
    !!fixture || new URLSearchParams(search).has('forcePlay')
  if (force && parsed.name === 'play') return parsed
  // Only the *empty* hash defaults to play for fixture deep-links. An explicit
  // `#/` means the user navigated home (Escape / Home link) and must win.
  if (force && (!hash || hash === '#' || parsed.name === 'unknown')) {
    return { name: 'play', key: 'exercise:squat' }
  }
  return parsed
}

export function viewKindForRoute(route: AppRoute): ViewKind {
  if (route.name === 'family') return 'family'
  if (route.name === 'coach') return 'coach'
  if (route.name === 'play' || route.name === 'party') return 'play'
  // gym/yoga sessions land in later phases — keep the shell on home.
  if (route.name === 'gym' || route.name === 'yoga') {
    return 'home'
  }
  return 'home'
}

/** Map a playable route to an activity. Returns null for unknown / hidden / future routes. */
export function activityFromRoute(
  route: AppRoute,
  showHidden = showHiddenFromSearch(),
): ActivityChoice | null {
  if (route.name === 'play') {
    // Hidden catalog entries deep-link to home unless ?showHidden=1.
    if (!isActivityVisible(route.key, showHidden)) return null
    return choiceFromPlayKey(route.key)
  }
  if (route.name === 'yoga') {
    const pose = route.sessionId
    if (!isActivityVisible(`pose:${pose}`, showHidden)) return null
    if (pose === 'tree' || pose === 'warrior2' || pose === 'chair') {
      return { id: 'yoga', pose }
    }
  }
  // party / gym / unknown — do not silently record as squat
  return null
}

export function ensurePlayHash(choice: ActivityChoice): void {
  const key = playKeyFromChoice(choice)
  const route = parseHash(location.hash)
  if (route.name !== 'play' || route.key !== key) {
    navigate({ name: 'play', key })
  }
}

export { listenHash, navigate, parseHash }
