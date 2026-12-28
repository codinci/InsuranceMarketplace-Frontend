import type { ReactNode } from 'react'
import { ArrowRight, CircleAlert } from 'lucide-react'
import {
  claimLabel,
  formatTime,
  humanise,
  link,
  money,
  paymentKind,
  paymentLabel,
  planName,
  type Api,
  type Catalogue,
  type Claim,
  type Payment,
  type Payments,
  type PolicySummary,
} from './dashboard-data'
import { Async, dataOf, Facts, PageHead, Pill, SectionHead, useResource, type Resource } from './dashboard-parts'
import { canResume, paymentHref, paymentStory, relatedPayments, type PaymentRecord } from './servicing'
import './servicing.css'

export function PaymentDetailPage(props: {
  paymentId: string
  api: Pick<Api, 'paymentNow' | 'unresolved' | 'paymentsFor'>
  policies: Resource<PolicySummary[]>
  claims: Resource<Claim[]>
  catalogue?: Catalogue
}) {
  const { paymentId, api, catalogue } = props
  // Read fresh, so the status is right even when the history was loaded earlier.
  const payment = useResource<PaymentRecord>(`payment:${paymentId}`, () => api.paymentNow(paymentId))
  const loaded = dataOf(payment)
  return (
    <>
      <PageHead title={loaded ? paymentKind(loaded) : 'Payment'} back={{ href: link('payments'), text: 'All payments' }} />
      <Async resource={payment} what="this payment" rows={5}>
        {(data) => {
          const forClaim = data.referenceType === 'CLAIM'
          const policy = forClaim ? undefined : dataOf(props.policies)?.find((entry) => entry.id === data.referenceId)
          const claim = forClaim ? dataOf(props.claims)?.find((entry) => entry.id === data.referenceId) : undefined
          const unconfirmed = api.unresolved.has(data.id) && canResume(data, policy?.status)
          return (
            <>
              <div className="dash-amounts">
                <div>
                  <span>{amountTitle(data)}</span>
                  <strong>{money(data.amount, data.currency)}</strong>
                </div>
              </div>
              <div className="srv-status">
                <Pill label={unconfirmed ? { text: 'Not confirmed', tone: 'wait' } : paymentLabel(data)} />
                <p>
                  {unconfirmed
                    ? 'We could not confirm your last payment attempt. Open the payment to check it before you try again.'
                    : paymentStory(data, policy?.status)}
                </p>
                {canResume(data, policy?.status) && (
                  <a className="dash-button" href={link('policies', data.referenceId, 'pay')}>
                    {unconfirmed ? 'Check this payment' : 'Pay premium'} <ArrowRight size={18} aria-hidden="true" />
                  </a>
                )}
              </div>
              <div className="dash-columns">
                <section>
                  <SectionHead title="Transaction" />
                  <Facts
                    items={[
                      ['Type', paymentKind(data)],
                      ['Money goes', direction(data)],
                      ['Currency', data.currency],
                      ['Created', formatTime(data.createdAt)],
                      ['Transaction reference', data.providerRef || 'Given once the money has moved'],
                      [forClaim ? 'Claim number' : 'Policy number', data.referenceNumber],
                      ...linkedRecord(data, policy && planName(policy, catalogue), claim),
                    ]}
                  />
                  <p className="dash-test">This demo uses a test payment provider, so no real money moves.</p>
                </section>
                <section>
                  <SectionHead title={forClaim ? 'Other payments for this claim' : 'Other payments for this policy'} />
                  <RelatedPayments api={api} payment={data} />
                </section>
              </div>
            </>
          )
        }}
      </Async>
    </>
  )
}

const paysOut = (payment: Payment) => ['CLAIM', 'REFUND'].includes(payment.referenceType)

function amountTitle(payment: Payment): string {
  const done = payment.status === 'SUCCEEDED'
  if (paysOut(payment)) return done ? 'Paid to you' : 'To be paid to you'
  if (payment.referenceType !== 'POLICY') return 'Amount'
  return done ? 'You paid' : payment.status === 'EXPIRED' ? 'Not charged' : 'Premium'
}

const direction = (payment: Payment) =>
  paysOut(payment) ? 'From your insurer to you' : payment.referenceType === 'POLICY' ? 'From you to your insurer' : 'Not stated'

function linkedRecord(payment: Payment, plan: string | undefined, claim: Claim | undefined): [string, ReactNode][] {
  switch (payment.referenceType) {
    case 'CLAIM':
      return [
        ['Claim', <a href={link('claims', payment.referenceId)}>{claim ? humanise(claim.benefitCode) : 'View claim'}</a>],
        ...(claim ? [['Claim status', claimLabel(claim.status).text] as [string, ReactNode]] : []),
      ]
    case 'POLICY':
    case 'REFUND':
      return [['Policy', <a href={link('policies', payment.referenceId)}>{plan ?? 'View policy'}</a>]]
    default:
      return []
  }
}

function RelatedPayments({ api, payment }: { api: Pick<Api, 'paymentsFor'>; payment: Payment }) {
  const payments = useResource('related:' + payment.referenceId, () => api.paymentsFor(payment.referenceId))
  return (
    <Async resource={payments} what="related payments" rows={2}>
      {(history) => <Related history={history} payment={payment} />}
    </Async>
  )
}

function Related({ history, payment }: { history: Payments; payment: Payment }) {
  const related = relatedPayments(history, payment)
  return (
    <>
      {related.length > 0 && (
        <ul className="dash-list">
          {related.map((entry) => (
            <li key={entry.id}>
              <a href={paymentHref(entry)}>
                <div>
                  <strong>{paymentKind(entry)}</strong>
                  <span>{formatTime(entry.createdAt)}</span>
                </div>
                <div>
                  <strong>{money(entry.amount, entry.currency)}</strong>
                  <Pill label={paymentLabel(entry)} />
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
      {!related.length && !history.partial && <p>There are no others.</p>}
      {history.partial && <PartialHistory />}
    </>
  )
}

/** Says plainly that a list of payments is not the whole list. */
export function PartialHistory() {
  return (
    <p className="srv-partial">
      <CircleAlert size={18} aria-hidden="true" />
      <span>
        <strong>This history is incomplete.</strong> Open Payments and choose Load more payments to check additional policies and claims.
      </span>
    </p>
  )
}
