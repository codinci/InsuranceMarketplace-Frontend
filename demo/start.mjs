/** `npm run demo`: installs and builds what is missing, then serves the demo. */
import { execSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`The demo needs Node 22.12 or later. This is ${process.versions.node}.`)
  process.exit(1)
}
const cwd = fileURLToPath(new URL('..', import.meta.url))
const run = (command) => execSync(command, { cwd, stdio: 'inherit' })
try {
  if (!existsSync(new URL('../node_modules/vite', import.meta.url))) run('npm ci')
  // Always, so the demo never shows an older version than the code beside it.
  run('npm run build')
} catch {
  // The command has already said what went wrong.
  process.exit(1)
}
await import('./server.mjs')
