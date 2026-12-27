export type InsurerTheme = 'acacia' | 'baobab' | 'neutral'
export type PhotoCredit = { text: string; source: string; license: string; licenseUrl: string }

const THEMES = new Map<string, InsurerTheme>([
  ['ACACIA', 'acacia'],
  ['BAOBAB', 'baobab'],
])

/** Keyed by insurer, so every plan an insurer sells looks alike. Colours and photos are in dashboard.css. */
export const insurerTheme = (insurerCode?: string | null): InsurerTheme =>
  THEMES.get(insurerCode ?? '') ?? 'neutral'

/** Photos whose license asks for a credit where the photo is shown. */
export const PHOTO_CREDITS: Partial<Record<InsurerTheme, PhotoCredit>> = {
  baobab: {
    text: 'Gopal Vijayaraghavan, cropped',
    source: 'https://commons.wikimedia.org/wiki/File:Baobab_at_sunset_-_Tanzania.jpg',
    license: 'CC BY 2.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
  },
}
