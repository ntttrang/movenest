/**
 * Cross-platform launcher for Phone Cam. Sets PHONE_CAM before Vite starts
 * so Windows cmd.exe does not treat `PHONE_CAM=1` as a program name.
 */
import { spawn } from 'node:child_process'

const mode = process.argv[2] === 'preview' ? 'preview' : 'dev'
const port = mode === 'preview' ? '4173' : '5173'
const child = spawn(
  'npm',
  ['run', mode, '-w', '@movenest/web', '--', '--host', '--port', port],
  {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, PHONE_CAM: '1' },
  },
)
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  process.exit(code ?? 1)
})
