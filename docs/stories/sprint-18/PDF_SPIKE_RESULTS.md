# Sprint 18 — PDF Spike Results

**Date:** 2026-12-31. **Status:** layout and Arabic pass; the Cloudflare service itself is not tested yet. Waiting for the Product Owner's view of the samples (O-330).

Samples, with invented data: [English](samples/safety-event-summary-en.pdf) · [Arabic](samples/safety-event-summary-ar.pdf)

## How it was tested

The report's HTML was turned into a PDF by the Chrome installed on the development computer (version 159), driven directly, with scripts off. Cloudflare Browser Run also uses a Chrome browser, but **not necessarily the same version**.

## Criteria (PLT-45)

| #   | Criterion                                    | Result                    | Evidence                                                                                                                                                                              |
| --- | -------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Arabic joined and in the right order         | **Pass, to be confirmed** | Checked on the page images, including lines with Arabic, English, numbers and references. A person who reads Arabic must confirm                                                      |
| 2   | Fonts embedded, text can be copied           | **Pass**                  | IBM Plex Sans and IBM Plex Sans Arabic embedded; Arabic phrases and references were extracted from the file unchanged                                                                 |
| 3   | Headers repeat, rows whole, page numbers     | **Pass**                  | 1,000 rows: header on all 42 following pages in English and all 28 in Arabic; every reference present once. Whole rows were checked by eye on the sample pages                        |
| 4   | 1,000 rows under 30 seconds and 10 MB        | **Pass locally**          | About 0.7 seconds and 2.8 MB per language. Not measured at Cloudflare                                                                                                                 |
| 5   | Nothing loaded from the network              | **Pass**                  | A page with an outside image, style sheet, script and frame made no request to a listening test server. The Content-Security-Policy in the HTML and disabled scripts were both active |
| 6   | A developer can make a PDF on their computer | **Open**                  | Needs a newer wrangler than the installed 4.160 (4.177 contains the function). It downloads its own Chrome, about 203 MB. Not done without permission                                 |
| 7   | Price and limits confirmed                   | **Read, plan not chosen** | See below                                                                                                                                                                             |

## Findings that change the build

- **No PDF library is needed.** The browser binding has a function for this, `quickAction("pdf", …)`. It needs a compatibility date from 2026-03-24 (ours is 2026-10-01). T-167 stands, but `nodejs_compat` and `@cloudflare/puppeteer` are not needed.
- **Fonts must be the static files, one per weight.** With the web app's variable font file, Chrome embedded the Latin letters as drawings ("Type 3") instead of a font. The files are in the npm packages `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-sans-arabic` (OFL-1.1). The four files used add about 175 KB to each page's HTML.
- **Header and footer** use CSS page margin boxes, which take the page's own fonts and direction.
- The footer's page number, the repeated table header and right-to-left charts need no special code for Arabic.

## Price and limits, read on 2026-12-31

| Plan         | Browser time                             | PDF requests       |
| ------------ | ---------------------------------------- | ------------------ |
| Workers Free | 10 minutes a day                         | 1 every 10 seconds |
| Workers Paid | 10 hours a month, then USD 0.09 per hour | 30 per second      |

A PDF request may be up to 50 MB. PDF requests are charged for browser time only. Sources: [limits](https://developers.cloudflare.com/browser-run/limits/), [pricing](https://developers.cloudflare.com/browser-run/pricing/), [PDF function](https://developers.cloudflare.com/browser-run/quick-actions/pdf-endpoint/).

## Still to do before US-069

1. ~~The Product Owner accepts the look of the samples~~: accepted on 2026-12-31. An Arabic reader still confirms the text.
2. Left until just before US-069 (PO, 2026-12-31): the same HTML goes through Cloudflare Browser Run once, locally with the newer wrangler or with a Cloudflare account. No Cloudflare account is signed in on this computer.
