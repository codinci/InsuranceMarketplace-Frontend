import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { insurerTheme } from './insurer-theme'

describe('insurerTheme', () => {
  it('knows the themed insurers', () => {
    expect(insurerTheme('ACACIA')).toBe('acacia')
    expect(insurerTheme('BAOBAB')).toBe('baobab')
  })

  it.each(['ZEBRA', '', 'baobab', 'BAOBAB_PLUS', 'constructor', '__proto__', null, undefined])(
    'falls back to neutral for %s',
    (code) => expect(insurerTheme(code)).toBe('neutral'),
  )

  it('has every image that the styles use', () => {
    const css = readFileSync('src/dashboard.css', 'utf8')
    const files = [...css.matchAll(/url\('([^']+)'\)/g)].map((match) => match[1]!)
    expect(files).toContain('./assets/baobab-tarangire.webp')
    for (const file of files) expect(existsSync(`src/${file}`), file).toBe(true)
  })
})
