# Miale frontend | Page review and delivery plan

**Local review · 28 December 2026 · Frontend baseline 7f63486**

The frontend now covers purchases, claims, policy servicing, staff tasks, a member inbox and sandbox password recovery. This report records the original scope and the local checks for each phase.

## Starting point at 7f63486

Registration, sign-in and sign-out work. Members can view an overview, plans and their terms, policies and insured members, claims and their history, documents, payments and account information. Acacia and Baobab have distinct visual treatments. Staff reach an account view. The gateway already exposes the operations below, so most of the missing work is in the client.

## 1. Buy cover | Reviewed locally

Keep the five existing navigation items. Put each action where the customer already looks for it. The steps below describe screens, which can share a route when that makes back navigation simpler.

| Screen and entry | Customer outcome | Acceptance check |
| --- | --- | --- |
| Profile from Account or checkout | Create or update personal and contact details, then return to the selected plan. | Prepopulate available fields. Never submit a masked ID as an actual ID. Explain any required re-entry. |
| Get a quote from plan details | Choose individual or family cover, a start date, members and benefit options. | Use the chosen plan's available modules, eligibility rules and limits. Show field errors without clearing valid entries. |
| Quote review | Inspect the premium breakdown, currency, covered members, selected limits and expiry. | Display the server quote. Changing rating inputs requires a new quote. An expired quote cannot proceed to purchase. |
| Purchase confirmation | Verify names and declarations before issuing a policy. | Require an explicit answer and acceptance. Prevent double submission. Check existing policy state after an uncertain response. |
| Premium payment and result | Complete a clearly identified demo payment or return to a pending premium from Policies. | Use the correct payment ID and idempotency key. Reconcile uncertain results before retrying. Show pending, failed, paid and future-start states accurately. |

**Release check.** Start with a new fictional customer. Complete an individual Acacia purchase and a family Baobab purchase against the local gateway. Confirm the premium and dates agree across the quote, policy, payment history and overview. Verify that leaving checkout and returning to a pending policy works. Confirm a second account cannot see the first account's form data. Check phone and desktop layouts, keyboard navigation, loading and network failure states. Run the full tests and production build.

## 2. File and manage claims | Reviewed locally

- **New claim and edit draft.** Start from Claims or a policy. Select a member, incident date, benefit, provider and amount using the claims service's policy evidence. Save an incomplete journey as a server draft where the API permits it. Reopen and edit it.
- **Documents and submission.** Show required evidence, upload status and recoverable file errors. Review the claim before submission. Confirm that the new status and history appear after submission.
- **Follow-up.** Link requests for information to a response screen. Offer withdrawal only when allowed, with confirmation. Verify that a submitted claim cannot be edited as a draft.

## 3. Service an existing policy | Reviewed locally

- **Payment detail.** Show the transaction reference, amount, currency, date, status and linked policy or claim. Distinguish premiums, payouts and refunds. Mark partial history clearly.
- **Cancellation review.** Show the policy's notice and refund rules before confirmation. Display the effective date and any refund returned by the backend. Do not promise an amount the API has not confirmed.
- **Compare plans.** Let customers compare a short list of available plans side by side. Distinguish shared family limits from per-member limits and optional benefits from included benefits. Direct customers to a quote for personalized prices.

## 4. Staff and account services | Reviewed locally

An adjuster needs a queue, claim evidence and decision screens. Administrators need insurer and plan management, staff provisioning and failed payment recovery. Verify role permissions and insurer isolation before exposing these operations. Each decision must refresh the authoritative status and handle conflicts.

At the baseline, password recovery had no auth endpoint and notifications were only logged. The backend now provides both APIs. The inbox and recovery screens are wired to them and covered by tests against a fake gateway. The browser review used the upgraded local demo and a loopback-only test mailbox. The API exposes no customer quote list, so cross-device quote history still needs backend support.

## Evidence and review

The review compares the React dashboard and routing at the baseline above with the [gateway-facing API contracts](https://github.com/codinci/InsuranceMarketplace/tree/main/docs/openapi) and [backend walkthrough](https://github.com/codinci/InsuranceMarketplace/blob/main/scripts/smoke.sh). The payment provider is a simulator. Use fictional data only. Keep sensitive details out of URLs, browser storage, logs and review screenshots.

Section 1 is implemented locally. Sections 2–4 have separate implementation and review records below.

## Phase 1 review | Local demo, 27 December 2026

| Scenario | Observed outcome |
| --- | --- |
| Create a customer profile | Saved successfully. Account displayed a masked ID. |
| Acacia Standard, individual with outpatient cover | Quoted KES 21,102.50. Left the payment page, reopened the pending policy and completed the demo payment. Cover starts 5 January 2027. |
| Baobab Family, adult and child with outpatient cover | Quoted KES 22,811.76. A simulated decline left the premium unpaid. The next attempt succeeded. Cover starts 6 January 2027. |
| Payment history | Both premiums appeared once as paid at the quoted amounts. |
| Switch between policies | Found and corrected a stale start date in the overview heading. Verified the selected Baobab policy and heading both displayed 6 January. Added a regression assertion. |

These checks used fictional customer details and the local payment simulator. Desktop and mobile quote screenshots were captured. The mobile check covered the quote summary only. Full keyboard navigation, session isolation during checkout and a live network interruption still need verification.

### Final verification

A clean install on Node 22.11.0 passed all 133 tests across six suites without compatibility flags. TypeScript, the Vite production build and the full npm audit passed with zero reported vulnerabilities. The test suite uses happy-dom. Tests cover duplicate quote and purchase clicks, lost responses and payment retries. Successful submissions stay locked until navigation. The local gateway script also verified that a second customer received 404 when requesting the first customer’s records.

The interface no longer assumes a fixed payment deadline because the backend can change it. The backend provides no quote list, so a customer needs the original quote link to resume. If a purchase response is lost, the quote may confirm purchase without identifying the policy. Customers can then find it under Policies. Checkout for a retired plan is unavailable when the app cannot retrieve its terms. A reload clears unfinished form data and signs the customer out.

## Review plan for phases 2–4

Each phase needs its own review against the gateway, followed by a combined build, dependency audit and regression run. Use disposable fictional accounts. Never reuse a paid policy from the earlier screenshots for a cancellation test.

| Phase | Verification before sign-off | Failure cases to check |
| --- | --- | --- |
| 2 · Claims | Save and reopen a draft, change a field, attach evidence, submit once, respond to a staff request and verify history. Withdraw a separate eligible claim. | Invalid attachments, incomplete submissions, stale claim state and another customer's claim. |
| 3 · Policy servicing | Compare Acacia and Baobab limits on desktop and phone. Open a payment and its source. Review cancellation terms and confirm the effective date and actual refund state. | Incomplete payment history, duplicate cancellation, and claim evidence unavailable. A refund due is distinct from a refund paid. |
| 4 · Staff | Check queue scoping, evidence and decisions across two insurers. Verify administration and failed payment recovery with separate roles. | Direct navigation without permission, a stale decision, repeat retries and unauthorized cross-insurer records. |
| 4 · Account services | Read only the current customer's notifications. Complete a reset using a local test mailbox and verify prior sessions are revoked. | Unknown email, expired or reused link, excessive requests, disabled delivery and cross-account access. |

The final review will distinguish verified behavior, automated coverage and outstanding limitations. No deployment or production messages are part of this review.

## Phase 4A review | Staff workspace

**Implemented and reviewed locally.** The two staff suites passed all 33 tests, and the frontend production build succeeded. A narrow header clipped the sign-out control during review. After correcting the layout, I verified the control stayed visible at 320, 390, 768 and 1024 pixels.

| Live check | Result |
| --- | --- |
| Platform administration | Listed both insurers and four published plan versions. Opened recovery with no failed payouts. Created two fictional staff accounts using the confirmation dialog. |
| Insurer administration | The Baobab administrator saw two Baobab plans. Direct navigation to platform insurer management returned to the queue. |
| Adjuster access | The Acacia adjuster saw Claims only. Opening Recovery directly returned to the queue. An in-review claim showed its evidence checks, receipt listing, history and decision controls. |
| Insurer isolation | Opening the same Acacia claim as the Baobab administrator returned no claim data. |

**Remaining limitations.** The later claims review verified approval. Rejection, payout and refund retries and plan publication or retirement still need a browser walkthrough. No real funds were used. The staff UI rechecks a claim before submitting a decision, but the API has no version precondition. Refund lookup requires a policy ID. The API does not provide draft terms for final review or staff account listing, modification or removal.

## Phase 3 review | 28 December 2026

I tested the integrated routes on the local gateway using a separate fictional customer. The comparison of Acacia Standard and Baobab Family showed per-member and shared limits with a separate quote link for each plan. The phone layout fit at 390 pixels without page overflow.

The customer paid a simulated KES 32,130 premium for Acacia Standard and cancelled on 28 December with 30 days of notice. Cover runs from 1 to 26 January 2027. Cancellation takes effect on 27 January. The server returned KES 29,841.29, matching 339 unused days out of 365. The separate payment record confirmed that same refund and linked to the original premium. No real funds moved.

I corrected wording that implied cover had already started and distinguished original policy dates from the cancellation date. The 76 focused servicing and dashboard tests passed, as did the production build. The API returns current transaction status, with no attempt history or settlement timestamp. A live claim-service outage, keyboard-only navigation and a screen reader check remain unverified.
The integration run passed all 277 tests across 14 suites with two workers. An earlier unrestricted run had five failures under heavy CPU load. The affected test files passed separately.

## Phase 2 review | 28 December 2026

I used a fictional customer and an Acacia adjuster in the local stack. As in the backend smoke test, a synthetic activation event established past cover in the claim service. This checks claim processing independently of the purchase flow, which sells future cover.

- Saved a KES 1,500 consultation draft. Submission was blocked until the receipt was attached. Uploaded a fictional PNG and submitted after confirming the details.
- Started review as the adjuster. Requested an itemised invoice. Verified on a 390-pixel phone layout that the customer could see the request. Uploaded the second document and sent the response.
- Confirmed both documents were listed and the customer response appeared in staff history. Approved the full KES 1,500. The claim progressed through payout pending to paid. Payments showed one matching simulated payout and linked back to the claim.
- All 74 tests in the claims and staff-page suites passed with two workers. The implementation team also exercised withdrawal, automatic rejection and cross-customer access denial against the local gateway.

**Backend finding resolved.** The customer response handler now checks for an outstanding information request after verifying ownership. In the rebuilt local stack, an early response returned 409 INVALID_TRANSITION with the claim and its history unchanged. The adjuster then started review and received a KES 1,100 estimate. A requested response succeeded and repeating it returned 409. The regression test also checks unchanged outbox events. The claim module reports 106 unit tests and 72 integration tests passed.

Responses only carry documents. The API does not provide removal of an uploaded document. The app retains incomplete forms in memory until they meet server draft validation.


## Phase 4B review | 28 December 2026

The local demo was upgraded with the auth migration and the inbox API. A fictional customer requested a link in the UI, received it in local Mailpit, changed the password and signed in with the new one. The link was removed from the address on opening. Reusing it from the sign-in screen was refused. No external mail was sent.

I checked two separate customer inboxes in the browser. One showed the earlier claim submission, payment and information request. The other showed the policy cancellation and matching refund. The new bell pushed Sign out off the edge at 320 pixels. I adjusted the spacing and checked the header from 320 to 1200 pixels.

Recovery is disabled by default. The optional demo mailbox is local and has no production delivery configuration. Resetting a password blocks refresh of prior sessions. An issued access token can remain valid until expiry, up to 15 minutes. The inbox has no read or unread state. It links to the relevant section rather than a specific claim or payment.

## Combined local validation

- Frontend passed 287 tests in 15 suites using two workers, the TypeScript and Vite production build, and the npm audit including development dependencies.
- The Maven reports for the four changed services show 351 passing tests with no skips. These comprise 178 for claims, 116 for auth, 30 for the gateway and 27 for notifications.
- The backend OWASP scan requires the NVD key in CI. Local npm audit results apply only to the frontend.

- The backend smoke and load stage passed on a separate Compose project with isolated host ports. The suite exercised claim decisions, payout and refund retries, expiry, reconciliation, notification access restrictions and disabled recovery. For 200 requests at concurrency 20, 112 succeeded and 88 were rate-limited as expected. No server or connection errors occurred. The 95th percentile was 22 ms against a 1,000 ms budget. This measures the local insurer listing endpoint only.
- The local browser demo uses Mailpit on loopback port 18025 for reset testing. It contains fictional accounts only. The temporary smoke environment and its data volumes were removed. No production deployment or external email occurred.

## Fewer requests and sessions that survive a reload | 28 December 2026

Three backend changes, each on its own branch, replace work the app did itself. The app needs all three.

| Page or action | Before | Now |
| --- | --- | --- |
| Payment history | One request for each policy and claim: up to 8 on the overview, and up to 30 at a time on Payments. | One request per 100 payments, `GET /api/v1/payments/mine`, sent again each time Payments is opened. |
| Plan catalogue | The insurers, then one request for each insurer. | The insurers and all plans side by side, `GET /api/v1/insurers` and `GET /api/v1/plans`. |
| Reloading the page | Signed the customer out. | `POST /api/v1/auth/session/refresh`, then the account and the page. |
| Refresh token | In the page's memory, sent in request bodies. | In an `HttpOnly` cookie that only the session endpoints receive. |

**To verify by hand**, with fictional accounts and the browser's network panel open:

1. Sign in as a customer with several policies. The overview asks for payments once. Payments lists premiums, payouts and refunds, newest first, and an unpaid premium still shows as owed.
2. Open the plan list. On a cold load, the first insurer and plan pages load in parallel. Each list needs another request for every additional page of up to 100 records. Comparing two plans still works.
3. Have an insurer pay a claim, or cancel a policy that gives a refund. Leave Payments and open it again. The payout or refund is there without **Refresh**.
4. As a customer with more than 100 payments, choose **Load more payments**. The list stays on screen and focus moves to the first older payment. Until everything is read, the overview says **Check payment status** for an unpaid policy whose premium it has not seen.
5. Reload on a policy. The same policy opens without a sign-in form in between. Under Application, the `refresh_session` cookie is marked HttpOnly, and Local Storage holds only `miale.session`.
6. Open a second tab, then sign out in the first. The second returns to sign-in. A reload of either stays there.
7. Go offline, sign out, go online again. The network panel shows `DELETE /api/v1/auth/session`.

**Checked against the real services.** The production build ran in Chromium against a temporary stack with the three backend changes merged: the gateway, auth, policy, claim and payment services, Kafka, Postgres and object storage. All accounts and payments were made up, and the stack was removed afterwards. It covered a premium that was due, declined and then paid, a claim payout, a cancellation refund, a declined payout and refund that an administrator repeated, 231 payments over three pages, a second customer who sees none of it, and steps 1 to 7. The notification service was left out, so the inbox was not part of this check. A refund appears about a second after a cancellation. Payments opened sooner than that shows it on the next visit.

**Limits.** Tabs share one session, so two people cannot use two accounts in one browser profile. Unfinished forms are still lost on a reload. A browser that blocks storage signs out on a reload, as before. An access token that was already issued works until it expires, at most 15 minutes after a sign-out.

## Emails about inbox messages | 28 December 2026

The backend can email a customer when something new is in the inbox ([ADR-033](https://github.com/codinci/InsuranceMarketplace/blob/main/docs/adr/ADR-033-notification-email.md)). It is off by default and sends to a local test mailbox only. The inbox shows **Email notice sent** on a message only when the backend reports that the mail server accepted one. An older backend does not report it, and the inbox then shows nothing about email. The password recovery screen now says a link is on its way instead of claiming it was sent, because the backend answers before it sends.

**Checked against the real services.** The production build ran in Chromium with the gateway, auth and notification services, Kafka, Postgres and Mailpit in a temporary stack, which was removed afterwards. All accounts were made up. The claim and payment messages were written to Kafka by hand, because those services were left out.

| Step | Result |
| --- | --- |
| Register while the mail server is down | The welcome message is in the inbox, without an email notice |
| Start the mail server | One welcome email arrives within a minute, and the inbox says so |
| Receive a claim question and send its event twice | One message and one email. The email has no claim number or question in it |
| Upgrade a stack with an existing customer | No second welcome and no email. Their next message is emailed |
| Open the inbox as another customer, as staff and signed out | Only their own messages, 403 and 401 |
| Reset the password from the emailed link | The old password is refused and the new one works |
| Open the inbox link from an email while signed out | The inbox opens after sign-in |

**Limits.** Customers cannot turn emails off, and nobody confirms that an address belongs to the customer. The inbox has no read or unread state, and new messages appear after **Refresh** or on the next visit.

## Lists that are checked and bounded | 29 December 2026

The app read every page of claims and plans before it showed the overview, and trusted whatever numbers came with a page. It now reads what the page shows and refuses numbers that do not fit ([paging.ts](../src/paging.ts)).

Record requests in the [fictional gateway](../e2e/gateway.ts), without sign-in and the account name, for a customer with cover from two insurers:

| Plans and claims | Overview before | Overview now | Then all claims | Then all plans | Return visit |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 of each | 6 | 7 | 0 | 1 | 0 |
| 100 of each | 6 | 7 | 0 | 1 | 0 |
| 500 of each | 14 | 7 | 4 | 5 | 0 |

A small catalogue costs one request more, because plan names now come from each insurer the customer has cover with. [loading.spec.ts](../e2e/loading.spec.ts) repeats the present counts on every pull request, and checks a payment list that contradicts itself and a list that the customer leaves halfway.

**Limits.** An action that a claim needs is announced on the overview only for the 100 newest claims, and the page says so. A customer with cover from more than four insurers reads the whole plan list for the names. A list of more than 2,000 records is refused, except payments, which are read page by page.

## Answers that are not saved yet | 29 December 2026

Leaving a changed profile, a chosen file or a staff form lost the answers without a word, and so did a reload on any form. The [frontend guide](frontend-guide.md#unfinished-work) describes how the app protects those answers. [unsaved.spec.ts](../e2e/unsaved.spec.ts) checks it in Chromium and Firefox: Back, Forward, two steps back, a menu link, **Cancel**, a typed address, **Refresh**, a reload, a successful save, signing out, a session that ended and another tab that signs in as someone else. It also checks that nothing typed is in storage, cookies, the address, the title or the history.

**Limits.** The browser words its own question and can leave it out. A session that ends on its own still discards what was not saved. Opening a password reset link in the same tab closes the workspace without a question. Places from before the sign-in are not numbered, so staying after a step back to one of them can change where Back leads next.
