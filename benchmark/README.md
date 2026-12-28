# Page speed benchmark

[run.mjs](run.mjs) opens two or more production builds in turn, as a phone on a slow connection would, and compares what they download and when their pages appear. The gateway is a stand-in with made-up answers ([fixtures.mjs](fixtures.mjs)), so it needs no backend.

## Run it

The browser is not part of the app's dependencies. Install Playwright in another folder and point `PLAYWRIGHT` at it:

```sh
npm install --prefix ../bench playwright-core && npx --prefix ../bench playwright-core install chromium

# The build to compare with
git worktree add ../before 36e27ff
(cd ../before && npm ci && npm run build)

npm ci && npm run build
PLAYWRIGHT=$PWD/../bench/node_modules/playwright-core node benchmark/run.mjs --out results.json before=../before/dist after=dist
```

On Windows, give `PLAYWRIGHT` a path that starts with the drive, such as `C:/bench/node_modules/playwright-core`.

`--runs 9` sets how often each build is visited, `--only policy` picks scenarios by name, `--encoding gzip|br|none` sets how text is compressed, and `--shots folder` saves a picture of each page. Leave the computer alone while it runs, and compare times only within one scenario of one run.

## What it does

- **Phone:** 412 × 823 at 1.75 pixels per point, in headless Chromium, with the processor slowed four times.
- **Connection:** 150 ms latency, 1.6 Mbps down and 750 Kbps up. Each gateway answer takes 40 ms more.
- **Cold cache:** every visit is a new browser profile. The builds take turns and swap who goes first.
- **Compression:** HTML, scripts, styles and SVG use gzip level 9. Gateway answers are not compressed, because the real gateway does not compress them. Transferred sizes include response headers.
- **Weight and requests** count everything from opening the site until six quiet seconds after the page is complete, so work left for later counts too.

| Time | Meaning |
| --- | --- |
| LCP | The browser's own largest contentful paint, on the sign-in page |
| Interactive | The app has taken over the sign-in form |
| Content | The policy card with real data is on screen, and on a policy's page its limits too |
| Photo | Content, with the card's photo also downloaded |
| Complete | Nothing on the page is still loading |

"Cold" scenarios open the site and sign in as soon as the form works, as a password manager would. Times count from opening the site. "Click" scenarios wait on the sign-in page until it is quiet, and count from pressing **Sign in**. "Overview" and "policy" are the two pages, each for an Acacia customer and for a Baobab customer, whose card needs a photo the sign-in page does not have.

## Results

Before is `36e27ff`, after is the change that added this folder. Medians of nine visits, Chromium 161, gzip. The raw numbers, with every visit and request, are in [results/cold.json](results/cold.json) and [results/click.json](results/click.json).

### Weight

| Page, including sign-in | Transferred | Decoded | Requests |
| --- | --- | --- | --- |
| Sign-in | 140.2 → 51.0 kB (−64%) | 316 → 89 kB | 6 → 5 |
| Overview, Acacia | 226.1 → 91.4 kB (−60%) | 511 → 179 kB | 34 → 21 |
| Overview, Baobab | 276.7 → 108.8 kB (−61%) | 561 → 196 kB | 35 → 22 |
| Policy, Acacia | 224.2 → 89.5 kB (−60%) | 510 → 178 kB | 30 → 17 |
| Policy, Baobab | 274.8 → 106.9 kB (−61%) | 560 → 195 kB | 31 → 18 |

Baobab overview by kind, transferred:

| | HTML | Scripts | Styles | Font | Images | Gateway |
| --- | --- | --- | --- | --- | --- | --- |
| Before | 0.8 kB | 139.6 kB | 15.7 kB | 33.5 kB | 73.2 kB | 13.9 kB |
| After | 6.2 kB | 40.4 kB | 6.5 kB | 12.9 kB | 29.0 kB | 13.9 kB |

Much of the saving in scripts is code for pages that were not opened. It is now fetched only when a link to them is pointed at, touched or focused. The gateway is asked for the same records as before, only sooner.

### Time

| Sign-in page | Before | After | Change |
| --- | --- | --- | --- |
| First paint | 1620 ms | 664 ms | −59% |
| LCP | 1620 ms | 804 ms | −50% |
| Interactive | 1626 ms | 936 ms | −42% |

| Signed in | Content | Photo | Complete |
| --- | --- | --- | --- |
| Overview, Acacia, cold | 2920 → 1579 ms (−46%) | same as content | 3260 → 1766 ms (−46%) |
| Overview, Baobab, cold | 2885 → 1681 ms (−42%) | 3350 → 1681 ms (−50%) | 3267 → 1917 ms (−41%) |
| Policy, Acacia, cold | 3105 → 1853 ms (−40%) | same as content | 3258 → 1959 ms (−40%) |
| Policy, Baobab, cold | 2969 → 1782 ms (−40%) | 3293 → 1782 ms (−46%) | 3085 → 1893 ms (−39%) |
| Overview, Acacia, click | 1297 → 782 ms (−40%) | same as content | 1531 → 1001 ms (−35%) |
| Overview, Baobab, click | 1413 → 823 ms (−42%) | 1811 → 878 ms (−52%) | 1741 → 1084 ms (−38%) |
| Policy, Acacia, click | 1377 → 935 ms (−32%) | same as content | 1542 → 1011 ms (−34%) |
| Policy, Baobab, click | 1538 → 1014 ms (−34%) | 1763 → 1014 ms (−42%) | 1664 → 1078 ms (−35%) |

The aim was half the weight and half the time. Weight and the sign-in page's LCP reach it. **The first content of the signed-in pages does not: it comes 32 to 46% sooner.** Two round trips in a row remain, one to check the password and one for the records. Together they take about 380 ms here before anything can be drawn. Going well below that needs a change in the gateway, such as returning the first records with the sign-in.

Opening a claim from the overview takes as long as before (656 and 668 ms, within the spread of the visits), although its code is no longer fetched in advance.

## Limits

- It is a simulation on a computer, not a real phone on a real network. Chromium delays each request, but does not imitate connection set-up, slow start or priorities. The server is local and uses HTTP/1.1.
- Times depend on the computer and what else it is doing, and differ by tens of percent between sessions. The sizes are the same on every visit.
- The cold and click scenarios were measured in separate sessions. The computer went to sleep after the cold ones, which ended that session. The script has since repeated any visit that a sleep interrupts. This happened to none of the click visits.
- The sign-in form is visible for a moment before the app takes over. A press of **Sign in** in that time is kept and sent. Other buttons do nothing until then.
- The styles inside `index.html` are downloaded again on every visit, while a separate file could be cached. This benchmark measures only first visits.
- The records are made up and few. A customer with many policies or claims waits longer, before and after.
