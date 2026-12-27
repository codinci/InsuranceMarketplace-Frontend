# Miale

A responsive React and TypeScript client for [Insurance Marketplace](https://github.com/codinci/InsuranceMarketplace). This first release covers account creation, sign-in, session renewal and sign-out. The signed-in page shows the account identity. Policy and claims screens are outside this release.

## Local development

Use Node 22 and npm. Start the backend following its README, using port 18081 for the gateway. In this folder run:

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. For a gateway on port 8080, set `MIALE_GATEWAY=http://127.0.0.1:8080` in the shell before starting Vite. The dev server proxies relative `/api` requests and preserves the original host. A deployed build needs a same-origin reverse proxy for these routes.

Use fictional data in the demo. Create an account with a unique email and a 12–72 character password (maximum 72 UTF-8 bytes). Registration signs you in. Refresh tokens are kept in memory and rotated during the session. Reloading the page clears the local session. Sign out requests revocation on the server. Password recovery requires a future backend endpoint.

## Verification

- `npm test` runs Vitest against mocked auth responses.
- `npm run build` checks TypeScript and builds the static app in `dist/`.
- For a live check, register, sign out, try a wrong password, then sign in with the correct one and confirm the account name.

See the [visual identity](BRAND.md) and [auth API](https://github.com/codinci/InsuranceMarketplace/blob/main/docs/openapi/auth-service.json).
