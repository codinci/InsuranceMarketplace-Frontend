# Miale

A responsive React and TypeScript client for [Insurance Marketplace](https://github.com/codinci/InsuranceMarketplace). Customers can compare plans, get a quote, buy individual or family cover and pay for it in a test checkout. They can file and follow up claims, cancel a policy, review payments and read notifications. Insurer staff get their own workspace for claim decisions, plans, team accounts and failed payments. The app uses the gateway for accounts, sessions and password recovery.

## Local development

Use Node 22 and npm. [.nvmrc](.nvmrc) holds the exact version that CI uses. Start the backend following its README, using port 18081 for the gateway. In this folder run:

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. For a gateway on port 8080, set `MIALE_GATEWAY=http://127.0.0.1:8080` in the shell before starting Vite. The dev server proxies relative `/api` requests and preserves the original host. A deployed build needs a same-origin reverse proxy for these routes.

Use fictional data in the demo. Create an account with a unique email and a 12–72 character password (maximum 72 UTF-8 bytes). Registration signs you in.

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

Policy cards and plan listings take their photo and accents from the insurer code. An insurer without a theme gets a neutral one. See the [insurer themes and photo credits](BRAND.md#insurer-themes).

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

## Speed

The sign-in page is drawn while the app is built, and its styles are part of `index.html`. A phone shows it as soon as that one file arrives. The app then takes over the same page. If someone presses **Sign in** before that, the app sends the form once it is ready. The build fails if the page cannot be drawn.

A small script in `index.html` watches the start, because nothing in the app can report that the app is missing. After eight seconds it says that Miale is slow. If the code does not arrive or stops with an error, it says so and offers **Try again**, which reloads the same address. A reset link and a signed-in customer's page both survive that. Someone who opened a reset link or is signed in sees "Opening Miale…" meanwhile, and never the sign-in form. The page forbids the browser to submit a form by itself, so a password cannot leave it without the app, and without JavaScript there is no form at all.

- **Preact stands in for React.** `package.json` points `react` and `react-dom` at Preact's compatible version. Write components as for React 18, and import from `react` as usual. The features new in React 19 are not there.
- **The first reads start early.** Once a customer's password is accepted or a reloaded page has its session back, the app asks for the records of their first page together with their name. An early answer is used once, within ten seconds, and is dropped as soon as anything changes. [first-reads.ts](src/first-reads.ts) lists the addresses. A test fails if one of them no longer matches what the page reads.
- **Pages load when they are about to be opened.** Pointing at, touching or focusing a link fetches the code behind it.

The [benchmark](benchmark/README.md) compares two builds on a simulated phone, and has the latest results.

## Verification

- `npm test` runs the Vitest suites, including session handling, password recovery, the inbox, claims, policy servicing, the staff workspace and the whole purchase journey against a fake gateway.
- `npm run build` checks TypeScript and builds the static app in `dist/`.
- `npm run test:browser` runs the browser tests in [e2e](e2e) against the build in `dist/`, so build first. Run `npx playwright install chromium firefox` once before. They cover a start that fails or is slow, sign-in, a policy, a partial payment list, a declined premium, a claim decision and sign-out. They also run axe-core over the main pages at 1280 and 320 pixels. That finds some accessibility problems, and does not replace a pass with a keyboard and a screen reader.
- `npm run check` runs all of these in turn.
- For a live check, follow the steps under [Buying cover](#buying-cover) with a running backend. Also register, sign out, try a wrong password, then sign in with the correct one and confirm the account name. Reload the page and check that the same page opens. Sign out in one of two tabs and check that the other returns to sign-in.

The browser tests need no backend. Each one has its own [fictional gateway](e2e/gateway.ts), and fails if the page asks for another site, sends a request that no fixture answers or puts a secret in an address.

[CI](.github/workflows/ci.yml) runs the same steps from the lockfile on every pull request and on `main`. When a browser test fails it keeps a picture with the form fields emptied, and the list of requests without their contents, for seven days.

See the [visual identity](BRAND.md) and [API contracts](https://github.com/codinci/InsuranceMarketplace/tree/main/docs/openapi).
