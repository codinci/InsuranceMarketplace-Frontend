import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const faces = readFileSync(new URL('./fonts.css', import.meta.url), 'utf8').match(/@font-face \{[^}]+\}/g)!
const value = (face: string, name: string) => new RegExp(`${name}: ([^;]+);`).exec(face)![1]!
const covers = (face: string, code: number) =>
  value(face, 'unicode-range').split(', ').some((range) => {
    const [from, to = from] = range.slice(2).split('-').map((part) => parseInt(part, 16))
    return code >= from! && code <= to!
  })

it('combines its files into one font', () => {
  expect(faces).toHaveLength(4)
  for (const name of ['font-family', 'font-weight', 'font-style']) {
    expect(new Set(faces.map((face) => value(face, name))).size).toBe(1)
  }
})

it('has every letter the full Latin file had, and needs only the last file for plain English', () => {
  for (let code = 0x20; code <= 0xff; code++) {
    if (code > 0x7e && code < 0xa0) continue
    // The soft hyphen and the micro sign were never in it.
    if (code === 0xad || code === 0xb5) continue
    const winner = faces.map((face) => covers(face, code)).lastIndexOf(true)
    expect([code, winner]).toEqual([code, code <= 0x7e || [0xa0, 0xa9, 0xb7, 0xd7].includes(code) ? 3 : 2])
  }
  for (const letter of '–—‘’“”•…−') expect(covers(faces[3]!, letter.codePointAt(0)!)).toBe(true)
})
