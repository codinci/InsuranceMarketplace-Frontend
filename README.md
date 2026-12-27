# Miale

A responsive React and TypeScript client for [Insurance Marketplace](https://github.com/codinci/InsuranceMarketplace). Customers can sign in to review their policies, claims and payment activity. New members can browse the insurance catalogue. The app uses the gateway for account creation, sign-in, session renewal and sign-out.

## Local development

Use Node 22 and npm. Start the backend following its README, using port 18081 for the gateway. In this folder run:

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. For a gateway on port 8080, set `MIALE_GATEWAY=http://127.0.0.1:8080` in the shell before starting Vite. The dev server proxies relative `/api` requests and preserves the original host. A deployed build needs a same-origin reverse proxy for these routes.

Use fictional data in the demo. Create an account with a unique email and a 12–72 character password (maximum 72 UTF-8 bytes). Registration signs you in. Refresh tokens are kept in memory and rotated during the session. Reloading the page clears the local session. Sign out requests revocation on the server. Password recovery requires a future backend endpoint.

## Member dashboard

The dashboard reads customer data from the gateway under `/api/v1`. It uses the signed-in customer's access token for each request. Staff accounts keep their account view. No sample policies, claims or payments are bundled with the app.

For a local walkthrough, first register a new customer to see the empty dashboard. To try a populated account, use the local backend to create a profile, request a quote, purchase the policy and complete the mock payment for that same customer. The [backend smoke script](https://github.com/codinci/InsuranceMarketplace/blob/main/scripts/smoke.sh) shows the request bodies and ordering. A paid policy can have a future start date.

Policy cards and plan listings take their photo and accents from the insurer code. An insurer without a theme gets a neutral one. See the [insurer themes and photo credits](BRAND.md#insurer-themes).

## Verification

- `npm test` runs the Vitest suites, including session handling and dashboard behaviour.
- `npm run build` checks TypeScript and builds the static app in `dist/`.
- For a live check, register, sign out, try a wrong password, then sign in with the correct one and confirm the account name.

See the [visual identity](BRAND.md) and [API contracts](https://github.com/codinci/InsuranceMarketplace/tree/main/docs/openapi).
