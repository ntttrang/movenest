#!/usr/bin/env node
/**
 * Bake Kenney GLBs + 2D packs into committed WebP atlases.
 *
 * Usage: node scripts/kenney/bake.mjs [dumpling]
 *
 * Serves the repo root over HTTP, opens bake-page.html in headless Chromium
 * (SwiftShader-friendly), and writes atlas.webp / atlas.json / bg.webp /
 * shared particles+ui under web/src/assets/kenney/.
 */
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'
import { join, dirname, extname, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '../..')
const game = process.argv[2] || 'dumpling'
const manifestPath = join(root, 'art/kenney', `${game}.bake.json`)
if (!existsSync(manifestPath)) {
  console.error(`[bake] missing ${manifestPath}`)
  process.exit(1)
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.ttf': 'font/ttf',
  '.ogg': 'audio/ogg',
  '.css': 'text/css',
}

function serveFile(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0])
  const rel = clean === '/' ? '/scripts/kenney/bake-page.html' : clean
  const file = resolve(root, rel.replace(/^\//, ''))
  const relToRoot = relative(root, file)
  if (!relToRoot || relToRoot.startsWith('..') || resolve(root, relToRoot) !== file) return null
  if (!existsSync(file)) return null
  return { file, type: MIME[extname(file)] || 'application/octet-stream' }
}

function dataUrlToBuffer(dataUrl) {
  const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl)
  if (!m) throw new Error('bad data url')
  return Buffer.from(m[2], 'base64')
}

async function main() {
  const server = createServer((req, res) => {
    const hit = serveFile(req.url || '/')
    if (!hit) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    res.writeHead(200, { 'content-type': hit.type })
    res.end(readFileSync(hit.file))
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const { port } = server.address()
  const url = `http://127.0.0.1:${port}/scripts/kenney/bake-page.html?manifest=/art/kenney/${game}.bake.json`
  console.log(`[bake] ${url}`)

  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-webgl'],
  })
  const page = await browser.newPage()
  page.on('console', (msg) => console.log(`[bake:page] ${msg.type()}: ${msg.text()}`))
  page.on('pageerror', (err) => console.error(`[bake:pageerror] ${err}`))

  await page.goto(url, { waitUntil: 'networkidle', timeout: 120_000 })
  await page.waitForFunction(() => window.__done === true, null, { timeout: 180_000 })
  const err = await page.evaluate(() => window.__bakeError || null)
  if (err) {
    console.error('[bake] failed:', err)
    await browser.close()
    server.close()
    process.exit(1)
  }
  const result = await page.evaluate(() => window.__bakeResult)
  await browser.close()
  server.close()

  const outDir = join(root, manifest.outDir)
  const sharedDir = join(root, manifest.sharedDir)
  mkdirSync(outDir, { recursive: true })
  mkdirSync(sharedDir, { recursive: true })

  const gameFiles = ['atlas.webp', 'atlas.json', 'atlas-preview.png', 'bg.webp']
  const sharedFiles = ['particles.webp', 'particles.json', 'ui.webp', 'ui.json']

  for (const name of gameFiles) {
    const raw = result.files[name]
    const dest = join(outDir, name)
    if (name.endsWith('.json')) writeFileSync(dest, raw)
    else writeFileSync(dest, dataUrlToBuffer(raw))
    console.log(`[bake] wrote ${dest}`)
  }
  for (const name of sharedFiles) {
    const raw = result.files[name]
    const dest = join(sharedDir, name)
    if (name.endsWith('.json')) writeFileSync(dest, raw)
    else writeFileSync(dest, dataUrlToBuffer(raw))
    console.log(`[bake] wrote ${dest}`)
  }

  // Font subset → woff2
  if (manifest.font) {
    const src = join(root, manifest.sourceRoot, manifest.font.src)
    const out = join(sharedDir, manifest.font.out)
    const pyft = process.env.HOME + '/.local/bin/pyftsubset'
    const bin = existsSync(pyft) ? pyft : 'pyftsubset'
    const unicodes = [...manifest.font.subset]
      .map((ch) => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'))
      .join(',')
    const args = [
      src,
      `--unicodes=${unicodes}`,
      '--flavor=woff2',
      `--output-file=${out}`,
    ]
    const run = spawnSync(bin, args, { encoding: 'utf8' })
    if (run.status !== 0) {
      console.warn('[bake] font subset failed:', run.stderr || run.stdout)
    } else {
      console.log(`[bake] wrote ${out}`)
      // Runtime loads from public/fonts (not Vite-inlined); keep it in sync.
      const pub = join(root, 'web/public/fonts', manifest.font.out)
      mkdirSync(dirname(pub), { recursive: true })
      copyFileSync(out, pub)
      console.log(`[bake] wrote ${pub}`)
    }
  }

  console.log('[bake] chili pick:', result.chiliPick)
  console.log('[bake] sizes:', result.sizes)
  console.log('[bake] OK')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
