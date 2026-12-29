/** For the tests alone: one page of a list, as the gateway writes it. Without a total, this page is the last one. */
export function pageOf(content: unknown[], given: { page?: number; size?: number; total?: number } = {}) {
  const { page = 0, size = 100 } = given
  const total = given.total ?? page * size + content.length
  return { content, page, size, totalElements: total, totalPages: Math.ceil(total / size) }
}

/** Whether the browser would ask before it reloads or closes the page. */
export const asksBeforeReload = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
