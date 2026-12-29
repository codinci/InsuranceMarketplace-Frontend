/** The demo's first page: a short tour, the two roles, and what the made-up payment provider saw. */
import { ADJUSTER_EMAIL, CUSTOMER_EMAIL, PASSWORD } from './gateway.mjs'

const open = (stop, text, plain) =>
  `<form method="post" action="/demo/start"><button name="stop" value="${stop}"${plain ? ' class="plain"' : ''}>${text}</button></form>`

const TOUR = [
  ['As Amina, a customer', 'A policy that has not started', 'It is paid for and says when cover begins. It does not offer a claim before that day.', 'policy', 'Open the policy'],
  [
    'As Amina, a customer', 'A premium that is declined',
    'Tick “Make this test payment fail” and pay. Nothing is charged. Then untick it, choose “Lose the next answer” at the top of the page and try again. The app does not call that a failure, because the money may have moved. Repeat the same payment, and come back here to see what was charged.',
    'payment', 'Open the payment',
  ],
  [
    'As Amina, a customer', 'A claim that needs more information',
    'The insurer asked for a receipt. Choose a file, and the demo fills in a made-up one. Upload it, then send the response.',
    'claim', 'Open the claim',
  ],
  [
    'As Baraka, an adjuster at Acacia', 'The same claim, from the other side',
    'Once Amina has answered, the claim is back for a decision with her receipt. Approve it, then open it as Amina again to follow the payout.',
    'review', 'Open it as the adjuster',
  ],
]

/** `visit` is missing until a role is chosen. Nothing in here comes from what a visitor typed. */
export function guide(visit) {
  const attempts = visit?.attempts ?? []
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Demo guide | Miale</title>
    <link rel="icon" href="/sun.svg" />
    <link rel="stylesheet" href="/demo/guide.css" />
  </head>
  <body>
    <header><div><span><img src="/sun.svg" width="36" height="36" alt="" />Miale demo</span></div></header>
    <main>
      <h1>See Miale in two minutes</h1>
      <p>Everyone and everything here is made up: people, insurers, policies and money. The demo runs on this computer, accepts no real documents and forgets what you did when you start again or stop it.</p>
      <h2>The tour</h2>
      <ol class="tour">${TOUR.map(
        ([who, title, text, stop, button]) =>
          `<li><div><small>${who}</small><h3>${title}</h3><p>${text}</p></div>${open(stop, button)}</li>`,
      ).join('')}</ol>
      <h2>What the payment provider saw</h2>
      ${
        attempts.length
          ? `<dl>${attempts.map(({ what, result }, i) => `<div><dt>${i + 1}. ${what}</dt><dd>${result}</dd></div>`).join('')}</dl>`
          : '<p>No payments yet. Each request of the second stop is listed here, with whether it moved any money.</p>'
      }
      <h2>Look around</h2>
      <div class="row">${open('customer', 'Open as Amina', true)}${open('adjuster', 'Open as Baraka', true)}${open('compare', 'Compare two plans', true)}</div>
      <p>One browser has one session, so changing roles signs the other one out. To try the sign-in form, use ${CUSTOMER_EMAIL} or ${ADJUSTER_EMAIL} with the password ${PASSWORD}. Quotes, new claims, cancelling and account details are left out.</p>
      <h2>Start again</h2>
      <p>This puts every record back as it was. Another browser has its own copy.</p>
      <div class="row"><form method="post" action="/demo/reset"><button class="plain">Start again</button></form></div>
    </main>
  </body>
</html>
`
}
