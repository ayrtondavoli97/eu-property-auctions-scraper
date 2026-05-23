# EU Property Auctions Aggregator

Apify actor that aggregates **judicial real estate auctions** from official government portals across the major EU countries:

| Country | Source | Authority |
|---|---|---|
| 🇮🇹 Italy | astegiudiziarie.it | Tribunale |
| 🇩🇪 Germany | zvg-portal.de | Amtsgericht (federal portal) |
| 🇪🇸 Spain | subastas.boe.es | Juzgados (BOE official portal) |
| 🇫🇷 France | encheres-publiques.com | Tribunaux judiciaires |
| 🇳🇱 Netherlands | openbareverkopen.nl | Notarial auctions |

All sources are **public-by-law** (mandatory transparency for judicial proceedings) — no anti-bot, no reCAPTCHA, no session tricks.

## What you get

Each auction is normalized to a unified schema regardless of origin country:

```jsonc
{
  "country": "DE",
  "source": "zvg-portal.de",
  "externalId": "5 K 12/24",
  "lotUrl": "https://www.zvg-portal.de/...",
  "court": "Amtsgericht München",
  "caseNumber": "5 K 12/24",
  "authority": "judicial",
  "propertyType": "residential",       // residential | commercial | industrial | land | garage | other
  "title": "Eigentumswohnung in München",
  "description": "...",
  "address": "Sendlinger Str. 12",
  "city": "München",
  "region": "Bayern",
  "postalCode": "80331",
  "surfaceSqm": 75,
  "baseAuctionPrice": 280000,
  "deposit": 28000,
  "currency": "EUR",
  "auctionDate": "2026-08-15T10:00:00.000Z",
  "deadlineForBids": null,
  "pricePerSqm": 3733,
  "scoringValue": 78,                  // 0-100 investment attractiveness
  "scoringReasons": ["good discount vs avg (28%)", "comfortable due diligence window"],
  "scrapedAt": "2026-05-23T22:30:00.000Z"
}
```

## Investment scoring (0-100)

When `enableScoring: true`, each auction gets a heuristic score combining:

- **Price discount vs regional avg €/sqm** (max ±30 points) — main driver
- **Time-to-auction window** (max ±10 points) — 30-90 days = optimal for due diligence
- **Property type** — residential preferred (most liquid resale market)
- **Data quality** — bonus for having surface measurement + detailed address

Score is **heuristic, not financial advice**. Use it to rank/filter, then DYOR.

## Input

```jsonc
{
  "countries": ["IT", "DE", "ES"],                   // which countries to scrape
  "propertyTypes": ["residential", "commercial"],     // filter, empty = all types
  "minBasePrice": 50000,                              // EUR, 0 = no min
  "maxBasePrice": 500000,                             // EUR, 0 = no max
  "maxResultsPerCountry": 200,                        // cap per country
  "enableScoring": true,                              // compute 0-100 score
  "proxyConfig": { "useApifyProxy": true }
}
```

## Architecture

```
src/
├── main.js              # orchestrator: loads scrapers, applies filters, scores, pushes dataset
├── lib/
│   ├── schema.js        # normalizeAuction() + propertyType classification
│   └── scoring.js       # computeScore() with regional €/sqm benchmarks
├── scrapers/
│   ├── it.js            # astegiudiziarie.it - iterate by region
│   ├── de.js            # zvg-portal.de - iterate by Bundesland
│   ├── es.js            # subastas.boe.es - search filtered to inmuebles
│   ├── fr.js            # encheres-publiques.com - immobilier section
│   └── nl.js            # openbareverkopen.nl - veilingen
└── test.js              # node --test unit tests
```

Each scraper module exports an `async scrape({ filters, proxyConfig, logger })` function returning `Array<NormalizedAuction>`. Adding a new country = new file + entry in `main.js` SCRAPERS map.

## Use cases

- **Distressed property investors** — daily feed of new judicial auctions, pre-filtered by region/price
- **Real estate funds** — pipeline of opportunities across EU markets
- **Lawyers** — monitor cases in their jurisdiction
- **Aggregator apps** — populate your own marketplace

## Why this beats per-country actors

- One actor → one billing line on Apify
- Unified schema → one ETL pipeline downstream
- Cross-country comparisons (e.g. "all residential under €100k across DE+ES")
- Shared scoring methodology

## Status

v1.0 — initial release with all 5 country scrapers. Selector resilience varies by source (judicial portals change layout less often than commercial sites, but it happens). Open an issue on GitHub if a scraper returns 0 results.

## License

MIT
