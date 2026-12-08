#!/usr/bin/env node
/**
 * Guard against npm/cli#4828 pruning platform optionalDependencies from the
 * lockfile (e.g. regenerating package-lock.json while node_modules exists).
 * CI and `npm run test` can call this so darwin-arm64 Macs keep getting
 * @rollup/rollup-darwin-arm64 et al.
 *
 * Checks every `@rollup/rollup-*` and `@esbuild/*` entry listed in the
 * lockfile's rollup/esbuild optionalDependencies (skips fsevents).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
const packages = lock.packages ?? {}

function platformOptionals(pkgPath, prefix) {
  const pkg = packages[pkgPath]
  if (!pkg?.optionalDependencies) {
    return []
  }
  return Object.keys(pkg.optionalDependencies).filter(
    (name) => name.startsWith(prefix) && name !== 'fsevents',
  )
}

const required = [
  ...platformOptionals('node_modules/rollup', '@rollup/rollup-'),
  ...platformOptionals('node_modules/esbuild', '@esbuild/'),
]

// Nested esbuild (e.g. under tsx) must keep its platform optionals too.
for (const key of Object.keys(packages)) {
  if (key.endsWith('/node_modules/esbuild') && key !== 'node_modules/esbuild') {
    required.push(...platformOptionals(key, '@esbuild/'))
  }
  if (key.endsWith('/node_modules/rollup') && key !== 'node_modules/rollup') {
    required.push(...platformOptionals(key, '@rollup/rollup-'))
  }
}

const unique = [...new Set(required)]
if (unique.length < 10) {
  console.error(
    `Expected many platform optionals from rollup/esbuild; found ${unique.length}. Is the lockfile truncated?`,
  )
  process.exit(1)
}

const missing = unique.filter((name) => {
  // Nested packages live under the same parent path prefix.
  if (packages[`node_modules/${name}`]) return false
  return !Object.keys(packages).some(
    (k) => k.endsWith(`/node_modules/${name}`) || k === `node_modules/${name}`,
  )
})

if (missing.length) {
  console.error(
    'package-lock.json is missing cross-platform optional native packages:\n  - ' +
      missing.join('\n  - ') +
      '\n\nRegenerate with a clean tree (npm/cli#4828):\n' +
      '  rm -rf node_modules package-lock.json && npx npm@11 install\n',
  )
  process.exit(1)
}

console.log(`lockfile platforms ok (${unique.length} checked)`)
