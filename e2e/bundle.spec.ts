import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PASSWORD } from './gateway'

/** The demo's accounts, password, cookie, records and page. All of it is served from demo/ and never built. */
const DEMO = ['fictional-demo-only', 'miale_demo', 'demo-bar', '/demo/', 'demo-provider', 'sample-receipt', 'Baraka', 'Otieno', '00000000-0000-4000-8000']

test('the build holds no test tools, fixtures, demo code or source maps', () => {
  const files = readdirSync('dist', { recursive: true, encoding: 'utf8' })
  expect(files.filter((file) => file.endsWith('.map'))).toEqual([])
  const code = files.filter((file) => /\.(js|html|css)$/.test(file))
  expect(code.length).toBeGreaterThan(5)
  const traces = ['playwright', 'axe-core', 'vitest', 'testing-library', 'happy-dom', '@example.com', '(fictional)', PASSWORD, ...DEMO]
  const found = code.flatMap((file) => {
    const text = readFileSync(join('dist', file), 'utf8')
    return traces.filter((trace) => text.includes(trace)).map((trace) => `${file}: ${trace}`)
  })
  expect(found).toEqual([])
})
