import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { PASSWORD } from './gateway'

test('the build holds no test tools, fixtures or source maps', () => {
  const files = readdirSync('dist', { recursive: true, encoding: 'utf8' })
  expect(files.filter((file) => file.endsWith('.map'))).toEqual([])
  const code = files.filter((file) => /\.(js|html|css)$/.test(file))
  expect(code.length).toBeGreaterThan(5)
  const traces = ['playwright', 'axe-core', 'vitest', 'testing-library', 'happy-dom', '@example.com', '(fictional)', PASSWORD]
  const found = code.flatMap((file) => {
    const text = readFileSync(join('dist', file), 'utf8')
    return traces.filter((trace) => text.includes(trace)).map((trace) => `${file}: ${trace}`)
  })
  expect(found).toEqual([])
})
