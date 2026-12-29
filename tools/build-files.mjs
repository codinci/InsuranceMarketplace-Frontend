/** Reads the production build the way a plain file host would. The browser tests and the demo both serve it with this. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
if (!existsSync(join(dist, 'index.html'))) throw new Error('There is no build to serve. Run "npm run build" first.')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
}

/** The file at this path, or undefined. A missing file is not index.html: that would hide a broken build. */
export function readBuild(pathname) {
  const file = resolve(join(dist, pathname === '/' ? 'index.html' : pathname))
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) return undefined
  return {
    headers: {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': pathname === '/' ? 'no-cache' : 'public, max-age=31536000, immutable',
    },
    body: readFileSync(file),
  }
}
