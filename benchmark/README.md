# Page speed benchmark

[run.mjs](run.mjs) opens two or more production builds in turn, as a phone on a slow connection would, and compares what they download and when their pages appear. The gateway is a stand-in with made-up answers ([fixtures.mjs](fixtures.mjs)), so it needs no backend.

**These are lab measurements, not real-user metrics.** They say which of two builds is lighter or faster under one fixed set of conditions. They do not say how long a customer waits. Nothing is collected from real visits.

## Two kinds of evidence

| | What it holds | Where it runs | Can it stop a pull request? |
| --- | --- | --- | --- |
| [Budgets](budgets.json) | Bytes, files and gateway requests, which are the same on every computer | [budgets.spec.ts](../e2e/budgets.spec.ts), with the browser tests in CI | Yes |
| Benchmark | Times, with weight and requests beside them | By hand, or with the [Page speed](../.github/workflows/benchmark.yml) workflow on a runner of its own | No |

A budget fails when a page's scripts or its whole weight grow by more than 10%, or when it asks for one more file or gateway request. Find out why first. If the increase is worth it, `npm run build && npm run budgets:update` writes the new numbers, and the diff shows them to the reviewer. Ten small increases can still add up, so look at the diff of that file over time as well.

## Run it

```sh
# The build to compare with
git worktree add ../before d1ac251
(cd ../before && npm ci && npm run build)

npm ci && npm run build && npx playwright install chromium
npm run benchmark -- --out results.json before=../before/dist after=dist
```

`--runs 9` sets how often each build is visited, `--only policy` picks scenarios by name, `--encoding gzip|br|none` sets how text is compressed, and `--shots folder` saves a picture of each page. Leave the computer alone while it runs. It takes about 25 minutes. Compare times only within one scenario of one run.

The results file records the commit of each build, whether it had uncommitted changes, a digest of its files, a digest of the fixtures, the browser, compression, network and processor slowdown. It also has the time the slowed processor took for a fixed piece of work before and after (`paceMs`), which tells a slow session from a slow build. It holds nothing else about the computer.

## What it does

- **Phone:** 412 × 823 at 1.75 pixels per point, in headless Chromium, with the processor slowed four times.
- **Connection:** 150 ms latency, 1.6 Mbps down and 750 Kbps up. Each gateway answer takes 40 ms more.
- **Cache:** every visit is a new browser profile. The builds take turns and swap who goes first. Only the reload has the files of a first visit.
- **Compression:** HTML, scripts, styles and SVG use gzip level 9. Gateway answers are not compressed, because the real gateway does not compress them. Transferred sizes include response headers.
- **Weight and requests** count everything from opening the site, or from the reload, until two quiet seconds after the page is complete. What a click asks for afterwards is counted by itself. Files from the browser's cache are not requests.

| Group | Time | Meaning |
| --- | --- | --- |
| First paint | `firstPaint`, `largestPaint` | The browser's own first and largest contentful paint, on the sign-in page |
| Usable form | `usableForm` | The app has taken over the sign-in form |
| Signed-in content | `content` | The policy card with real data, on a policy's page its limits too, or the first payments |
| | `photo` | Content, with the card's photo also downloaded |
| | `complete` | Nothing on the page is still loading |
| After a click | `claimOpen`, `plansOpen`, `morePayments` | From the click until the claim, the plan list or older payments are on screen |

"Cold" scenarios open the site and sign in as soon as the form works, as a password manager would. Times count from opening the site. "Click" scenarios wait on the sign-in page until it is quiet, and count from pressing **Sign in**. "Reload" counts from reloading the overview with a warm cache and the session in its cookie. "Large" is a customer with 500 claims and 250 payments in a market of 500 plans.

## Results, 29 December 2026

Before is `d1ac251`. After is `188eb42`, which checks and bounds every list and protects unfinished forms. Medians of nine visits, Chromium 161, gzip. Every visit and request is in [2026-12-29.json](results/2026-12-29.json).

### Weight and requests

| Page, including sign-in | Transferred | Files | Gateway requests |
| --- | --- | --- | --- |
| Sign-in | 53.0 → 53.0 kB | 5 → 5 | 0 → 0 |
| Overview, Acacia | 93.7 → 96.7 kB (+3%) | 9 → 9 | 8 → 9 |
| Overview, Baobab | 111.1 → 114.1 kB (+3%) | 10 → 10 | 8 → 9 |
| Policy, Acacia | 92.3 → 94.2 kB (+2%) | 9 → 9 | 7 → 7 |
| Policy, Baobab | 109.7 → 111.6 kB (+2%) | 10 → 10 | 7 → 7 |
| Overview, reloaded | 20.6 → 20.9 kB (+1%) | 1 → 1 | 8 → 9 |
| Overview, large | 738.2 → 203.3 kB (−72%) | 9 → 9 | 16 → 9 |
| Payments, large | 113.6 → 116.4 kB (+2%) | 9 → 9 | 3 → 3 |

No page grew by 10%. The 2 to 3% is 2.6 kB of script for checking answers and guarding forms, and on the overview one more request for plan names, one for each insurer that the customer has cover with.

### Time

| Sign-in page | Before | After |
| --- | --- | --- |
| First paint | 496 ms | 508 ms |
| Largest paint | 588 ms | 576 ms |
| Usable form | 697 ms | 699 ms |

| Signed in | Content | Complete |
| --- | --- | --- |
| Overview, Acacia, cold | 1524 → 1497 ms | 1594 → 1559 ms |
| Overview, Baobab, cold | 1618 → 1575 ms | 1713 → 1659 ms |
| Policy, Acacia, cold | 1629 → 1784 ms (+10%) | 1681 → 1914 ms (+14%) |
| Policy, Baobab, cold | 1621 → 1788 ms (+10%) | 1674 → 1854 ms (+11%) |
| Overview, Acacia, click | 794 → 810 ms | 866 → 923 ms (+7%) |
| Overview, Baobab, click | 831 → 813 ms | 910 → 896 ms |
| Policy, Acacia, click | 798 → 828 ms | 872 → 865 ms |
| Policy, Baobab, click | 744 → 737 ms | 765 → 778 ms |
| Overview, reload | 828 → 820 ms | 951 → 961 ms |
| Overview, large, cold | 1462 → 1458 ms | 4641 → 1758 ms (−62%) |
| Payments, large, cold | 1608 → 1607 ms | 1609 → 1609 ms |

| After a click | Before | After | Requests |
| --- | --- | --- | --- |
| Open a claim | 584 ms | 605 ms | 7 → 7 |
| Open Plans, 4 plans | 100 ms | 269 ms | 2 → 3 |
| Open Plans, 500 plans | 1596 ms | 3686 ms | 2 → 7 |
| Load 100 more payments | 455 ms | 450 ms | 1 → 1 |

**The policy page's 10% did not come back.** The policy scenarios ran again for nine visits each in [a second session](results/2026-12-29-policy-repeat.json): content went from 1513 to 1485 ms and from 1511 to 1526 ms, and complete changed by −1 to +4%. The first session is shown because it is part of the evidence. What remains is small and real: the plan's name now waits for the policy that says which insurer to ask.

**Plans now loads when it is opened.** Before, the overview had read every plan already, whether or not anyone wanted them. With 500 plans the whole list is still read and drawn at once, which takes 3.7 seconds here. Showing the first page at once would be the next step.

## Earlier results

[cold.json](results/cold.json) and [click.json](results/click.json) compare `36e27ff` with `eb5742c`, the change that added this folder. A first visit to the overview went from 226.1 to 91.4 kB, and its first content came 46% sooner. The fixtures, the gateway's lists and the quiet time have changed since, so do not compare those files with the tables above.

## Limits

- It is a simulation on a computer, not a real phone on a real network. Chromium delays each request, but does not imitate connection set-up, slow start or priorities. The server is local and uses HTTP/1.1.
- Times depend on the computer and what else it is doing, and differ by tens of percent between sessions. The sizes are the same on every visit.
- One spread-out session can make a build look 10% slower than it is, as the policy pages show. Repeat a surprising result before you act on it. A visit that the computer's sleep interrupts is repeated by the script, which happened to none of these.
- The Page speed workflow uses a hosted runner. It is the same kind of machine each time, but not the same machine.
- The sign-in form is visible for a moment before the app takes over. A press of **Sign in** in that time is kept and sent. Other buttons do nothing until then.
- The styles inside `index.html` are downloaded again on every visit, while a separate file could be cached. The server here sends the whole page again on a reload. A host that answers "not changed" would save about 7 kB.
- The records are made up. Apart from the large customer, they are few.
- The budgets have no scenario for buying cover, for admin pages or for a desktop screen.
