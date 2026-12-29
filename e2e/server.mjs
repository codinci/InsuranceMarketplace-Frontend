/**
 * Serves the production build for the browser tests, the way a plain file host would. A missing file is a 404 and not
 * index.html, and there is no gateway behind it: the tests answer /api themselves (gateway.ts).
 */
import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = resolve(fileURLToPath(new URL('../dist', import.meta.url)))
if (!existsSync(join(dist, 'index.html'))) throw new Error('There is no build to test. Run "npm run build" first.')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
}

createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  const file = resolve(join(dist, pathname === '/' ? 'index.html' : pathname))
  if (request.method !== 'GET') return void response.writeHead(405).end()
  if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) return void response.writeHead(404).end()
  response
    .writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': pathname === '/' ? 'no-cache' : 'public, max-age=31536000, immutable',
    })
    .end(readFileSync(file))
}).listen(Number(process.argv[2]), '127.0.0.1')
