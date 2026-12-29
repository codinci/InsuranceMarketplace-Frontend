/** The customer inbox. */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { formatTime, link, type Fetcher } from './dashboard-data'
import { Async, Empty, PageHead, useResource } from './dashboard-parts'
import { followUp, loadInbox, readable } from './inbox-data'

export function InboxPage({ fetcher }: { fetcher: Fetcher }) {
  const [page, setPage] = useState(0)
  const inbox = useResource(`inbox:${page}`, (signal) => loadInbox(fetcher, page, signal))
  const list = useRef<HTMLDivElement>(null)
  const turned = useRef(false)
  const ready = inbox.state === 'ready'

  // The button that was pressed may be gone on the new page.
  useEffect(() => {
    if (ready && turned.current) list.current?.focus()
  }, [ready, page])

  const turn = (to: number) => {
    turned.current = true
    setPage(to)
  }

  return (
    <>
      <PageHead title="Inbox" text="Updates about your cover, claims and payments, newest first." />
      <Async resource={inbox} what="your inbox" rows={5}>
        {({ content, totalPages }) => (
          <div className="inbox" ref={list} tabIndex={-1} aria-label="Notifications" role="region">
            {content.length ? (
              <ul>
                {content.map((item) => {
                  const next = followUp(item.type)
                  return (
                    <li key={item.id}>
                      <div>
                        <h2>{item.subject}</h2>
                        <time dateTime={item.sentAt}>{formatTime(item.sentAt)}</time>
                      </div>
                      <p>{readable(item.body)}</p>
                      {item.emailedAt && <small>Email notice sent {formatTime(item.emailedAt)}</small>}
                      {next && (
                        <a className="dash-link" href={link(next.section)}>
                          {next.text}
                        </a>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <Empty title={page ? 'Nothing more here' : 'No messages yet'}>
                {page ? 'Go back to see newer messages.' : 'We will tell you here when something changes on your account.'}
              </Empty>
            )}
            {(totalPages > 1 || page > 0) && (
              <nav className="inbox-pages" aria-label="Inbox pages">
                <button type="button" className="dash-link" disabled={page === 0} onClick={() => turn(page - 1)}>
                  <ArrowLeft size={16} aria-hidden="true" /> Newer
                </button>
                <span>
                  Page {page + 1} of {Math.max(totalPages, page + 1)}
                </span>
                <button
                  type="button"
                  className="dash-link"
                  disabled={page + 1 >= totalPages}
                  onClick={() => turn(page + 1)}
                >
                  Older <ArrowRight size={16} aria-hidden="true" />
                </button>
              </nav>
            )}
          </div>
        )}
      </Async>
    </>
  )
}
