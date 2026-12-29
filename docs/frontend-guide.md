# Miale frontend guide

[Back to the README](../README.md) · [Local development](../README.md#local-development)

## Sessions

Reloading the page or opening another tab keeps the customer signed in. The refresh token is in an `HttpOnly` cookie, which scripts cannot read, and the access token stays in memory. Browser storage holds only a random mark that says a session exists (see [auth.ts](../src/auth.ts)). The session ends with **Sign out**, after 7 days without use, when the password is reset, or when the browser drops its session cookies on closing.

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

Every list is checked before it is used ([paging.ts](../src/paging.ts)). The page number, size and totals must agree with each other and with the records, and each record must have the fields the app relies on. Otherwise the page says that it could not load and offers **Try again**. A list that goes on for more than 20 pages, or repeats itself, stops with the same message. The plan list has no such end, see [Finding a plan](#finding-a-plan). A failed or incomplete payment answer never counts as proof that a premium is owed.

A page reads what it shows. The overview reads the 100 newest claims and says so when there are more. It reads plan names only for the insurers the customer has cover with. Every plan is read only for a search. A page that was read once opens again without a request. Leaving a page stops the reads that only it was waiting for.

Policy cards and plan listings take their photo and accents from the insurer code. An insurer without a theme gets a neutral one. See the [insurer themes and photo credits](../BRAND.md#insurer-themes).

## Finding a plan

The market can have any number of insurers and plans. **Plans** shows the first 50 as soon as the first page of 100 is here, and says how many there are in all ([plan-finder.tsx](../src/plan-finder.tsx)).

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

The app never resends a change by itself. If the answer to a payment is lost, it checks the payment first, and repeating that payment within the same workspace reuses its idempotency key (see [payment recovery](../README.md#payment-recovery)). If the answer to a purchase is lost, it checks the quote, which can create only one policy.

Answers in unfinished forms, payment keys and personal details stay in memory. Signing out or reloading discards them. The backend has no list of quotes, so keep a quote's address to return to it later.

## Unfinished work

Nothing that someone types is written to the browser's storage ([unsaved.ts](../src/unsaved.ts)). The app protects it in other ways:

- **Claims, quotes and names for a policy wait in the open tab.** Other pages say so and offer **Continue** and **Discard**. Leaving the form asks nothing, because nothing is lost.
- **A profile, a chosen file and the staff forms go with their page.** The app asks before it leaves them, by a link, with Back or by an address. **Keep editing** returns to the same place in the history.
- **A reload or closing the tab** makes the browser ask, while there is something to lose. Some browsers ask only after a click or a key press on the page, and phones may not ask at all.
- **A saved claim draft is on the server.** Claims links to the latest one with the time it was saved, and so does the form that changes it.
- **Signing out, a session that ends and another tab that signs in as someone else** close the page at once, without a question, and forget the answers.

## Finding your way

- **Every page has its own tab title**, such as **Payments | Miale**. A title names the kind of page and never a person, a policy, an amount or a treatment, because titles end up in the browser's history and on shared screens ([workspace.tsx](../src/workspace.tsx)).
- **The first stop of the Tab key is Skip to main content**, in both workspaces. It moves the focus and leaves the address alone, because the address says which page is open.
- **Opening a page puts the focus on its heading**, also with Back. A result or an error takes the focus when the button that caused it is gone.
- **The menu at the bottom of a small or zoomed screen** does not cover what the Tab key reaches. Neither does the bar with the ticked plans above it.
- **Safari's Tab key passes links by** unless the person turns that on, or presses Option and Tab. That is their choice, so the app leaves it alone. Only the skip link is always a stop. Fields, tick boxes and buttons are too.

## Speed

- **Startup recovery.** Vite prerenders the sign-in form with inline styles. If someone submits before the application loads, the app sends the request once it is ready. A script in [index.html](../index.html) shows a slow-start notice after eight seconds and offers **Try again** if loading fails. Returning users and password reset links keep their original destination.
- **Runtime choice.** [Package aliases](../package.json) route React and React DOM imports through Preact?s compatibility layer to reduce download size. Check new dependencies against Preact before relying on React-specific behaviour.
- **Parallel reads.** After authentication, [first-reads.ts](../src/first-reads.ts) starts page requests alongside the account lookup. The page can consume each response once within ten seconds. Mutations invalidate pending results.
- **Code loading.** Hovering over, touching or focusing a navigation link fetches the destination?s code.
- **Regression limits.** [Browser checks](../e2e/budgets.spec.ts) enforce [transfer and request budgets](../benchmark/budgets.json). After a deliberate change, rebuild and run `npm run budgets:update` to review the baseline diff. [Timing benchmarks](../benchmark/README.md) run separately because elapsed time varies across machines.
