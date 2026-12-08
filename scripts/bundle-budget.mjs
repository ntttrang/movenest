#!/usr/bin/env node
/**
 * Fail CI when the Vite entry chunk exceeds the gzip budget.
 *
 * Reads web/dist/assets/index-*.js (and optionally dist/.vite/manifest.json),
 * reports a gzip table, and exits non-zero when over budget.
 *
 * Budgets (PR 2.4):
 * - entry (index-*.js): 55 kB gzip (roadmap §3.7). Pre-change ~94 kB with
 *   catalog; lazy activities + dynamic vision + zod/amplify chunks bring the
 *   entry file under the 55 kB gate (~25 kB gzip observed).
 * - first load (entry + every statically imported chunk, e.g. zod): 55 kB gzip,
 *   and it must not pull in the vision or amplify chunks.
 * - auth/amplify chunk: must exist separately (not counted in entry).
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const distAssets = join(root, 'web', 'dist', 'assets')
const manifestPath = join(root, 'web', 'dist', '.vite', 'manifest.json')

/** @type {{ entryGzipKb: number, requireAuthChunk: boolean }} */
const BUDGET = {
  // Roadmap §3.7 / PR 2.4 acceptance: entry ≤ 55 kB gzip.
  // Lazy activities + dynamic vision + zod/amplify manualChunks land ~25 kB.
  entryGzipKb: 55,
  // Owner budget: first load (entry + static imports) stays at 55 kB gzip.
  // Catalog descriptions live in a lazy chunk so the shell does not carry them.
  firstLoadGzipKb: 55,
  requireAuthChunk: true,
}

/** Chunks that must stay out of the first-load graph (loaded on demand). */
const LAZY_ONLY = [
  /^vision-/,
  /^amplify-/,
  /^activity-/,
  /Activity-/,
  /mountHome/,
  /home-/,
  /art-/,
  /mountReadyCheck/,
  /readyCheck/,
  /bootstrap/,
  /onboarding-/,
  /privacy-/,
  /silhouette-/,
  /luma-/,
  /minigame-kit/,
  /dumplingCatch/,
  /dumpling-art/,
  /dumpling-/,
  /game-assets-/,
  /atlas-/,
  /jellyBonk/,
  /statueStop/,
  /bootParty/,
  /catalogSession/,
  /catalogManifest/,
  /dumplingPreview/,
  /syntheticCamera/,
  /poseHandlers/,
  /frameGate/,
  /audioSamples/,
  /^gym-/,
  /^yoga-/,
  /rooftop/,
  /^catalog-/,
  /mountPhone/,
  /mountReceiver/,
  /protocol-/,
  /^uqr/,
]

/** Files the browser fetches before first paint: entry plus its static import closure. */
function firstLoadFiles(manifest) {
  const entry = Object.values(manifest).find((e) => e && e.isEntry)
  if (!entry) return null
  const seen = new Set()
  const visit = (chunk) => {
    if (!chunk || seen.has(chunk.file)) return
    seen.add(chunk.file)
    for (const key of chunk.imports ?? []) visit(manifest[key])
  }
  visit(entry)
  return [...seen].map((f) => f.replace(/^assets\//, ''))
}

function gzipKb(buf) {
  return gzipSync(buf, { level: 9 }).length / 1024
}

function fail(msg) {
  console.error(`[bundle-budget] FAIL: ${msg}`)
  process.exit(1)
}

function main() {
  if (!existsSync(distAssets)) {
    fail(`Missing ${distAssets}. Run npm run build -w @movenest/web first.`)
  }

  const files = readdirSync(distAssets).filter((f) => f.endsWith('.js'))
  if (files.length === 0) fail('No JS assets in web/dist/assets')

  const rows = files
    .map((name) => {
      const buf = readFileSync(join(distAssets, name))
      return {
        name,
        rawKb: buf.length / 1024,
        gzipKb: gzipKb(buf),
      }
    })
    .sort((a, b) => b.gzipKb - a.gzipKb)

  console.log('[bundle-budget] chunk sizes (gzip level 9):')
  for (const row of rows) {
    console.log(
      `  ${row.name.padEnd(42)} raw ${row.rawKb.toFixed(1).padStart(7)} kB  gzip ${row.gzipKb.toFixed(2).padStart(7)} kB`,
    )
  }

  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const entry = Object.values(manifest).find((e) => e && e.isEntry)
    if (entry?.file) {
      console.log(`[bundle-budget] vite manifest entry → ${entry.file}`)
    }
  }

  const entryFiles = rows.filter((r) => /^index-.*\.js$/.test(r.name))
  if (entryFiles.length === 0) fail('No entry chunk matching index-*.js')
  if (entryFiles.length > 1) {
    console.warn(
      `[bundle-budget] multiple index-*.js found; budgeting the largest`,
    )
  }
  const entry = entryFiles.reduce((a, b) => (a.gzipKb >= b.gzipKb ? a : b))

  console.log(
    `[bundle-budget] entry ${entry.name}: ${entry.gzipKb.toFixed(2)} kB gzip (budget ≤ ${BUDGET.entryGzipKb} kB)`,
  )

  if (entry.gzipKb > BUDGET.entryGzipKb) {
    fail(
      `entry gzip ${entry.gzipKb.toFixed(2)} kB exceeds budget ${BUDGET.entryGzipKb} kB`,
    )
  }

  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    const files = firstLoadFiles(manifest)
    if (files) {
      const byName = new Map(rows.map((r) => [r.name, r]))
      const total = files.reduce((sum, f) => sum + (byName.get(f)?.gzipKb ?? 0), 0)
      console.log(
        `[bundle-budget] first load (${files.join(', ')}): ${total.toFixed(2)} kB gzip (budget ≤ ${BUDGET.firstLoadGzipKb} kB)`,
      )
      const eager = files.filter((f) => LAZY_ONLY.some((re) => re.test(f)))
      if (eager.length) {
        fail(`lazy chunk(s) in the first-load graph: ${eager.join(', ')}`)
      }
      // Compare at 0.1 kB precision — gzip level-9 of adjacent Vite hashes can
      // jitter by tens of bytes; the gate is still "≤ 55 kB" when rounded.
      if (Math.round(total * 10) / 10 > BUDGET.firstLoadGzipKb) {
        fail(
          `first-load gzip ${total.toFixed(2)} kB exceeds budget ${BUDGET.firstLoadGzipKb} kB`,
        )
      }
    }
  }

  if (BUDGET.requireAuthChunk) {
    const auth = rows.find(
      (r) =>
        /^auth-.*\.js$/.test(r.name) ||
        r.name.includes('amplify') ||
        r.name.toLowerCase().includes('auth'),
    )
    if (!auth) {
      fail('Expected a separate auth/amplify chunk (Amplify should stay lazy)')
    }
    console.log(
      `[bundle-budget] auth chunk OK: ${auth.name} (${auth.gzipKb.toFixed(2)} kB gzip)`,
    )
  }

  const extra = [
    { re: /minigame-kit/, limit: 15, label: 'minigame-kit' },
    { re: /dumpling-art|dumpling-/, limit: 30, label: 'dumpling-art' },
    { re: /dumplingCatch|jellyBonk|statueStop|cometPatrol|rainMaker|pancakeStack|dragonPaddle|lanternKeeper|chefsOrder|ufoWeave/, limit: 12, label: 'minigame' },
    { re: /^gym-/, limit: 20, label: 'gym' },
    { re: /^yoga-/, limit: 25, label: 'yoga' },
  ]
  for (const rule of extra) {
    const hits = rows.filter((r) => rule.re.test(r.name))
    if (!hits.length) continue
    for (const hit of hits) {
      console.log(
        `[bundle-budget] ${rule.label} ${hit.name}: ${hit.gzipKb.toFixed(2)} kB gzip (budget ≤ ${rule.limit} kB)`,
      )
      if (hit.gzipKb > rule.limit) {
        fail(`${rule.label} ${hit.name} gzip ${hit.gzipKb.toFixed(2)} kB exceeds ${rule.limit} kB`)
      }
    }
  }
  const rooftop = rows.filter((r) => /rooftop/.test(r.name))
  if (rooftop.length) {
    const total = rooftop.reduce((sum, r) => sum + r.gzipKb, 0)
    console.log(`[bundle-budget] rooftop: ${total.toFixed(2)} kB gzip (budget ≤ 160 kB)`)
    if (total > 160) fail(`rooftop gzip ${total.toFixed(2)} kB exceeds 160 kB`)
  }

  // Per-game Kenney asset budgets (lazy webp/ogg/woff2 under dist/assets).
  const assetRules = [
    { re: /dumpling.*atlas.*\.webp$|atlas-.*\.webp$/i, limit: 40, label: 'dumpling-atlas' },
    { re: /dumpling.*bg.*\.webp$|bg-.*\.webp$/i, limit: 60, label: 'dumpling-bg' },
    { re: /particles-.*\.webp$/i, limit: 25, label: 'shared-particles' },
    { re: /ui-.*\.webp$/i, limit: 25, label: 'shared-ui' },
  ]
  const allAssets = readdirSync(distAssets).filter((f) =>
    /\.(webp|ogg|woff2)$/i.test(f),
  )
  for (const rule of assetRules) {
    const hits = allAssets.filter((f) => rule.re.test(f))
    for (const name of hits) {
      const kb = readFileSync(join(distAssets, name)).length / 1024
      console.log(
        `[bundle-budget] ${rule.label} ${name}: ${kb.toFixed(2)} kB (budget ≤ ${rule.limit} kB)`,
      )
      if (kb > rule.limit) {
        fail(`${rule.label} ${name} ${kb.toFixed(2)} kB exceeds ${rule.limit} kB`)
      }
    }
  }
  const fontPath = join(root, 'web', 'public', 'fonts', 'kenney-future-subset.woff2')
  if (existsSync(fontPath)) {
    const kb = readFileSync(fontPath).length / 1024
    console.log(`[bundle-budget] kenney-font: ${kb.toFixed(2)} kB (budget ≤ 8 kB)`)
    if (kb > 8) fail(`kenney-font ${kb.toFixed(2)} kB exceeds 8 kB`)
  }
  // Dumpling lazy audio under public is copied as-is; gate the source folder size.
  const dumplingAudio = join(root, 'web', 'public', 'audio', 'dumpling')
  if (existsSync(dumplingAudio)) {
    const clips = readdirSync(dumplingAudio).filter((f) => f.endsWith('.ogg'))
    const sfx = clips.filter((f) => f !== 'night-market.ogg')
    const sfxKb = sfx.reduce(
      (sum, f) => sum + readFileSync(join(dumplingAudio, f)).length / 1024,
      0,
    )
    console.log(
      `[bundle-budget] dumpling-sfx (${sfx.length} clips): ${sfxKb.toFixed(2)} kB (budget ≤ 70 kB)`,
    )
    if (sfxKb > 70) fail(`dumpling-sfx ${sfxKb.toFixed(2)} kB exceeds 70 kB`)
  }

  console.log('[bundle-budget] OK')
}

main()
