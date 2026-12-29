/** The customer inbox API. */
import { DashboardError, formatDate, money, type Fetcher, type Section } from './dashboard-data'
import { parsePage, record } from './paging'

export type Notification = {
  id: string
  type: string
  subject: string
  body: string
  sentAt: string
  /** When a mail server accepted a short email about this message. Missing if none was sent. Says nothing of delivery. */
  emailedAt?: string
}
export type InboxPageData = { content: Notification[]; page: number; totalPages: number; totalElements: number }

const INBOX_SIZE = 20

const isText = (value: unknown): value is string => typeof value === 'string'

/** One page of the signed-in customer's notifications, newest first. The server takes the customer from the token. */
export async function loadInbox(fetcher: Fetcher, page: number, signal?: AbortSignal): Promise<InboxPageData> {
  let response: Response
  try {
    const path = `/api/v1/notifications?page=${page}&size=${INBOX_SIZE}`
    response = signal ? await fetcher(path, { signal }) : await fetcher(path)
  } catch {
    throw new DashboardError(0)
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const { code } = record(body)
    throw new DashboardError(response.status, isText(code) ? code : '')
  }
  // A message that cannot be read is left out below, so any record will do here.
  const found = parsePage(body, page, () => true)
  if (!found) throw new DashboardError(502)
  return {
    content: found.content.map(record).flatMap(({ id, type, subject, body: text, sentAt, emailedAt }) =>
      isText(id) && isText(type) && isText(subject) && isText(text) && isText(sentAt)
        ? [{ id, type, subject, body: text, sentAt, ...(isText(emailedAt) && { emailedAt }) }]
        : [],
    ),
    page,
    totalPages: found.totalPages,
    totalElements: found.totalElements,
  }
}

/** Writes the plain dates and amounts in a message the way the rest of the app does. */
export const readable = (body: string) =>
  body
    .replace(/\b\d{4}-\d{2}-\d{2}\b(?!-)/g, (date) => formatDate(date))
    .replace(/\bKES (\d+(?:\.\d{1,2})?)(?![\d,])/g, (_, amount: string) => money(Number(amount)))

/** Where to follow up on a notification. Types this app does not know get no link. */
export function followUp(type: string): { section: Section; text: string } | undefined {
  if (/^(Claim|Payout)/.test(type)) return { section: 'claims', text: 'View claims' }
  if (/^Policy/.test(type)) return { section: 'policies', text: 'View policies' }
  if (/^(Premium|Refund)/.test(type)) return { section: 'payments', text: 'View payments' }
  return type === 'UserRegistered' ? { section: 'plans', text: 'Browse plans' } : undefined
}
