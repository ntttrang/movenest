import type { HomeCard } from './catalogCards'

export interface CarouselState {
  section: 'games' | 'workouts'
  index: number
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function clampIndex(index: number, len: number): number {
  if (len <= 0) return 0
  return ((index % len) + len) % len
}

export function moveCarousel(
  state: CarouselState,
  dir: 'left' | 'right' | 'up' | 'down',
  gamesLen: number,
  workoutsLen: number,
): CarouselState {
  if (dir === 'up') return { section: 'games', index: clampIndex(state.index, gamesLen) }
  if (dir === 'down') return { section: 'workouts', index: clampIndex(state.index, workoutsLen) }
  const len = state.section === 'games' ? gamesLen : workoutsLen
  const delta = dir === 'left' ? -1 : 1
  return { ...state, index: clampIndex(state.index + delta, len) }
}

export function focusedCard(
  state: CarouselState,
  games: HomeCard[],
  workouts: HomeCard[],
): HomeCard | null {
  const list = state.section === 'games' ? games : workouts
  return list[state.index] ?? null
}

export function renderCarouselSection(
  title: string,
  cards: HomeCard[],
  focusedIndex: number,
  sectionId: string,
  artUrls: Record<string, string>,
  hoverProgress: { id: string; progress: number } | null,
): string {
  const options = cards
    .map((card, i) => {
      const focused = focusedIndex >= 0 && i === focusedIndex
      const coming = card.playable ? '' : `<span class="card-badge">Coming soon</span>`
      const art = artUrls[card.key] ?? ''
      const hover =
        hoverProgress?.id === `${sectionId}:${i}`
          ? `<span class="hover-ring" style="--p:${hoverProgress.progress}"></span>`
          : ''
      return `
        <button
          type="button"
          class="home-card${focused ? ' is-focused' : ''}${card.playable ? '' : ' is-locked'}"
          role="option"
          id="${sectionId}-card-${i}"
          data-card-key="${card.key}"
          data-section="${sectionId}"
          data-index="${i}"
          aria-selected="${focused ? 'true' : 'false'}"
          tabindex="${focused ? '0' : '-1'}"
        >
          <span class="home-card-art" aria-hidden="true">
            ${art ? `<img src="${art}" alt="" width="320" height="200" />` : ''}
            ${hover}
          </span>
          <span class="home-card-body">
            <span class="home-card-title">${escapeHtml(card.title)}</span>
            <span class="home-card-meta">${card.minutes} min · ${card.players === '1-2' ? '1–2P' : `${card.players}P`}</span>
            ${coming}
          </span>
        </button>`
    })
    .join('')

  const active =
    focusedIndex >= 0 ? `aria-activedescendant="${sectionId}-card-${focusedIndex}"` : ''

  return `
    <section class="carousel-section" aria-labelledby="${sectionId}-label">
      <h2 id="${sectionId}-label" class="carousel-label">${title}</h2>
      <div
        class="carousel-track"
        role="listbox"
        aria-labelledby="${sectionId}-label"
        id="${sectionId}-list"
        ${active}
      >
        ${options}
      </div>
    </section>`
}
