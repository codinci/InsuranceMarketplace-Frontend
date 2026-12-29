/**
 * What the gateway's lists look like, and how to read them to the end without trusting them to have one. Every list
 * comes in pages that say which page they are, how long a page is and how much there is in all. Those numbers decide
 * whether records are missing, so a page whose numbers do not add up is refused.
 */

export type Page<T> = { content: T[]; page: number; size: number; totalElements: number; totalPages: number }

/** The most the gateway puts on one page. */
export const PAGE_SIZE = 100
/** The most pages to read for one list. More than this is a fault, or too much to show on one screen. */
export const MOST_PAGES = 20

export const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** Tells whether a value is a record with text under each of these names. */
export const withText =
  (...names: string[]) =>
  (value: unknown): boolean =>
    names.every((name) => typeof record(value)[name] === 'string')

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

/** The page that was asked for, or undefined if this is not it, does not add up or holds a record that does not fit. */
export function parsePage<T>(body: unknown, wanted: number, fits: (value: unknown) => boolean): Page<T> | undefined {
  const { content, page, size, totalElements, totalPages } = record(body)
  if (!Array.isArray(content) || page !== wanted || !isCount(size) || !size || !isCount(totalElements)) return undefined
  // A short page before the last one, or an empty list that counts records, would hide what it leaves out.
  const expected = Math.min(size, Math.max(0, totalElements - wanted * size))
  if (totalPages !== Math.ceil(totalElements / size) || content.length !== expected || !content.every(fits)) return undefined
  return { content: content as T[], page, size, totalElements, totalPages }
}

const keyOf = (value: unknown): string => {
  const { id, policyId } = record(value)
  return typeof id === 'string' ? id : typeof policyId === 'string' ? policyId : JSON.stringify(value)
}

/**
 * Reads the pages of a list in turn. With `most`, it stops there and says that the list is partial. Without, the list has
 * to be complete, and one of more than MOST_PAGES is refused before the second request.
 */
export async function readPages<T>(
  read: (page: number) => Promise<Page<T>>,
  refuse: () => Error,
  most?: number,
): Promise<{ items: T[]; partial: boolean }> {
  const items = new Map<string, T>()
  for (let n = 0; ; n++) {
    const { content, totalPages } = await read(n)
    if (most === undefined && totalPages > MOST_PAGES) throw refuse()
    const before = items.size
    // A record made between two reads pushes the last one of a page onto the next page as well.
    for (const item of content) items.set(keyOf(item), item)
    // A page with nothing new on it is an earlier page again.
    if (content.length && items.size === before) throw refuse()
    if (n + 1 >= totalPages) return { items: [...items.values()], partial: false }
    if (n + 1 === most) return { items: [...items.values()], partial: true }
  }
}
