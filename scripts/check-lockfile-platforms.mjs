#!/usr/bin/env node
/**
 * Guard against npm/cli#4828 pruning platform optionalDependencies from the
 * lockfile (e.g. regenerating package-lock.json while node_modules exists).
 * CI and `npm run test` can call this so darwin-arm64 Macs keep getting
 * @rollup/rollup-darwin-arm64 et al.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const packages = lock.packages ?? {}

const REQUIRED = [
  '@rollup/rollup-darwin-arm64',
  '@rollup/rollup-darwin-x64',
  '@rollup/rollup-linux-x64-gnu',
  '@rollup/rollup-linux-arm64-gnu',
  '@rollup/rollup-win32-x64-msvc',
  '@esbuild/darwin-arm64',
  '@esbuild/darwin-x64',
  '@esbuild/linux-x64',
  '@esbuild/linux-arm64',
  '@esbuild/win32-x64',
]

const missing = REQUIRED.filter((name) => !packages[`node_modules/${name}`])
if (missing.length) {
  console.error(
    'package-lock.json is missing cross-platform optional native packages:\n  - ' +
      missing.join('\n  - ') +
      '\n\nRegenerate with a clean tree (npm/cli#4828):\n' +
      '  rm -rf node_modules package-lock.json && npx npm@11 install\n',
  )
  process.exit(1)
}

console.log(`lockfile platforms ok (${REQUIRED.length} checked)`)
