#!/usr/bin/env node
/**
 * Copy @mediapipe/tasks-vision WASM into web/public/vendor/mediapipe/ and
 * download the lite pose landmarker model for self-hosting (Decision 14).
 *
 * Usage: node scripts/vendor-mediapipe.mjs
 * Wired as web `prebuild` so CloudFront/deploys ship pinned assets.
 */
import { createWriteStream, existsSync, mkdirSync, cpSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')
const pkgRoot = join(root, 'node_modules', '@mediapipe', 'tasks-vision')
const outRoot = join(root, 'web', 'public', 'vendor', 'mediapipe')
const wasmSrc = join(pkgRoot, 'wasm')
const wasmDest = join(outRoot, 'wasm')
const modelDest = join(outRoot, 'pose_landmarker_lite.task')
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

function fail(msg) {
  console.error(`[vendor-mediapipe] ${msg}`)
  process.exit(1)
}

async function download(url, dest) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`GET ${url} → ${res.status}`)
  if (!res.body) throw new Error(`GET ${url} returned empty body`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest))
}

async function main() {
  if (!existsSync(wasmSrc)) {
    fail(`Missing ${wasmSrc}. Run npm install first.`)
  }

  mkdirSync(outRoot, { recursive: true })
  if (existsSync(wasmDest)) rmSync(wasmDest, { recursive: true, force: true })
  cpSync(wasmSrc, wasmDest, { recursive: true })
  console.log(`[vendor-mediapipe] copied WASM → ${wasmDest}`)

  if (existsSync(modelDest) && process.env.FORCE_MODEL !== '1') {
    console.log(`[vendor-mediapipe] model already present → ${modelDest}`)
  } else {
    console.log(`[vendor-mediapipe] downloading lite model…`)
    try {
      await download(MODEL_URL, modelDest)
      console.log(`[vendor-mediapipe] model → ${modelDest}`)
    } catch (err) {
      console.warn(
        `[vendor-mediapipe] model download failed (${err instanceof Error ? err.message : err}).`,
      )
      console.warn(
        '[vendor-mediapipe] landmarker.ts will fall back to the Google CDN at runtime.',
      )
    }
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)))
