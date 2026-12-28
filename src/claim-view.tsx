/** One claim as a customer sees it: amounts, checks, progress and documents. */
import { useState, type ReactNode } from 'react'
import { Check, FileText, X } from 'lucide-react'
import { checkText, stepNote } from './claims'
import {
  claimLabel,
  fileSize,
  formatDate,
  humanise,
  link,
  money,
  DashboardError,
  type Api,
  type Claim,
  type ClaimDocument,
  type ClaimPolicy,
  type PolicyDetail,
  type StatusChange,
} from './dashboard-data'
import { Async, dataOf, Facts, PageHead, Pill, SectionHead, type Resource } from './dashboard-parts'

export function ClaimPage(props: {
  claim: Resource<Claim>
  history: Resource<StatusChange[]>
  documents: Resource<ClaimDocument[]>
  policy?: Pick<PolicyDetail | ClaimPolicy, 'members' | 'policyNumber'>
  documentUrl: Api['documentUrl']
  /** What just happened, or what the customer has to do before anything else. */
  above?: ReactNode
  below?: ReactNode
  /** The page lists the documents beside its own upload form instead. */
  ownDocuments?: boolean
}) {
  const loaded = dataOf(props.claim)
  return (
    <>
      <PageHead title={loaded ? `${humanise(loaded.benefitCode)} claim` : 'Claim'} back={{ href: link('claims'), text: 'All claims' }}>
        {loaded && <Pill label={claimLabel(loaded.status)} />}
      </PageHead>
      <Async resource={props.claim} what="this claim" rows={5}>
        {(claim) => {
          const member = props.policy?.members.find((entry) => entry.memberNumber === claim.memberId)
          // The reviewer's own words come first. A rejection code only names the check that failed.
          const reason = claim.decisionReason ?? (claim.rejectionReason && checkText(claim, claim.rejectionReason))
          const asked = ['INFO_REQUESTED', 'UNDER_REVIEW'].includes(claim.status)
          const checks = !!claim.assessments?.length && (
            <>
              <h3>Automatic checks</h3>
              <ul className="dash-checks">
                {claim.assessments.map((check) => (
                  <li key={check.ruleCode} className={check.result === 'PASS' ? '' : 'dash-failed'}>
                    {check.result === 'PASS' ? <Check size={17} aria-hidden="true" /> : <X size={17} aria-hidden="true" />}
                    <span>
                      <span className="dash-sr">{check.result === 'PASS' ? 'Passed: ' : 'Not passed: '}</span>
                      {checkText(claim, check.ruleCode)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )
          return (
            <>
              {props.above}
              <div className="dash-amounts">
                <div>
                  <span>Claimed</span>
                  <strong>{money(claim.amountClaimed, claim.currency)}</strong>
                </div>
                {claim.amountApproved != null && (
                  <div>
                    <span>Approved</span>
                    <strong>{money(claim.amountApproved, claim.currency)}</strong>
                  </div>
                )}
              </div>
              {reason && (
                <div className="dash-reason">
                  <strong>{asked ? 'What your insurer asked for' : 'Reason for the decision'}</strong>
                  <p>{reason}</p>
                </div>
              )}
              <div className="dash-columns">
                <section>
                  <SectionHead title="Details" />
                  <Facts
                    items={[
                      ...(claim.claimNumber ? [['Claim number', claim.claimNumber] as [string, string]] : []),
                      ['Member', member ? `${member.firstName} ${member.lastName}` : claim.memberId],
                      ['Date of incident', formatDate(claim.incidentDate)],
                      ...(claim.providerName ? [['Provider', claim.providerName] as [string, string]] : []),
                      ...(claim.cause ? [['Cause', humanise(claim.cause)] as [string, string]] : []),
                      ...(claim.surgical != null ? [['Surgery', claim.surgical ? 'Yes' : 'No'] as [string, string]] : []),
                      ...(claim.conditionTags?.length
                        ? [['Conditions', claim.conditionTags.map(humanise).join(', ')] as [string, string]]
                        : []),
                      [
                        'Policy',
                        <a href={link('policies', claim.policyId)}>{props.policy?.policyNumber ?? 'View policy'}</a>,
                      ],
                    ]}
                  />
                  {claim.description && <p>{claim.description}</p>}
                  {!props.ownDocuments && checks}
                </section>
                <section>
                  <SectionHead title="Progress" />
                  <Async resource={props.history} what="the claim’s progress">
                    {(steps) =>
                      steps.length ? (
                        <ol className="dash-steps">
                          {[...steps].reverse().map((step, i) => (
                            <li key={step.changedAt + i}>
                              <strong>{claimLabel(step.to).text}</strong>
                              <span>{formatDate(step.changedAt)}</span>
                              {stepNote(claim, step) && <p>{stepNote(claim, step)}</p>}
                            </li>
                          ))}
                        </ol>
                      ) : (
                        <p>No progress recorded yet.</p>
                      )
                    }
                  </Async>
                  {props.ownDocuments && checks}
                  {!props.ownDocuments && (
                    <>
                      <h3>Documents</h3>
                      <DocumentList documents={props.documents} open={(documentId) => props.documentUrl(claim.id, documentId)} />
                    </>
                  )}
                </section>
              </div>
              {props.below}
            </>
          )
        }}
      </Async>
    </>
  )
}

export function DocumentList(props: { documents: Resource<ClaimDocument[]>; open: (documentId: string) => Promise<string> }) {
  return (
    <Async resource={props.documents} what="documents" rows={2}>
      {(items) =>
        items.length ? (
          <ul className="dash-docs">
            {items.map((item) => (
              <DocumentRow key={item.id} item={item} open={() => props.open(item.id)} />
            ))}
          </ul>
        ) : (
          <p>No documents attached.</p>
        )
      }
    </Async>
  )
}

function DocumentRow({ item, open }: { item: ClaimDocument; open: () => Promise<string> }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function show() {
    // Opened before the request, because browsers block windows opened after a wait.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    setBusy(true)
    setError('')
    try {
      const url = await open()
      if (tab) tab.location.replace(url)
      else setError('Your browser blocked the new tab. Allow pop-ups for this site and try again.')
    } catch (cause) {
      tab?.close()
      setError((cause instanceof DashboardError ? cause : new DashboardError(500)).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <li>
      <button type="button" onClick={show} disabled={busy}>
        <FileText size={19} aria-hidden="true" />
        <span>
          <strong>{item.fileName}</strong>
          <span>
            {humanise(item.docType)} · {fileSize(item.sizeBytes)} · {busy ? 'Opening' : 'Opens in a new tab'}
          </span>
        </span>
      </button>
      {error && <p role="alert">{error}</p>}
    </li>
  )
}
