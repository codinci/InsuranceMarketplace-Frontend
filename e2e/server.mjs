/** Serves the production build for the browser tests. There is no gateway: the tests answer /api themselves (gateway.ts). */
import { createServer } from 'node:http'
import { readBuild } from '../tools/build-files.mjs'

createServer((request, response) => {
  if (request.method !== 'GET') return void response.writeHead(405).end()
  const file = readBuild(new URL(request.url ?? '/', 'http://localhost').pathname)
  if (!file) return void response.writeHead(404).end()
  response.writeHead(200, file.headers).end(file.body)
}).listen(Number(process.argv[2]), '127.0.0.1')
