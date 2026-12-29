# Miale · Insurance marketplace

[![Frontend CI](https://github.com/codinci/InsuranceMarketplace-Frontend/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/codinci/InsuranceMarketplace-Frontend/actions/workflows/ci.yml)
[Run the demo](#run-the-demo) · [Payment recovery](#payment-recovery) · [Performance](#catalogue-performance) · [Architecture](#architecture) · [Verification](#verification) · [Backend](https://github.com/codinci/InsuranceMarketplace)

Miale connects two sides of an insurance claim. A customer compares cover, pays a premium and submits a claim. An adjuster can request a missing receipt, review the response and approve a payout. Both see what happens next.

The frontend uses **TypeScript, Preact with React 18 compatibility, and Vite**. Two decisions shape the experience. Customers can start comparing plans before the full catalogue arrives, and a lost payment response never appears as a decline.

The [local demo](#run-the-demo) uses fictional records and simulated payments. Preview [two plans side by side](docs/tour/compare.png) or see the adjuster workspace below.

![Adjuster reviewing an invoice and receipt before approving, requesting information or rejecting a claim](docs/tour/decision.png)

## Run the demo

Use Node.js 22.12 or later and npm. If you already have the repository, run `npm run demo` from its root. Otherwise, clone it first.

```sh
git clone https://github.com/codinci/InsuranceMarketplace-Frontend.git
cd InsuranceMarketplace-Frontend
npm run demo
```

Open [the local tour](http://127.0.0.1:4180/demo). The command installs missing dependencies, builds the production app and starts a local gateway with fictional records. No account or backend setup is required.

| Stop | What to try | What to look for |
| --- | --- | --- |
| 1 · [Policy](docs/tour/upcoming.png) | Open Amina’s paid policy. | Cover starts in 20 days. Filing a claim is unavailable until then. |
| 2 · [Payment](#payment-recovery) | Decline a payment, then lose the response to a second attempt. | Check the provider ledger after repeating the payment. |
| 3 · [Customer](docs/tour/claim.png) | Answer the adjuster’s request for a receipt. | The requested action appears above the claim history. |
| 4 · [Adjuster](docs/tour/decision.png) | Review the receipt as Baraka and confirm the decision. | Return to Amina’s account to follow the payout. |

<details>
<summary>How the demo isolates data and what it covers</summary>

The [demo server](demo/server.mjs) adds the guide to the production build as it serves each page. The [simulated gateway](demo/gateway.mjs) keeps separate records in memory for each browser. **Start again** resets them. They expire after an hour of inactivity or when the server stops.

The server listens on `127.0.0.1`. File selection substitutes a fictional receipt. Registration, quotes, new claims, cancellations and profile edits require the [full backend](#local-development). Use `npm run demo -- 5000` to change the port. To regenerate the screenshots, install Chromium with `npx playwright install chromium` and run `npm run demo:pictures` in a second terminal with the demo running on its default port.

</details>

## Payment recovery

Amina presses **Pay KES 32,130** and the connection drops. The provider may already have charged her. The next action depends on what the frontend can confirm.

| Confirmed decline | Response lost |
| --- | --- |
| ![Payment declined with a retry button](docs/tour/declined.png) | ![Unconfirmed payment with a status check and a repeat option](docs/tour/unconfirmed.png) |
| The provider declined the charge. A retry starts a new attempt with a new idempotency key. | The app offers a status check first. Repeating the payment reuses the original key so the service can recognise the attempt. |

[Payment handling](src/pay-page.tsx) records the key in memory before sending the request. It survives navigation within the workspace.

**What happens after a reload?** The key is lost. A fresh read can still show a pending payment while the first request is in flight. The [backend payment service](https://github.com/codinci/InsuranceMarketplace/blob/main/payment-service/src/main/java/com/example/insurance/paymentservice/service/PaymentService.java#L87-L121) locks the payment row, so a second request waits. If the first succeeds, the service rejects a new charge even with a different key.

The [browser test](e2e/demo.spec.ts) checks that the three requests use two distinct keys and that the final two share a key. The [simulated provider’s ledger](docs/tour/ledger.png) shows how it recognises a repeat. The demo exercises a simulator. A live integration would also need to reconcile provider charges if the server stopped before recording a result.

## Catalogue performance

Opening **Plans** used to fetch and render all 500 plans in the test market. The [plan finder](src/plan-finder.tsx) now renders 50 rows from the first page of 100 and fetches more pages on demand.

| Opening Plans with 500 plans | Before | After |
| --- | ---: | ---: |
| Median time from click to first visible results | 4,448 ms | 831 ms |
| Requests until network activity settled | 7 | 3 |
| Data transferred | 257 kB | 55 kB |

**First results appeared 81% sooner** in the median of nine visits per build. Chromium simulated a phone with 4× CPU slowdown, 1.6 Mbps download speed and 150 ms latency. This measures when browsing can begin. Searching the entire market still requires reading every page because the gateway lacks text search.

Bundling the finder with the overview avoids an extra request when Plans opens. It added 2.8 kB of JavaScript (+12%) and increased the total transfer for the Acacia overview from 96.7 to 99.7 kB (+3%). The [budget](benchmark/budgets.json) was raised explicitly. The wider run stopped early. This scenario was one of six that completed all nine visits. See the [method and limitations](benchmark/README.md) and [raw measurements](benchmark/results/2026-12-29-catalogue-large.json).

## Architecture

| Concern | Design decision | Evidence |
| --- | --- | --- |
| Routing | Hash routes support deep links without server-side route rewrites. The workspace owns Back, focus restoration and unsaved changes. | [Workspace](src/workspace.tsx) · [Navigation tests](e2e/navigation.spec.ts) |
| Server state | Views share in-flight reads and cache successful responses. The data layer invalidates stale entries and cancels shared reads when the last consumer leaves. | [Data layer](src/dashboard-data.ts) |
| Startup | Prerender sign-in and show a [recovery screen](docs/tour/recovery.png) if the application script fails. | [Entry point](index.html) · [Recovery tests](e2e/recovery.spec.ts) |
| Session | Keep access tokens in memory and coordinate sign-out across tabs. | [Session handling](src/auth.ts) |
| Incomplete data | Validate page totals and records. A missing premium on a partial list cannot establish that money is owed. | [Pagination](src/paging.ts) · [Data tests](src/dashboard-data.test.ts) |
| Accessibility | Skip links bypass menus. Keyboard tests check that fixed bars leave focused controls visible at narrow widths. | [Accessibility tests](e2e/accessibility.spec.ts) · [Unsaved forms](e2e/unsaved.spec.ts) |
| Page weight | Load pages on intent and enforce transfer and request budgets in CI. | [Budget checks](e2e/budgets.spec.ts) |

Preact keeps the runtime small at the cost of checking React library compatibility. An [earlier benchmark](benchmark/README.md) measured a drop from 226.1 to 91.4 kB on the first overview visit. That change also included lazy loading, smaller photos and a smaller font, so the measurement cannot isolate Preact’s contribution.

## Local development

For registration, quotes and live API calls, start the [backend](https://github.com/codinci/InsuranceMarketplace#readme) with its gateway on port 18081. Use the Node.js version in [.nvmrc](.nvmrc) and run these commands in the frontend repository.

```sh
npm ci
npm run dev
```

Open the localhost URL that Vite prints. For a gateway on port 8080, set `MIALE_GATEWAY=http://127.0.0.1:8080` in the shell before starting Vite. The dev server proxies relative `/api` requests and preserves the original host. A deployed build needs a same-origin reverse proxy for these routes.

Use fictional data here too. Create an account with a unique email and a 12–72 character password (maximum 72 UTF-8 bytes). Registration signs you in.

## Verification

From the repository root, install the locked dependencies and browser engines, then run the same checks as [CI](.github/workflows/ci.yml).

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run check
```

| Command | Scope |
| --- | --- |
| `npm test` | Vitest and Testing Library cover authentication, purchases, claims, staff decisions and error handling. |
| `npm run build` | Type-check with TypeScript and generate the production build in `dist/`. |
| `npm run test:browser` | Run Playwright against that build, including the demo, keyboard navigation, axe checks and performance budgets. |

Chromium runs the full suite. Firefox and WebKit cover startup, navigation, unsaved edits and the catalogue. WebKit also runs accessibility checks. The [test gateway](e2e/gateway.ts) supplies deterministic responses. The demo has its own server. On failure, CI retains [redacted browser evidence](e2e/fixtures.ts) for seven days.

**Manual checks still needed** include a screen reader, a physical phone and Safari on macOS or iOS. The 200% zoom tests simulate the available viewport. For a live integration check, follow [Buying cover](docs/frontend-guide.md#buying-cover) and confirm that signing out in one tab ends the session in a second tab.

## Further reading

- [Sessions](docs/frontend-guide.md#sessions) and [email recovery](docs/frontend-guide.md#password-recovery)
- [Plan search](docs/frontend-guide.md#finding-a-plan) and [buying cover](docs/frontend-guide.md#buying-cover)
- [Unsaved work](docs/frontend-guide.md#unfinished-work) and [keyboard navigation](docs/frontend-guide.md#finding-your-way)
- [Startup and page budgets](docs/frontend-guide.md#speed) and [customer data decisions](docs/customer-pages.md)
- [Visual identity](BRAND.md) and [API contracts](https://github.com/codinci/InsuranceMarketplace/tree/main/docs/openapi)
