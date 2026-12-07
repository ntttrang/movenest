/**
 * Motion eval scaffold (PR 2.4).
 *
 * Runs the Vitest motion-primitive suite against shared skeleton fixtures.
 * Future work: labeled real recordings → rep accuracy / yoga agreement report.
 *
 * Usage: npm run eval:motion
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const webRoot = join(__dirname, '..')

const result = spawnSync(
  'npx',
  [
    'vitest',
    'run',
    'src/motion/__tests__',
    'src/camera/__tests__/fixture.test.ts',
    '--reporter=default',
  ],
  {
    cwd: webRoot,
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  },
)

if (result.error) {
  console.error('[eval:motion] failed to spawn vitest', result.error)
  process.exit(1)
}

process.exit(result.status ?? 1)
