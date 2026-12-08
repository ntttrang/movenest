import {
  isActivityVisible,
  showHiddenFromSearch,
  type ActivityKey,
  type CatalogEntry,
} from '@movenest/shared'

export type CatalogMap = Readonly<Record<ActivityKey, CatalogEntry>>

let catalog: CatalogMap | null = null

/** Catalog titles and descriptions. Loaded on demand so the shell stays under the first-load budget. */
export async function loadCatalog(): Promise<CatalogMap> {
  if (catalog) return catalog
  const mod = await import('@movenest/shared/catalog')
  catalog = mod.ACTIVITY_CATALOG
  return catalog
}

/** Replace a leaderboard <select> with visible catalog titles. Keeps the current value when it still exists. */
export async function fillActivitySelect(
  select: HTMLSelectElement,
  showHidden = showHiddenFromSearch(),
): Promise<void> {
  if (select.dataset.catalogFilled === '1') return
  const map = await loadCatalog()
  const current = select.value
  const frag = document.createDocumentFragment()
  for (const key of Object.keys(map) as ActivityKey[]) {
    if (!isActivityVisible(key, showHidden)) continue
    const opt = document.createElement('option')
    opt.value = key
    opt.textContent = map[key]?.title ?? key
    frag.append(opt)
  }
  select.replaceChildren(frag)
  const stillThere = current !== '' && [...select.options].some((o) => o.value === current)
  if (stillThere) select.value = current
  else {
    const squat = [...select.options].find((o) => o.value === 'exercise:squat')
    if (squat) select.value = squat.value
  }
  select.dataset.catalogFilled = '1'
}
