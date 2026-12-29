# Miale

A responsive React and TypeScript client for [Insurance Marketplace](https://github.com/codinci/InsuranceMarketplace). Customers can compare plans, get a quote, buy individual or family cover and pay for it in a test checkout. They can file and follow up claims, cancel a policy, review payments and read notifications. Insurer staff get their own workspace for claim decisions, plans, team accounts and failed payments. The app uses the gateway for accounts, sessions and password recovery.

## See it in two minutes

With Node 22.12 or later, one command installs what is missing, builds the app and starts a demo. It needs no backend.

```sh
npm run demo
```

Open http://127.0.0.1:4180/demo and follow the four stops. You play a customer, Amina, and an insurer's adjuster, Baraka. Every person, insurer, policy and amount is made up.

**1. A policy that has not started.** It is paid for, says when cover begins and offers no claim before that day.

![The page of a Baobab Lite policy. It is marked Upcoming, and cover starts in 20 days.](docs/tour/upcoming.png)

**2. A premium that is declined, and one whose answer is lost.** These look alike to a program and are very different for a customer. The [case study](#case-study-a-payment-with-no-answer) below is about this stop.

**3. A claim that needs more information.** The insurer's own words come first, and the customer answers with a document.

![A claim marked More information needed, with the insurer's request for a receipt above the details and progress.](docs/tour/claim.png)

**4. The same claim from the other side.** The adjuster sees the new receipt, decides, and confirms on a second step. Amina can then follow the payout.

![The adjuster's page with the customer's invoice and receipt, and the choice to approve, ask for information or reject.](docs/tour/decision.png)

The guide also opens a comparison of two plans, where who shares a limit matters as much as the amount:

![Acacia Standard and Baobab Family side by side. Acacia's inpatient limits are per member, and Baobab's are shared.](docs/tour/compare.png)

### What the demo is, and is not

It is the same production build, in front of a small [made-up gateway](demo/gateway.mjs) that keeps its records in memory. The label on top and the guide are added by the [demo server](demo/server.mjs) to the page on its way out. The build in `dist/` holds none of it, and a test checks that.

- **It stays on your computer.** It listens on 127.0.0.1 only, and tells the browser to refuse any request elsewhere. The first run downloads the packages from npm. Photo credits are ordinary links to other sites.
- **It takes no real details.** Choosing a file fills in a made-up receipt, and the server refuses any other. Registration, quotes, new claims, cancelling and profile details are left out.
- **Visitors are separate.** Each browser has its own records. **Start again** puts them back, and an hour without use or stopping the demo forgets them.
- **It is not the backend.** It imitates the answers that the tour needs. The real rules for prices, limits and access live in the [backend](https://github.com/codinci/InsuranceMarketplace).

For another port, run `npm run demo -- 5000`. To make the pictures again, keep the demo running and run `npm run demo:pictures` in a second terminal.

## Case study: a payment with no answer

**What the customer sees.** Amina presses **Pay KES 32,130** and her connection drops. The money may have moved, or it may not. An app that says "Payment failed, try again" invites her to pay twice. One that says nothing leaves her without cover, or thinking that she is.

**The choice.** A refusal and a silence are different facts, so they get different screens and different next steps.

| The provider said no | Nobody answered |
| --- | --- |
| ![Payment declined. Nothing was charged. The button says Try again.](docs/tour/declined.png) | ![We could not confirm your payment. The main button says Check payment status, and a second one says Repeat the same payment.](docs/tour/unconfirmed.png) |
| Nothing was charged, and the app says so. | It may have gone through, and the app says so. |
| Trying again is a new payment with a new key. | Checking comes first. Repeating sends the same key, so the provider recognises it. |

The key is remembered before the request leaves and is dropped only once it is known how the attempt ended. Leaving the page does not lose it. Reloading does, because payment keys are never written to browser storage. The page then reads the payment afresh before it offers to pay.

**The test.** A [browser test](e2e/demo.spec.ts) follows the tour: one refusal, one lost answer, one repeat. It expects two keys in three requests, with the last two alike.

**The result.** Three requests, one charge. The demo's guide lists what its payment provider saw. This is the end of the same path without the refusal:

![What the payment provider saw: a payment whose answer was lost was charged once, and the same payment sent again was recognised and not charged.](docs/tour/ledger.png)

This shows that the app does its part. It is a simulated provider, so it says nothing about a real one.

**The same idea elsewhere**

- **A list that is not complete proves nothing.** Payments are read 100 at a time. If a premium is missing from the ones read so far, it could be on an older page. The app says "Check payment status" then, and says that a premium is due only once it has seen it unpaid ([premiumState](src/dashboard-data.ts)).
- **An app that does not load has to say so.** Nothing in the app can report that the app is missing, so a few lines in `index.html` do. Someone who is signed in keeps their session and their page, and never sees a sign-in form in between.

![Miale did not load. Check your connection, then try again.](docs/tour/recovery.png)

**A trade-off: Preact in place of React.** Most customers would open this on a phone. The library is now 8.2 kB of the download with gzip. The price is staying with what React 18 offers, pointing the test tools at the same copy of Preact, and checking that each React package works with it. Swapping back means changing two lines in `package.json` and the build's chunk and test settings. The [benchmark](benchmark/README.md) measured this change together with on-demand pages, smaller photos and a smaller font: a first visit to the overview went from 226 to 91 kB. It cannot say how much of that is Preact's. That was measured before the backend merged some lists into one. The same visit now takes 100 kB, with more of the app's checks and safeguards in it.

## Local development

Use Node 22 and npm. [.nvmrc](.nvmrc) holds the exact version that CI uses. Start the backend following its README, using port 18081 for the gateway. In this folder run:

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. For a gateway on port 8080, set `MIALE_GATEWAY=http://127.0.0.1:8080` in the shell before starting Vite. The dev server proxies relative `/api` requests and preserves the original host. A deployed build needs a same-origin reverse proxy for these routes.

Use fictional data here too. Create an account with a unique email and a 12–72 character password (maximum 72 UTF-8 bytes). Registration signs you in.

## Sessions

Reloading the page or opening another tab keeps the customer signed in. The refresh token is in an `HttpOnly` cookie, which scripts cannot read, and the access token stays in memory. Browser storage holds only a random mark that says a session exists (see [auth.ts](src/auth.ts)). The session ends with **Sign out**, after 7 days without use, when the password is reset, or when the browser drops its session cookies on closing.

- **All tabs share one session.** Signing out in one tab signs out the others. Signing in as somebody else ends the earlier session, and its tabs return to sign-in.
- **A sign-out without a connection** closes the account on screen at once. The app tells the server when the connection or the page is back.
- **It needs a backend with `/api/v1/auth/session`** ([ADR-032](https://github.com/codinci/InsuranceMarketplace/blob/main/docs/adr/ADR-032-browser-session-cookie.md)) on the same origin. The backend refuses these requests from any other origin.
- **In development, open the app at `http://localhost`.** The cookie is `Secure`, and browsers accept that over plain HTTP on localhost only. If yours does not, the backend runbook names a setting for local use.

## Password recovery

Customers choose **Forgot password?** on the sign-in form. The confirmation is the same whether or not the account exists. The emailed link works once, for 30 minutes under the backend's default settings. A new password ends earlier sessions within 15 minutes. Opening a link takes priority over a session already open in that tab. The app removes the token from the address as soon as it loads and keeps it only in memory. Staff ask their administrator instead.

The backend keeps recovery off by default, and the app then says it is unavailable. To try it, turn on the local mail sandbox described in the [backend runbook](https://github.com/codinci/InsuranceMarketplace/blob/main/docs/runbook.md). It needs a backend version with password reset and the notification API. The sandbox never sends real email.

The same sandbox can catch the emails about new inbox messages. They have their own setting, `NOTIFICATION_EMAIL_DELIVERY`, and are off by default. The inbox works without them. Email is the only channel outside the app: there are no text messages or push notifications.

## Member dashboard

The dashboard reads customer data from the gateway under `/api/v1`. It uses the signed-in customer's access token for each request. The **Inbox** beside the account link lists the customer's own notifications, newest first. The backend does not record which ones were read, so there is no unread count. A message reads **Email notice sent** when the backend reports that its mail server accepted a short email about it. That does not mean the email arrived. The email holds no details and links to `#/inbox`, which opens after sign-in. Staff accounts open the staff workspace instead. No sample policies, claims or payments are bundled with the app.

Payments come from one list of everything the customer paid or was paid, read 100 at a time. Opening **Payments** reads the newest ones again, because payouts and refunds arrive without the customer doing anything in the app. While older payments have not been read, the app says a premium is owed only if it has seen that premium unpaid.

Every list is checked before it is used ([paging.ts](src/paging.ts)). The page number, size and totals must agree with each other and with the records, and each record must have the fields the app relies on. Otherwise the page says that it could not load and offers **Try again**. A list that goes on for more than 20 pages, or repeats itself, stops with the same message. The plan list has no such end, see [Finding a plan](#finding-a-plan). A failed or incomplete payment answer never counts as proof that a premium is owed.

A page reads what it shows. The overview reads the 100 newest claims and says so when there are more. It reads plan names only for the insurers the customer has cover with. Every plan is read only for a search. A page that was read once opens again without a request. Leaving a page stops the reads that only it was waiting for.

Policy cards and plan listings take their photo and accents from the insurer code. An insurer without a theme gets a neutral one. See the [insurer themes and photo credits](BRAND.md#insurer-themes).

## Finding a plan

The market can have any number of insurers and plans. **Plans** shows the first 50 as soon as the first page of 100 is here, and says how many there are in all ([plan-finder.tsx](src/plan-finder.tsx)).

- **Show more plans** adds 50 and moves the focus to the first new one.
- **Insurer** reads the list of that insurer alone.
- **Search** appears when there are more than 12 plans. Every word has to be in the plan's name, its insurer or the parts of its cover, as the row shows them. Capitals and accents do not matter. It never looks at prices or limits, because the list has none.
- **A search is not over until every plan was seen.** The gateway cannot search, so the app reads the rest of the list and shows what matches meanwhile, with "2 matching plans so far. 300 of 500 plans searched…". "No plans match" appears only after the last page. If a page fails, what was found stays, and **Try again** goes on from there.
- **The list can change while it is read.** A plan that comes or goes moves the others to different pages, where one could be missed. The totals or a repeated plan give that away, and the app then reads the list again.
- **A very long list takes its time.** The gateway allows 100 requests at once and two a second after that. After 50 pages the app asks for one a second, so other pages still open.
- **Ticked plans are never hidden.** When a filter leaves one out, a line above the list says so and can remove it. The choices, the filters and the length of the list are still there after Back, until the customer signs out.

The comparison page reads the plans in its link, and the lists of their insurers to be sure that they are still on sale. A plan's own page would also open before and after its sale.

## Buying cover

Register a new customer with fictional details, then:

1. Open a plan and choose **Get a quote**. Pick who to cover, a start date from tomorrow up to 60 days ahead, and the benefit levels that plan offers.
2. Review the insurer's price, its breakdown and how long it is held. Changing any detail needs a new quote.
3. Add an insurance profile if the account has none. It can also be added or edited under **Account**. The main member's date of birth and sex must match it. The server only returns a masked national ID, so any edit asks for the full ID again.
4. Confirm each member's name, answer the health question and accept the terms. Nothing is ticked in advance.
5. Pay the premium. The provider is a simulator, so no money moves. **Make this test payment fail** shows a declined payment.

A policy that is not paid within 24 hours is cancelled under the backend's default settings. Until then, reopen it under **Policies** to pay. A paid policy can have a future start date and shows as Upcoming.

The app never resends a change by itself. If the answer to a payment is lost, it checks the payment first, and repeating that payment reuses its idempotency key. If the answer to a purchase is lost, it checks the quote, which can create only one policy.

Answers in unfinished forms, payment keys and personal details stay in memory. Signing out or reloading discards them. The backend has no list of quotes, so keep a quote's address to return to it later.

## Unfinished work

Nothing that someone types is written to the browser's storage ([unsaved.ts](src/unsaved.ts)). The app protects it in other ways:

- **Claims, quotes and names for a policy wait in the open tab.** Other pages say so and offer **Continue** and **Discard**. Leaving the form asks nothing, because nothing is lost.
- **A profile, a chosen file and the staff forms go with their page.** The app asks before it leaves them, by a link, with Back or by an address. **Keep editing** returns to the same place in the history.
- **A reload or closing the tab** makes the browser ask, while there is something to lose. Some browsers ask only after a click or a key press on the page, and phones may not ask at all.
- **A saved claim draft is on the server.** Claims links to the latest one with the time it was saved, and so does the form that changes it.
- **Signing out, a session that ends and another tab that signs in as someone else** close the page at once, without a question, and forget the answers.

## Finding your way

- **Every page has its own tab title**, such as **Payments | Miale**. A title names the kind of page and never a person, a policy, an amount or a treatment, because titles end up in the browser's history and on shared screens ([workspace.tsx](src/workspace.tsx)).
- **The first stop of the Tab key is Skip to main content**, in both workspaces. It moves the focus and leaves the address alone, because the address says which page is open.
- **Opening a page puts the focus on its heading**, also with Back. A result or an error takes the focus when the button that caused it is gone.
- **The menu at the bottom of a small or zoomed screen** does not cover what the Tab key reaches. Neither does the bar with the ticked plans above it.
- **Safari's Tab key passes links by** unless the person turns that on, or presses Option and Tab. That is their choice, so the app leaves it alone. Only the skip link is always a stop. Fields, tick boxes and buttons are too.

## Speed

The sign-in page is drawn while the app is built, and its styles are part of `index.html`. A phone shows it as soon as that one file arrives. The app then takes over the same page. If someone presses **Sign in** before that, the app sends the form once it is ready. The build fails if the page cannot be drawn.

A small script in `index.html` watches the start, because nothing in the app can report that the app is missing. After eight seconds it says that Miale is slow. If the code does not arrive or stops with an error, it says so and offers **Try again**, which reloads the same address. A reset link and a signed-in customer's page both survive that. Someone who opened a reset link or is signed in sees "Opening Miale…" meanwhile, and never the sign-in form. The page forbids the browser to submit a form by itself, so a password cannot leave it without the app, and without JavaScript there is no form at all.

- **Preact stands in for React.** `package.json` points `react` and `react-dom` at Preact's compatible version. Write components as for React 18, and import from `react` as usual. The features new in React 19 are not there.
- **The first reads start early.** Once a customer's password is accepted or a reloaded page has its session back, the app asks for the records of their first page together with their name. An early answer is used once, within ten seconds, and is dropped as soon as anything changes. [first-reads.ts](src/first-reads.ts) lists the addresses. A test fails if one of them no longer matches what the page reads.
- **Pages load when they are about to be opened.** Pointing at, touching or focusing a link fetches the code behind it.

- **Weight and requests have a budget.** A pull request fails if a main page transfers over 10% more than [budgets.json](benchmark/budgets.json) says, or asks for one more file or record ([budgets.spec.ts](e2e/budgets.spec.ts)). `npm run budgets:update` writes new numbers after a build, so a reviewer sees every increase in the diff.

The [benchmark](benchmark/README.md) compares two builds on a simulated phone, and has the latest results. Its times come from one computer and are not measurements of real customers. The app collects none.

## Verification

- `npm test` runs the Vitest suites, including session handling, password recovery, the inbox, claims, policy servicing, the staff workspace and the whole purchase journey against a fake gateway.
- `npm run build` checks TypeScript and builds the static app in `dist/`.
- `npm run test:browser` runs the browser tests in [e2e](e2e) against the build in `dist/`, so build first. Run `npx playwright install chromium firefox webkit` once before. They cover a start that fails or is slow, sign-in, a policy, a partial payment list, a declined premium, a claim decision and sign-out, request counts with up to 500 plans and claims, finding and comparing plans among 500 and 2,504 of twenty insurers, the weight of each main page, unfinished forms, tab titles, the way through both workspaces with the keyboard, and the whole demo. They also run axe-core over the main pages at 1280 and 320 pixels. That finds some accessibility problems, and does not replace a pass with a keyboard and a screen reader.
- `npm run check` runs all of these in turn.
- **Three engines:** Chromium runs everything. Firefox and WebKit, the engine of Safari, run start-up, navigation, unfinished forms and the plan list, and WebKit the axe-core checks too. The tests keep WebKit's own Tab order. Linux WebKit tabs through links. On Windows and macOS the tests focus ordinary links directly and exercise Enter because Tab can skip them.
- **Slow startup:** the recovery suite holds the entry script back. In Playwright WebKit it submits with Enter on a real clock, because automated clicks can wait past the eight-second notice. Chromium and Firefox exercise repeated clicks with a controlled clock.
- **Not checked yet:** a pass with a real screen reader, a physical phone, and Safari itself on a Mac or an iPhone. The checks at 200% zoom use a window of the size that zoom leaves.
- For a live check, follow the steps under [Buying cover](#buying-cover) with a running backend. Also register, sign out, try a wrong password, then sign in with the correct one and confirm the account name. Reload the page and check that the same page opens. Sign out in one of two tabs and check that the other returns to sign-in.

The browser tests need no backend. Each one has its own [fictional gateway](e2e/gateway.ts) and fails if the page asks for another site, sends a request that no fixture answers or puts a secret in an address. The tests of the demo use the demo's own server instead, and fail if the page asks for another site or breaks.

[CI](.github/workflows/ci.yml) runs the same steps from the lockfile on every pull request and on `main`. When a browser test fails it keeps a picture with the form fields emptied, and the list of requests without their contents, for seven days.

See the [visual identity](BRAND.md) and [API contracts](https://github.com/codinci/InsuranceMarketplace/tree/main/docs/openapi).
