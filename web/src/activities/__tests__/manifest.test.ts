import { describe, expect, it } from 'vitest'
import {
  ACTIVITY_OPTIONS,
  choiceKey,
  loadActivity,
  prefetchActivity,
} from '../manifest'

describe('activity manifest', () => {
  it('lists playable options without loading lazy chunks', () => {
    expect(ACTIVITY_OPTIONS.map((o) => choiceKey(o.choice))).toEqual([
      'squat',
      'yoga:tree',
      'yoga:warrior2',
      'yoga:chair',
      'game:dumpling-catch',
      'game:jelly-bonk',
    ])
  })

  it('loads squat eagerly and caches lazy activities', async () => {
    const squat = await loadActivity({ id: 'squat' })
    expect(squat.id).toBe('squat')
    prefetchActivity({ id: 'yoga', pose: 'tree' })
    const tree = await loadActivity({ id: 'yoga', pose: 'tree' })
    expect(tree.id).toBe('yoga-tree')
    const again = await loadActivity({ id: 'yoga', pose: 'tree' })
    expect(again).toBe(tree)
  })

  it('prefetches catalog games without rejecting (home carousel focus)', async () => {
    const rejections: unknown[] = []
    const onReject = (reason: unknown) => {
      rejections.push(reason)
    }
    process.on('unhandledRejection', onReject)
    try {
      prefetchActivity({ id: 'catalog', key: 'game:jelly-bonk' })
      // Allow the dynamic import microtask to settle.
      await new Promise((r) => setTimeout(r, 50))
      expect(rejections).toEqual([])
    } finally {
      process.off('unhandledRejection', onReject)
    }
  })
})
